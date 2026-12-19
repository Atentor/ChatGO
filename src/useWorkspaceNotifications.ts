import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { notificationHistoryLimit, type NotificationEntry, type NotificationPreferences } from './NotificationCenter'
import { ApiError, type RestGoApi } from './api'
import { syncNotificationPush } from './pushSubscription'
import { getNotificationPermission, listenNotificationClicks, requestNotificationPermission, showBrowserNotification, type PushNotice } from './browserNotifications'

export interface AttendanceNotification extends NotificationEntry {
  slug: string
  jid: string
  conversationId?: number
}

const defaults: NotificationPreferences = { messages: true, queue: true, system: false }
function fromPush(item: PushNotice): AttendanceNotification {
  if (item.id.startsWith('queue-reminder:')) return { ...item, read: false, jid: '', title: 'Clientes aguardando na fila', body: `Canal ${item.slug}` }
  return { ...item, read: false, jid: '', title: item.kind === 'message' ? 'Nova mensagem' : 'Atualização de atendimento',
    body: `Canal ${item.slug}` }
}

function getPreferences(userId: string): NotificationPreferences {
  try {
    const stored = JSON.parse(localStorage.getItem(`chatgo.notifications.preferences.${userId}`) ?? '{}')
    return { messages: stored.messages !== false, queue: stored.queue !== false, system: stored.system === true }
  } catch { return defaults }
}

function getHistory(userId: string): AttendanceNotification[] {
  try {
    const items: unknown = JSON.parse(sessionStorage.getItem(`chatgo.notifications.history.${userId}`) ?? '[]')
    return Array.isArray(items) ? items.filter(item => item && typeof item.id === 'string'
      && typeof item.slug === 'string' && typeof item.jid === 'string' && typeof item.title === 'string'
      && typeof item.body === 'string' && Number.isFinite(item.createdAt)
      && (item.kind === 'message' || item.kind === 'queue')).slice(0, notificationHistoryLimit) : []
  } catch { return [] }
}

export function useWorkspaceNotifications(api: RestGoApi, userId: string, activeSlug: string, activeJid: string | undefined,
  onNavigate: (item?: AttendanceNotification) => void) {
  const [preferences, setPreferences] = useState(() => getPreferences(userId))
  const [permission, setPermission] = useState(getNotificationPermission)
  const [entries, setEntries] = useState(() => getHistory(userId))
  const [toast, setToast] = useState<AttendanceNotification>()
  const [pushStatus, setPushStatus] = useState<'idle' | 'pending' | 'active' | 'unavailable' | 'error'>('idle')
  const pushRequest = useRef<AbortController>(undefined)
  const seen = useRef(new Set(entries.map(item => item.id)))
  const prefKey = `chatgo.notifications.preferences.${userId}`
  const pushExpiresAt = api.session?.refreshExpiresAt

  useEffect(() => {
    const updatePermission = () => setPermission(getNotificationPermission())
    const syncPreferences = (event: StorageEvent) => {
      if (!event.key || event.key === prefKey) setPreferences(getPreferences(userId))
    }
    let live = true
    let permissionStatus: PermissionStatus | undefined
    void navigator.permissions?.query({ name: 'notifications' }).then(result => {
      if (!live) return
      permissionStatus = result
      result.addEventListener('change', updatePermission)
      updatePermission()
    }).catch(() => {})
    document.addEventListener('visibilitychange', updatePermission)
    window.addEventListener('focus', updatePermission)
    window.addEventListener('storage', syncPreferences)
    return () => {
      live = false
      permissionStatus?.removeEventListener('change', updatePermission)
      document.removeEventListener('visibilitychange', updatePermission)
      window.removeEventListener('focus', updatePermission)
      window.removeEventListener('storage', syncPreferences)
    }
  }, [userId, prefKey])

  useEffect(() => {
    try { sessionStorage.setItem(`chatgo.notifications.history.${userId}`, JSON.stringify(entries)) } catch { /* Histórico em memória. */ }
  }, [userId, entries])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(undefined), 6500)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (!activeJid || !activeSlug) return
    function readConversation() {
      if (document.hidden || !document.hasFocus()) return
      const isCurrent = (entry: AttendanceNotification) => entry.slug === activeSlug && entry.jid === activeJid
      setEntries(previous => previous.some(item => !item.read && isCurrent(item))
        ? previous.map(item => isCurrent(item) ? { ...item, read: true } : item) : previous)
      setToast(previous => previous && isCurrent(previous) ? undefined : previous)
    }
    readConversation()
    window.addEventListener('focus', readConversation)
    document.addEventListener('visibilitychange', readConversation)
    return () => {
      window.removeEventListener('focus', readConversation)
      document.removeEventListener('visibilitychange', readConversation)
    }
  }, [activeJid, activeSlug])

  function changePreferences(next: NotificationPreferences) {
    setPreferences(next)
    try { localStorage.setItem(prefKey, JSON.stringify(next)) } catch { /* Preferências desta aba. */ }
  }

  async function synchronizePush() {
    pushRequest.current?.abort()
    if (!activeSlug) { setPushStatus('idle'); return }
    if (!('PushManager' in window) || !('serviceWorker' in navigator)) { setPushStatus('unavailable'); return }
    const request = new AbortController()
    pushRequest.current = request
    const enabled = preferences.system && permission === 'granted' && (preferences.messages || preferences.queue)
    setPushStatus(enabled ? 'pending' : 'idle')
    try {
      await syncNotificationPush(api, activeSlug, { ...preferences, system: enabled }, request.signal)
      if (!request.signal.aborted) setPushStatus(enabled ? 'active' : 'idle')
    } catch (error) {
      if (!request.signal.aborted) setPushStatus(error instanceof ApiError && [404, 405, 501].includes(error.status) ? 'unavailable' : 'error')
    }
  }
  const syncOnChange = useEffectEvent(synchronizePush)
  useEffect(() => {
    void syncOnChange()
    const retry = () => { void syncOnChange() }
    window.addEventListener('online', retry)
    return () => {
      window.removeEventListener('online', retry)
      pushRequest.current?.abort()
    }
  }, [api, activeSlug, permission, preferences.messages, preferences.queue, preferences.system, pushExpiresAt])

  async function enableSystem() {
    const value = await requestNotificationPermission()
    setPermission(value)
    if (value === 'granted') changePreferences({ ...preferences, system: true })
  }

  async function testSystem() {
    if (!await showBrowserNotification({ userId, id: 'test-' + Date.now(), test: true, title: 'ChatGO', body: 'As notificações da central estão ativadas.' })) {
      throw new Error('Não foi possível exibir o teste. Confira as permissões deste site e as notificações do sistema.')
    }
  }

  function markRead(id: string) {
    setEntries(previous => previous.map(item => item.id === id ? { ...item, read: true } : item))
  }

  function open(id: string) {
    setToast(undefined)
    markRead(id)
    onNavigate(entries.find(item => item.id === id))
  }
  const onNativeClick = useEffectEvent((id: string, target?: PushNotice) => {
    if (id.startsWith('test-')) return
    setToast(undefined)
    markRead(id)
    onNavigate(entries.find(item => item.id === id) ?? (target ? fromPush(target) : undefined))
  })
  useEffect(() => listenNotificationClicks(userId, (id, target) => onNativeClick(id, target), items => {
    const recovered = items.map(fromPush)
    for (const item of recovered) seen.current.add(item.id)
    setEntries(previous => {
      const byId = new Map(previous.map(item => [item.id, item]))
      for (const item of recovered) {
        const existing = byId.get(item.id)
        if (!existing || (item.kind === 'queue' && item.createdAt > existing.createdAt)) byId.set(item.id, item)
      }
      return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, notificationHistoryLimit)
    })
  }, activeSlug), [userId, activeSlug])

  const deliver = useEffectEvent((updates: Omit<AttendanceNotification, 'read'>[]) => {
    const foreground = !document.hidden && document.hasFocus()
    const added: AttendanceNotification[] = []
    for (const item of updates) {
      if (item.kind === 'message' && seen.current.has(item.id)) continue
      seen.current.add(item.id)
      if (seen.current.size > 1500) seen.current.delete(seen.current.values().next().value!)
      const enabled = item.kind === 'message' ? preferences.messages : preferences.queue
      if (enabled && !(foreground && activeSlug === item.slug && activeJid === item.jid)) {
        added.push({ ...item, read: false })
      }
    }
    if (!added.length) return
    added.sort((a, b) => b.createdAt - a.createdAt)
    // A mesma conversa pode voltar à fila ou ser transferida de volta ao atendente.
    const changed = new Set(added.map(item => item.id))
    setEntries(previous => [...added, ...previous.filter(item => !changed.has(item.id))].slice(0, notificationHistoryLimit))
    const latest = added[0]
    if (foreground) setToast(latest)
    else if (preferences.system && getNotificationPermission() === 'granted') {
      void showBrowserNotification({ userId, id: latest.id, title: 'ChatGO',
        target: { id: latest.id, slug: latest.slug, kind: latest.kind, createdAt: latest.createdAt },
        body: added.length > 1 ? 'Há novas atividades na central de atendimento.'
          : latest.kind === 'message' ? 'Você recebeu uma nova mensagem.' : 'Há uma atualização nos seus atendimentos.' }).catch(() => {})
    }
  })

  return { deliver, toast, dismissToast: () => setToast(undefined), open, center: {
    userId, preferences, permission, entries, pushStatus, onEnablePush: synchronizePush, onPreferencesChange: changePreferences, onEnableSystem: enableSystem,
    onTestSystem: testSystem, onOpenEntry: open, onMarkRead: markRead,
    onMarkAllRead: () => setEntries(previous => previous.map(item => ({ ...item, read: true }))),
    onClear: () => { setEntries([]); setToast(undefined) },
  } }
}
