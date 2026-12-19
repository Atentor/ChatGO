import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, type RestGoApi } from './api'
import { useContactAvatar } from './Avatar'
import { ChatPanel, type ChatAction, type ChatDraftStore, type ChatSendInput } from './ChatPanel'
import { SaveContactDialog } from './SaveContactDialog'
import type { Attendance, ConversationAttendance, RealtimeEvent, SharedContact, WhatsAppMessage } from './contracts'
import { displayNumber, errorText } from './format'

export interface ConversationSelection {
  slug: string
  jid: string
  name: string
  department: string
  ticket?: Attendance
  closedAt?: string
}

interface ConversationPaneProps {
  api: RestGoApi
  chat: ConversationSelection
  userId: string
  canSend: boolean
  providerOnline?: boolean
  observePresence: boolean
  draftStore: ChatDraftStore
  sync: number
  attendanceRevision: number
  subscribe: (listener: (event: RealtimeEvent) => void) => () => void
  onBack: () => void
  onClaim: () => void
  onReopen: () => void
  onTransfer: (ticket: Attendance) => void
  onClose: (ticket: Attendance) => void
  onContactSaved: () => void
}

function mergeMessages(previous: WhatsAppMessage[], incoming: WhatsAppMessage[]) {
  if (!incoming.length) return previous
  const values = new Map(previous.map(message => [message.id, message]))
  for (const message of incoming) {
    const earlier = values.get(message.id)
    if (!earlier) {
      values.set(message.id, message)
      continue
    }
    const status = Date.parse(earlier.statusAt) > Date.parse(message.statusAt) ? earlier : message
    const content = (earlier.editedAt ?? '') > (message.editedAt ?? '') ? earlier : message
    values.set(message.id, { ...content, reactions: message.reactions ?? earlier.reactions, status: status.status, statusAt: status.statusAt })
  }
  return [...values.values()].sort((left, right) => (
    left.timestamp.localeCompare(right.timestamp) || left.id - right.id
  ))
}

function hasMessage(value: unknown): value is WhatsAppMessage {
  if (!value || typeof value !== 'object') return false
  return 'id' in value && typeof value.id === 'number' && 'chatJid' in value && typeof value.chatJid === 'string'
}

export function ConversationPane({
  api, chat, userId, canSend, providerOnline, observePresence, draftStore, sync, attendanceRevision, subscribe,
  onBack, onClaim, onReopen, onTransfer, onClose, onContactSaved,
}: ConversationPaneProps) {
  const { slug, jid } = chat
  const contactPhoto = useContactAvatar(api, slug, jid, providerOnline !== false)
  const [messages, setMessages] = useState<WhatsAppMessage[]>([])
  const [cursor, setCursor] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [attendanceError, setAttendanceError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [attending, setAttending] = useState<ConversationAttendance>()
  const [claiming, setClaiming] = useState(false)
  const [typing, setTyping] = useState('')
  const [presence, setPresence] = useState('')
  const [contact, setContact] = useState<SharedContact>()
  const knownMessages = useRef<WhatsAppMessage[]>([])
  const hasReadFirstPage = useRef(false)
  const olderRequest = useRef<AbortController>(undefined)
  const readOnce = useRef(new Set<number>())
  const typingTimer = useRef<number>(undefined)
  const statusCurrent = attending?.attendance ?? (attending ? undefined : chat.ticket)
  const isOwner = statusCurrent?.attendantId === userId
  const canOperate = Boolean(attending?.attendance) && !attendanceError
  const canCompose = canOperate && isOwner && canSend && providerOnline !== false

  const accept = useCallback((items: WhatsAppMessage[]) => {
    knownMessages.current = mergeMessages(knownMessages.current, items)
    setMessages(knownMessages.current)
  }, [])

  useEffect(() => {
    const request = new AbortController()
    setAttendanceError('')
    void api.attendanceStatus(slug, jid, request.signal).then(result => {
      if (!request.signal.aborted) setAttending(result)
    }).catch(error => {
      if (!request.signal.aborted) {
        setAttending(undefined)
        setAttendanceError(errorText(error))
      }
    })
    return () => request.abort()
  }, [api, attempt, attendanceRevision, jid, slug])

  useEffect(() => {
    const request = new AbortController()
    const firstPage = !hasReadFirstPage.current
    const snapshot = knownMessages.current
    const knownIds = new Set(snapshot.map(message => message.id))
    const greatestId = snapshot.reduce((greatest, message) => Math.max(greatest, message.id), 0)
    if (firstPage) setLoading(true)
    setHistoryError('')

    async function synchronize() {
      try {
        let result = await api.messages(slug, jid, { limit: 50 }, request.signal)
        if (request.signal.aborted) return
        accept(result.data)
        if (firstPage) {
          hasReadFirstPage.current = true
          setCursor(result.nextCursor)
          return
        }
        while (result.nextCursor && greatestId > 0 && result.data.every(item => !knownIds.has(item.id) && item.id > greatestId)) {
          result = await api.messages(slug, jid, { before: result.nextCursor, limit: 50 }, request.signal)
          if (request.signal.aborted) return
          accept(result.data)
        }
      } catch (error) {
        if (!request.signal.aborted) setHistoryError(errorText(error))
      } finally {
        if (!request.signal.aborted) setLoading(false)
      }
    }
    void synchronize()
    return () => request.abort()
  }, [accept, api, attempt, jid, slug, sync])

  useEffect(() => () => {
    olderRequest.current?.abort()
    window.clearTimeout(typingTimer.current)
  }, [])

  useEffect(() => subscribe(event => {
    if ('message' in event.data && event.data.message.chatJid === jid) {
      accept([event.data.message])
      if (event.event === 'whatsapp.message.received' && event.data.message.kind !== 'reaction') setTyping('')
      return
    }
    if (!('chatJid' in event.data) || event.data.chatJid !== jid) return
    if (event.event === 'whatsapp.presence.updated' && 'available' in event.data) {
      setPresence(event.data.available ? 'Online no WhatsApp' : '')
    }
    if (event.event === 'whatsapp.chat.typing' || event.event === 'whatsapp.chat.recording' || event.event === 'whatsapp.chat.paused') {
      window.clearTimeout(typingTimer.current)
      setTyping(event.event === 'whatsapp.chat.typing' ? 'Digitando…' : event.event === 'whatsapp.chat.recording' ? 'Gravando áudio…' : '')
      if (event.event !== 'whatsapp.chat.paused') typingTimer.current = window.setTimeout(() => setTyping(''), 8_000)
    }
  }), [accept, jid, subscribe])

  useEffect(() => {
    if (!observePresence || providerOnline === false) return
    const request = new AbortController()
    void api.presence(slug, jid, 'subscribe', request.signal).catch(() => {})
    return () => request.abort()
  }, [api, jid, observePresence, providerOnline, slug, sync])

  useEffect(() => {
    if (!canOperate || !isOwner || providerOnline === false) return
    const request = new AbortController()
    function markCurrent() {
      if (document.hidden) return
      const recent = messages.findLast(message => message.direction === 'incoming' && message.kind !== 'reaction' && message.status === 'received')
      if (!recent || readOnce.current.has(recent.id)) return
      readOnce.current.add(recent.id)
      void api.markRead(slug, recent.id, request.signal).catch(() => {
        readOnce.current.delete(recent.id)
      })
    }
    markCurrent()
    document.addEventListener('visibilitychange', markCurrent)
    return () => {
      document.removeEventListener('visibilitychange', markCurrent)
      request.abort()
    }
  }, [api, canOperate, isOwner, messages, providerOnline, slug])

  async function loadMore() {
    if (!cursor || loadingMore) return
    const request = new AbortController()
    olderRequest.current?.abort()
    olderRequest.current = request
    setLoadingMore(true)
    setHistoryError('')
    try {
      const result = await api.messages(slug, jid, { before: cursor, limit: 50 }, request.signal)
      if (request.signal.aborted) return
      accept(result.data)
      setCursor(result.nextCursor)
    } catch (error) {
      if (!request.signal.aborted) setHistoryError(errorText(error))
    } finally {
      if (!request.signal.aborted) setLoadingMore(false)
    }
  }

  async function claim() {
    if (claiming || !statusCurrent) return
    setClaiming(true)
    setAttendanceError('')
    try {
      await api.claimAttendance(slug, statusCurrent.id, statusCurrent.openedAt)
      const ticket = { ...statusCurrent, attendantId: userId }
      setAttending({ attendance: ticket, canRoute: true, conversationId: statusCurrent.id })
      onClaim()
    } catch (error) {
      setAttendanceError(errorText(error))
    } finally {
      setClaiming(false)
    }
  }

  async function send(input: ChatSendInput) {
    if (!canCompose) throw new Error('O envio está indisponível para este atendimento.')
    try {
      const message = await api.sendMessage(slug, { ...input, chatJid: jid })
      accept([message])
      return message
    } catch (error) {
      if (error instanceof ApiError && hasMessage(error.data)) accept([error.data])
      throw error
    }
  }

  const canReopen = attending?.canRoute && !statusCurrent
  const actions: ChatAction[] = []
  if (statusCurrent && canOperate && isOwner) {
    actions.push({ key: 'transfer', label: 'Transferir', onClick: () => onTransfer(statusCurrent) })
    actions.push({ key: 'finish', label: 'Encerrar', tone: 'danger', onClick: () => onClose(statusCurrent) })
  } else if (statusCurrent && canOperate && !statusCurrent.attendantId) {
    actions.push({ key: 'claim', label: claiming ? 'Assumindo…' : 'Assumir', disabled: claiming, tone: 'primary', onClick: () => { void claim() } })
  } else if (canReopen) {
    actions.push({ key: 'reopen', label: chat.closedAt ? 'Reabrir' : 'Abrir atendimento', tone: 'primary', onClick: onReopen })
  }

  const status = isOwner ? { label: 'Em atendimento', tone: 'green' as const }
    : statusCurrent ? { label: 'Na fila', tone: 'amber' as const }
      : chat.closedAt || canReopen ? { label: 'Encerrado', tone: 'neutral' as const }
        : { label: 'Indisponível', tone: 'neutral' as const }
  const subtitle = [displayNumber(jid), statusCurrent?.departmentName || chat.department, presence]
    .filter(Boolean).join(' · ')
  const hint = attendanceError || (providerOnline === false ? 'O canal do WhatsApp está desconectado.'
    : statusCurrent ? 'Assuma o atendimento para responder.'
      : canReopen ? 'Reabra o atendimento para responder.' : 'O atendimento não está disponível para sua conta.')

  const loadMedia = useCallback((id: number, signal: AbortSignal) => api.media(slug, id, signal), [api, slug])

  return (
    <>
      <ChatPanel
        title={statusCurrent?.contactName || chat.name} avatarUrl={contactPhoto} subtitle={subtitle} status={status}
        messages={messages} loading={loading} error={historyError}
        hasMore={Boolean(cursor)} loadingMore={loadingMore}
        onLoadMore={() => { void loadMore() }}
        onRetryHistory={() => setAttempt(previous => previous + 1)}
        actions={actions} onBack={onBack} canCompose={canCompose}
        composeHint={hint} composerKey={`${slug}:${jid}`} draftStore={draftStore}
        typing={typing} onSend={send}
        onTyping={state => { void api.presence(slug, jid, state).catch(() => {}) }}
        loadMedia={loadMedia} onAddContact={setContact}
      />
      {contact && <SaveContactDialog api={api} slug={slug} contact={contact}
        onClose={() => setContact(undefined)}
        onSaved={() => { setContact(undefined); onContactSaved() }}
      />}
    </>
  )
}
