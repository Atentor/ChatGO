import { useEffect, useId, useRef, useState } from 'react'
import { Bell, BellOff, BellRing, Check, CheckCheck, Clock3, Inbox, MessageCircle, Monitor, Settings2, Trash2, X } from 'lucide-react'
import './notification-center.css'

export interface NotificationEntry {
  id: string
  kind: 'message' | 'queue'
  title: string
  body: string
  createdAt: number
  read: boolean
}

export interface NotificationPreferences {
  messages: boolean
  queue: boolean
  system: boolean
}

export type SystemNotificationPermission = NotificationPermission | 'unsupported' | 'insecure'
export type NotificationPushStatus = 'idle' | 'pending' | 'active' | 'unavailable' | 'error'
export const notificationHistoryLimit = 60

interface NotificationCenterProps {
  userId: string
  entries: NotificationEntry[]
  preferences: NotificationPreferences
  permission: SystemNotificationPermission
  onPreferencesChange: (value: NotificationPreferences) => void
  onEnableSystem: () => Promise<void>
  onTestSystem: () => Promise<void>
  pushStatus?: NotificationPushStatus
  onEnablePush?: () => Promise<void>
  onOpenEntry: (id: string) => void
  onMarkRead: (id: string) => void
  onMarkAllRead: () => void
  onClear: () => void
}

type Panel = 'activity' | 'settings'
const reminderDelay = 7 * 24 * 60 * 60 * 1000
const dateFormatter = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' })
const timeFormatter = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })

function readReminder(key: string) {
  try { return Number(localStorage.getItem(key)) || 0 } catch { return 0 }
}

function timeLabel(timestamp: number) {
  const date = new Date(timestamp)
  return date.toDateString() === new Date().toDateString()
    ? timeFormatter.format(date)
    : `${dateFormatter.format(date)} · ${timeFormatter.format(date)}`
}

const permissionHints: Record<SystemNotificationPermission, string> = {
  default: 'Ative para receber avisos na área de trabalho enquanto atende em outra janela.',
  granted: 'O navegador tem permissão para exibir avisos na área de trabalho.',
  denied: 'Nas permissões deste site, ao lado do endereço no navegador, altere Notificações para Permitir.',
  unsupported: 'Para receber avisos na área de trabalho, abra o ChatGO em um navegador com suporte a notificações.',
  insecure: 'Acesse o ChatGO por HTTPS para ativar os avisos na área de trabalho.',
}

const pushHints: Record<NotificationPushStatus, string> = {
  idle: 'Ative a entrega em segundo plano neste dispositivo.',
  pending: 'Configurando a entrega em segundo plano…',
  active: 'Ativada neste dispositivo.',
  unavailable: 'A entrega com a central fechada está indisponível neste ambiente.',
  error: 'Não foi possível configurar a entrega em segundo plano.',
}

export function NotificationCenter({
  userId, entries, preferences, permission, onPreferencesChange, onEnableSystem, onTestSystem, pushStatus = 'unavailable', onEnablePush,
  onOpenEntry, onMarkRead, onMarkAllRead, onClear,
}: NotificationCenterProps) {
  const id = useId()
  const reminderKey = `chatgo.notifications.remindAfter.${userId}`
  const [remindAfter, setRemindAfter] = useState(() => readReminder(reminderKey))
  const [panel, setPanel] = useState<Panel | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [working, setWorking] = useState(false)
  const pending = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const bell = useRef<HTMLButtonElement>(null)
  const open = panel !== null
  const unread = entries.filter(entry => !entry.read).length
  const systemOn = preferences.system && permission === 'granted'
  const available = ['default', 'granted'].includes(permission)
  const systemStatus = permission === 'denied' ? 'Avisos bloqueados pelo navegador'
    : permission === 'insecure' ? 'Avisos indisponíveis sem HTTPS'
    : permission === 'unsupported' ? 'Navegador sem suporte a avisos'
    : !systemOn ? 'Avisos da área de trabalho desativados' : ''
  const bellLabel = ['Notificações', unread ? `${unread} não ${unread === 1 ? 'lida' : 'lidas'}` : '', systemStatus].filter(Boolean).join(', ')
  const showReminder = !open && !systemOn && permission !== 'unsupported' && Date.now() >= remindAfter

  useEffect(() => {
    setRemindAfter(readReminder(reminderKey))
    function sync(event: StorageEvent) {
      if (event.key === null || event.key === reminderKey) setRemindAfter(readReminder(reminderKey))
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [reminderKey])

  useEffect(() => {
    const modal = dialog.current
    if (!modal || !open) return
    modal.showModal()
    return () => modal.close()
  }, [open])

  function postpone() {
    const until = Date.now() + reminderDelay
    setRemindAfter(until)
    try { localStorage.setItem(reminderKey, String(until)) } catch { /* Usa o estado desta aba. */ }
  }

  function choosePanel(next: Panel) {
    setConfirmClear(false)
    setFeedback('')
    setPanel(next)
  }

  function close() {
    dialog.current?.close()
    setPanel(null)
    bell.current?.focus()
  }

  async function act(action: 'enable' | 'test' | 'push') {
    if (pending.current) return
    pending.current = true
    setWorking(true)
    setFeedback('')
    try {
      if (action === 'test') {
        await onTestSystem()
        setFeedback('Notificação de teste enviada.')
      } else if (action === 'push') {
        await (onEnablePush ?? onEnableSystem)()
      } else {
        await onEnableSystem()
      }
    } catch (failure) {
      setFeedback(failure instanceof Error ? failure.message : 'Não foi possível exibir a notificação.')
    } finally {
      pending.current = false
      setWorking(false)
    }
  }

  function invite() {
    postpone()
    choosePanel('settings')
    if (available) void act('enable')
  }

  return <>
    <button ref={bell} className="icon-button notification-trigger" type="button" title={bellLabel}
      aria-label={bellLabel}
      aria-haspopup="dialog" aria-expanded={open} onClick={() => { postpone(); choosePanel('activity') }}>
      {systemStatus ? <BellOff className="notification-off" size={18} aria-hidden="true" /> : <Bell size={18} aria-hidden="true" />}
      {unread > 0 && <span aria-hidden="true" className="notification-count">{unread > 99 ? '99+' : unread}</span>}
    </button>

    {showReminder && <section className="notification-reminder" aria-label="Avisos do sistema">
      <span className="notification-type-icon"><BellRing size={18} aria-hidden="true" /></span>
      <div><strong>{available ? 'Receba avisos na área de trabalho' : systemStatus}</strong>
        <p>{available ? 'Acompanhe novas mensagens e entradas na fila mesmo em outra janela.' : permissionHints[permission]}</p>
        <div className="notification-reminder-actions">
          <button className="button button-primary" type="button" onClick={invite}>{available ? 'Ativar avisos' : 'Ver preferências'}</button>
          <button className="button button-ghost" type="button" title="Lembrar em sete dias" onClick={postpone}>Agora não</button>
        </div>
      </div>
    </section>}

    {open && <dialog ref={dialog} className="notification-panel" aria-labelledby={id}
      onCancel={event => { event.preventDefault(); close() }}
      onClick={event => { if (event.target === event.currentTarget) {
        const rect = event.currentTarget.getBoundingClientRect()
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close()
      } }}>
      <header className="notification-heading">
        <h2 id={id}>Notificações</h2>
        <button type="button" autoFocus className="icon-button" aria-label="Fechar notificações" onClick={close}><X size={18} /></button>
      </header>
      <nav className="notification-nav" aria-label="Seções de notificações">
        <button type="button" aria-pressed={panel === 'activity'} onClick={() => choosePanel('activity')}><Inbox size={16} />Atividade</button>
        <button type="button" aria-pressed={panel === 'settings'} onClick={() => choosePanel('settings')}><Settings2 size={16} />Preferências</button>
      </nav>
      {panel === 'activity' ? <div className="notification-activity">
        {entries.length > 0 ? <>
          <div className="notification-toolbar">
            <button type="button" className="notification-link" disabled={!unread} onClick={onMarkAllRead}><CheckCheck size={15} />Marcar todas como lidas</button>
            <button type="button" className="icon-button" title="Limpar histórico" aria-label="Limpar histórico" onClick={() => setConfirmClear(true)}><Trash2 size={15} /></button>
          </div>
          {confirmClear && <div className="notification-confirm"><p>Limpar o histórico de notificações?</p><div>
            <button type="button" className="button button-secondary" onClick={() => setConfirmClear(false)}>Cancelar</button>
            <button type="button" className="button button-primary" onClick={() => { onClear(); setConfirmClear(false) }}>Limpar</button>
          </div></div>}
          <ul className="notification-list" aria-label="Histórico de notificações">
            {entries.map(entry => <li key={entry.id} className={`notification-item${entry.read ? '' : ' is-unread'}`}>
              <button className="notification-open" type="button" onClick={() => { close(); onOpenEntry(entry.id) }}>
                <span className={`notification-type-icon notification-type-${entry.kind}`}>
                  {entry.kind === 'message' ? <MessageCircle size={16} aria-hidden="true" /> : <Clock3 size={16} aria-hidden="true" />}
                </span>
                <span className="notification-copy"><strong>{entry.title}</strong><span>{entry.body}</span>
                  <time dateTime={new Date(entry.createdAt).toISOString()}>{timeLabel(entry.createdAt)}</time>
                </span>
              </button>
              {!entry.read && <button type="button" className="icon-button notification-mark" aria-label={`Marcar como lida: ${entry.title}`}
                title="Marcar como lida" onClick={() => onMarkRead(entry.id)}><Check size={15} /></button>}
            </li>)}
          </ul>
          <p className="notification-history-note">Até {notificationHistoryLimit} avisos recentes.</p>
        </> : <p className="notification-empty"><Inbox size={28} strokeWidth={1.5} aria-hidden="true" />Nenhuma notificação por aqui.</p>}
      </div> : <div className="notification-settings">
        <section aria-labelledby={id + '-events'}><h3 id={id + '-events'}>Receber avisos de</h3>
          <p>Escolha as atividades do canal selecionado.</p>
          <label className="notification-setting"><span><MessageCircle size={16} />Novas mensagens</span>
            <input type="checkbox" checked={preferences.messages} onChange={event => onPreferencesChange({ ...preferences, messages: event.target.checked })} /></label>
          <label className="notification-setting"><span><Clock3 size={16} />Fila e atribuições</span>
            <input type="checkbox" checked={preferences.queue} onChange={event => onPreferencesChange({ ...preferences, queue: event.target.checked })} /></label>
        </section>
        <section aria-labelledby={id + '-system'}><h3 id={id + '-system'}><Monitor size={17} />Notificações do sistema</h3>
          {systemStatus && <div className="notification-system-status" role="status"><BellOff size={16} aria-hidden="true" />{systemStatus}</div>}
          {permission === 'granted' && <label className="notification-setting"><span>Exibir na área de trabalho</span><input type="checkbox" checked={systemOn} disabled={working}
            onChange={event => {
              if (event.target.checked) void act('enable')
              else { postpone(); onPreferencesChange({ ...preferences, system: false }); setFeedback('') }
            }} /></label>}
          <p>{permissionHints[permission]}</p>
          {(systemOn || permission === 'default') && <button type="button" className="button button-secondary" disabled={working} onClick={() => { void act(systemOn ? 'test' : 'enable') }}>
            <BellRing size={15} />{systemOn ? 'Testar notificação' : 'Ativar avisos'}</button>}
          {systemOn && /Windows/i.test(navigator.userAgent) && <p>No Windows, confira as notificações do navegador e o modo Não incomodar em Configurações → Sistema → Notificações.</p>}
          {systemOn && <div className="notification-push">
            <strong>Com o ChatGO fechado</strong>
            <p role="status">{pushHints[pushStatus]}</p>
            {(pushStatus === 'idle' || pushStatus === 'error') && <button type="button" className="notification-link" disabled={working}
              onClick={() => { void act('push') }}>{pushStatus === 'error' ? 'Tentar novamente' : 'Ativar entrega'}</button>}
          </div>}
          {feedback && <p className="notification-feedback" role="status">{feedback}</p>}
        </section>
      </div>}
    </dialog>}
  </>
}
