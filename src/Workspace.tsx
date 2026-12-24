import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowLeftRight, BookUser, ChevronDown, ChevronRight, CircleAlert, Clock3, Inbox,
  LayoutDashboard, LoaderCircle, LogOut, MessageCircleMore, Plus, RefreshCw, Search, Wifi, WifiOff, X,
} from 'lucide-react'
import type { RestGoApi } from './api'
import type {
  Attendance, AttendanceHistory, AttendanceView, AuthUser, RealtimeEvent, WhatsAppSession,
} from './contracts'
import { Brand } from './Brand'
import { Avatar, ContactAvatar, useAccountAvatar } from './Avatar'
import { ChannelSelector } from './ChannelSelector'
import { ContactLookup } from './ContactLookup'
import { ContactsPanel } from './ContactsPanel'
import { MasterPanel } from './MasterPanel'
import { createChatDraftStore } from './ChatPanel'
import { ConversationPane, type ConversationSelection } from './ConversationPane'
import { activityTime, attachmentLabel, displayNumber, errorText, splitMessageSignature } from './format'
import { watchWhatsAppSession } from './realtime'
import { NotificationCenter } from './NotificationCenter'
import { useWorkspaceNotifications, type AttendanceNotification } from './useWorkspaceNotifications'

type Section = 'attendance' | 'contacts' | 'master'
type Row = Attendance | AttendanceHistory
type EventListener = (event: RealtimeEvent) => void
type Preview = { id: number; text: string; kind: string; at: string }
const previewText = (text: string, direction: string) => (
  direction === 'outgoing' ? splitMessageSignature(text)?.body ?? text : text
)
type Operation =
  | { type: 'open'; chat?: ConversationSelection }
  | { type: 'transfer' | 'close'; chat: ConversationSelection; ticket: Attendance }
type Connection = 'connecting' | 'live' | 'reconnecting' | 'unavailable' | 'denied'

function incomingNotification(slug: string, jid: string, id: number, name: string | undefined, timestamp: string) {
  return { id: `message:${slug}:${id}`, slug, jid, kind: 'message' as const,
    title: 'Nova mensagem', body: name || displayNumber(jid), createdAt: Date.parse(timestamp) || Date.now() }
}

function notifiableMessage(direction: string, kind: string) {
  return direction === 'incoming' && !['reaction', 'revoke', 'revoked'].includes(kind)
}

const views = {
  mine: { label: 'Meus', empty: 'Nenhum atendimento em andamento', hint: 'Assuma uma conversa da fila ou abra um atendimento.' },
  queue: { label: 'Fila', empty: 'A fila está vazia', hint: 'Atendimentos disponíveis nos seus setores aparecem aqui.' },
  history: { label: 'Encerrados', empty: 'Nenhum atendimento encerrado', hint: 'Os atendimentos que você encerrar ficam neste histórico.' },
}

function storedChannel(user: string) {
  try {
    return sessionStorage.getItem(`chatgo.channel.${user}`) ?? ''
  } catch {
    return ''
  }
}

export function Workspace({ api, user }: { api: RestGoApi; user: AuthUser }) {
  const accountPhoto = useAccountAvatar(api, user.avatarUrl)
  const [channels, setChannels] = useState<WhatsAppSession[]>([])
  const [slug, setSlug] = useState('')
  const [channelsBusy, setChannelsBusy] = useState(true)
  const [channelsError, setChannelsError] = useState('')
  const [channelReload, setChannelReload] = useState(0)
  const [view, setView] = useState<AttendanceView>('mine')
  const [selectedSection, setSection] = useState<Section>(user.isMaster === true ? 'master' : 'attendance')
  const section = selectedSection === 'master' && user.isMaster !== true ? 'attendance' : selectedSection
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [chat, setChat] = useState<ConversationSelection>()
  const [operation, setOperation] = useState<Operation>()
  const [notice, setNotice] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const [revision, setRevision] = useState(0)
  const [waitingQueue, setWaitingQueue] = useState<{ slug: string; label: string }>()
  const [sync, setSync] = useState(0)
  const [connection, setConnection] = useState<Connection>('connecting')
  const [previews, setPreviews] = useState<Record<string, Preview>>({})
  const [providerOnline, setProviderOnline] = useState<boolean>()
  const [draftStore] = useState(createChatDraftStore)
  const listeners = useRef(new Set<EventListener>())
  const subscribers = useCallback((listener: EventListener) => {
    listeners.current.add(listener)
    return () => { listeners.current.delete(listener) }
  }, [])
  const refreshQueue = useCallback(() => setRevision(previous => previous + 1), [])
  const currentChannel = channels.find(channel => channel.slug === slug)
  const navigation = useRef<AbortController>(undefined)
  const [pendingNotice, setPendingNotice] = useState<AttendanceNotification>()
  const notifications = useWorkspaceNotifications(api, user.id, slug, section === 'attendance' ? chat?.jid : undefined,
    item => { void openNotification(item) })
  const deliver = notifications.deliver

  useEffect(() => () => navigation.current?.abort(), [])

  useEffect(() => {
    if (channelsBusy || !pendingNotice) return
    setPendingNotice(undefined)
    void openNotification(pendingNotice)
  }, [channelsBusy, pendingNotice])

  useEffect(() => {
    if (selectedSection !== section) setSection(section)
  }, [section, selectedSection])

  useEffect(() => {
    const request = new AbortController()
    setChannelsBusy(true)
    setChannelsError('')
    void api.sessions(request.signal).then(data => {
      if (request.signal.aborted) return
      const available = data.filter(channel => channel.canRead && channel.state !== 'retired')
      setChannels(available)
      setSlug(current => available.find(channel => channel.slug === current)?.slug
        ?? available.find(channel => channel.slug === storedChannel(user.id))?.slug
        ?? available[0]?.slug ?? '')
    }).catch(error => {
      if (!request.signal.aborted) setChannelsError(errorText(error))
    }).finally(() => {
      if (!request.signal.aborted) setChannelsBusy(false)
    })
    return () => request.abort()
  }, [api, channelReload, user.id])

  useEffect(() => {
    if (!slug) return
    try {
      sessionStorage.setItem(`chatgo.channel.${user.id}`, slug)
    } catch {
      // A preferência de canal é opcional.
    }
  }, [slug, user.id])

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 240)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 4200)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!slug) return
    const request = new AbortController()
    setConnection('connecting')
    setProviderOnline(undefined)
    setPreviews({})
    let queueTimer: number | undefined
    let transport = 'connecting'
    let lastPreviewId: number | undefined
    let previewRequest = 0

    function refreshPreviews() {
      const version = ++previewRequest
      void api.conversations(slug, { limit: 100 }, request.signal).then(result => {
        if (request.signal.aborted || version !== previewRequest) return
        const watermark = lastPreviewId
        if (watermark !== undefined) deliver(result.data
          .filter(row => row.lastMessageId > watermark && notifiableMessage(row.lastDirection, row.lastKind))
          .map(row => incomingNotification(slug, row.chatJid, row.lastMessageId, row.name, row.lastTimestamp)))
        lastPreviewId = Math.max(watermark ?? 0, ...result.data.map(row => row.lastMessageId))
        const fresh = { ...Object.fromEntries(result.data.map(row => [row.chatJid, {
          id: row.lastMessageId, kind: row.lastKind, text: previewText(row.lastText, row.lastDirection), at: row.lastTimestamp,
        }])) }
        setPreviews(previous => {
          for (const [jid, item] of Object.entries(previous)) {
            if (!fresh[jid] || fresh[jid].id >= item.id) continue
            fresh[jid] = item
          }
          return fresh
        })
      }).catch(() => { /* A fila e o chat têm carregamento independente. */ })
    }

    function refreshChannelState() {
      void api.sessions(request.signal).then(data => {
        if (request.signal.aborted) return
        const current = data.find(channel => channel.slug === slug)
        if (current) setProviderOnline(current.state === 'connected')
      }).catch(() => { /* O estado anterior permanece até a próxima atualização. */ })
    }

    const stop = watchWhatsAppSession(api, slug, {
      onState(state) {
        transport = state
        setConnection(state)
        if (state === 'denied') void api.validateAttendantSession(request.signal).catch(() => {})
      },
      onSubscribed() {
        refreshPreviews()
        refreshChannelState()
        refreshQueue()
        setSync(previous => previous + 1)
      },
      onEvent(event) {
        if (request.signal.aborted || event.data.sessionSlug !== slug) return
        if ('message' in event.data && event.data.message && event.event.startsWith('whatsapp.message.')) {
          const message = event.data.message
          if (event.event === 'whatsapp.message.received' && notifiableMessage(message.direction, message.kind)) {
            deliver([incomingNotification(slug, message.chatJid, message.id, message.chatName || message.pushName, message.timestamp)])
          }
          if (message.kind !== 'reaction') setPreviews(previous => {
            if ((previous[message.chatJid]?.id ?? 0) > message.id) return previous
            return { ...previous, [message.chatJid]: { id: message.id, kind: message.kind, text: previewText(message.text, message.direction), at: message.timestamp } }
          })
        }
        if (event.event === 'whatsapp.attendance.updated') {
          window.clearTimeout(queueTimer)
          queueTimer = window.setTimeout(refreshQueue, 180)
        }
        if (event.event === 'whatsapp.instance.connected' || event.event === 'whatsapp.instance.disconnected') {
          setProviderOnline(event.data.state === 'connected')
        }
        listeners.current.forEach(listener => listener(event))
      },
    })

    refreshPreviews()
    const poll = window.setInterval(() => {
      if (transport === 'live' || transport === 'denied') return
      refreshPreviews()
      refreshChannelState()
      refreshQueue()
      setSync(previous => previous + 1)
    }, 12_000)
    const recover = () => {
      if (document.hidden) return
      refreshQueue()
      if (transport !== 'live') {
        refreshPreviews()
        refreshChannelState()
        setSync(previous => previous + 1)
      }
    }
    document.addEventListener('visibilitychange', recover)
    return () => {
      stop()
      request.abort()
      window.clearTimeout(queueTimer)
      window.clearInterval(poll)
      document.removeEventListener('visibilitychange', recover)
    }
  }, [api, refreshQueue, slug])

  const refreshAttendance = useRef<() => void>(undefined)
  useEffect(() => {
    if (!slug) return
    const request = new AbortController()
    let baseline: Map<number, Attendance> | undefined
    let running = false
    let pending = false
    async function updateAttendance() {
      const rows = new Map<number, Attendance>()
      for (let page = 1; ; page++) {
        const result = await api.attendance(slug, { page, pageSize: 200 }, request.signal)
        if (request.signal.aborted) return
        for (const row of result.data) rows.set(row.id, row)
        if (!result.has_more || !result.data.length) break
      }
      if (request.signal.aborted) return
      const previous = baseline
      baseline = rows
      let waiting = 0
      const updates: Omit<AttendanceNotification, 'read'>[] = []
      for (const row of rows.values()) {
        if (!row.attendantId) waiting++
        if (!previous) continue
        const before = previous.get(row.id)
        if (before?.openedAt === row.openedAt && before.departmentId === row.departmentId && before.attendantId === row.attendantId) continue
        const assigned = row.attendantId === user.id
        if (row.attendantId && !assigned) continue
        updates.push({ id: `queue:${slug}:${row.id}:${row.openedAt}:${row.departmentId}:${assigned ? 'mine' : 'queue'}`,
          kind: 'queue', slug, jid: row.chatJid, createdAt: Date.now(),
          title: assigned ? 'Atendimento atribuído a você' : 'Novo atendimento na fila',
          body: [row.contactName || displayNumber(row.chatJid), row.departmentName].filter(Boolean).join(' · ') })
      }
      deliver(updates)
      setWaitingQueue({ slug, label: waiting > 1 ? `${waiting} atendimentos aguardando` : waiting ? '1 atendimento aguardando' : '' })
    }
    async function refresh() {
      if (running) { pending = true; return }
      running = true
      do {
        pending = false
        try { await updateAttendance() } catch {
          if (!request.signal.aborted) setWaitingQueue(undefined)
        }
      } while (!request.signal.aborted && pending)
      running = false
    }
    refreshAttendance.current = () => { void refresh() }
    return () => { request.abort(); refreshAttendance.current = undefined }
  }, [api, slug, user.id])
  useEffect(() => { refreshAttendance.current?.() }, [api, revision, slug, user.id])

  const [rows, setRows] = useState<Row[]>([])
  const [listBusy, setListBusy] = useState(true)
  const [listError, setListError] = useState('')
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [moreBusy, setMoreBusy] = useState(false)
  const moreRequest = useRef<AbortController>(undefined)
  const listScope = `${slug}\u0000${view}\u0000${query}`
  const [loadedScope, setLoadedScope] = useState('')
  const readPage = useCallback((number: number, signal: AbortSignal) => {
    const options = { page: number, pageSize: 35, q: query }
    return view === 'history'
      ? api.history(slug, options, signal)
      : api.attendance(slug, { ...options, assignment: view }, signal)
  }, [api, query, slug, view])

  useEffect(() => {
    if (!slug || section !== 'attendance') return
    const request = new AbortController()
    moreRequest.current?.abort()
    setMoreBusy(false)
    setListBusy(true)
    setListError('')
    void readPage(1, request.signal).then(result => {
      if (request.signal.aborted) return
      setRows(result.data)
      setLoadedScope(listScope)
      setPage(result.page)
      setHasMore(result.has_more)
    }).catch(error => {
      if (!request.signal.aborted) setListError(errorText(error))
    }).finally(() => {
      if (!request.signal.aborted) setListBusy(false)
    })
    return () => {
      request.abort()
      moreRequest.current?.abort()
    }
  }, [listScope, readPage, revision, section, slug])

  async function loadMore() {
    if (!hasMore || listBusy || moreBusy) return
    const request = new AbortController()
    moreRequest.current = request
    setMoreBusy(true)
    try {
      const result = await readPage(page + 1, request.signal)
      if (request.signal.aborted) return
      setRows(previous => [...new Map([...previous, ...result.data].map(row => [row.id, row])).values()])
      setPage(result.page)
      setHasMore(result.has_more)
    } catch (error) {
      if (!request.signal.aborted) setNotice(errorText(error))
    } finally {
      if (!request.signal.aborted) setMoreBusy(false)
    }
  }

  function changeChannel(value: string) {
    if (value === slug) return
    navigation.current?.abort()
    setChat(undefined)
    setOperation(undefined)
    setSearch('')
    setQuery('')
    setSlug(value)
  }

  function changeView(next: AttendanceView) {
    navigation.current?.abort()
    setSection('attendance')
    setView(next)
    setSearch('')
    setQuery('')
    setChat(undefined)
  }

  function selectRow(row: Row) {
    navigation.current?.abort()
    setChat({
      slug,
      jid: row.chatJid,
      name: row.contactName || displayNumber(row.chatJid),
      department: row.departmentName,
      ticket: 'closedAt' in row ? undefined : row,
      closedAt: 'closedAt' in row ? row.closedAt : undefined,
    })
  }

  async function openNotification(item?: AttendanceNotification) {
    navigation.current?.abort()
    if (!item) { changeView('mine'); refreshQueue(); return }
    if (channelsBusy) { setPendingNotice(item); return }
    if (!channels.some(channel => channel.slug === item.slug && channel.canRead)) {
      setNotice('Este canal está indisponível para sua conta.')
      return
    }
    const request = new AbortController()
    navigation.current = request
    try {
      if (item.id.startsWith('queue-reminder:')) {
        changeChannel(item.slug)
        changeView('queue')
        refreshQueue()
        return
      }
      let jid = item.jid
      if (!jid && item.kind === 'message') {
        const messageId = Number(item.id.split(':')[2])
        if (Number.isSafeInteger(messageId) && messageId > 0) jid = (await api.message(item.slug, messageId, request.signal)).chatJid
      }
      if (!jid && item.kind === 'queue') {
        const id = item.conversationId ?? Number(item.id.split(':')[2])
        for (let page = 1; Number.isSafeInteger(id) && id > 0; page++) {
          const batch = await api.attendance(item.slug, { page, pageSize: 200 }, request.signal)
          jid = batch.data.find(row => row.id === id)?.chatJid ?? ''
          if (jid || !batch.has_more || !batch.data.length) break
        }
      }
      if (!jid) {
        changeChannel(item.slug)
        changeView(item.kind === 'queue' && !item.id.endsWith(':mine') ? 'queue' : 'mine')
        setNotice('Confira os atendimentos disponíveis no canal.')
        return
      }
      const { attendance } = await api.attendanceStatus(item.slug, jid, request.signal)
      if (request.signal.aborted) return
      if (!attendance) { setNotice('Este atendimento já foi encerrado ou saiu dos seus setores.'); return }
      changeChannel(item.slug)
      changeView(attendance.attendantId === user.id ? 'mine' : 'queue')
      setOperation(undefined)
      setChat({ slug: item.slug, jid: attendance.chatJid, name: attendance.contactName || displayNumber(attendance.chatJid),
        department: attendance.departmentName, ticket: attendance })
    } catch (error) { if (!request.signal.aborted) setNotice(errorText(error)) }
  }

  function operationDone(message: string, nextChat?: ConversationSelection) {
    setOperation(undefined)
    setNotice(message)
    refreshQueue()
    if (nextChat) {
      setChat(nextChat)
      setView('mine')
      setSearch('')
      setQuery('')
    } else if (operation) {
      setChat(undefined)
      if (operation.type === 'close') changeView('history')
    }
  }

  const visibleRows = loadedScope === listScope ? rows : []
  const waitingForList = listBusy && loadedScope !== listScope
  const onlineLabel = connection === 'live' ? 'Em tempo real'
    : connection === 'connecting' || connection === 'reconnecting' ? 'Conectando'
      : 'Atualização periódica'
  const connected = providerOnline ?? (currentChannel ? currentChannel.state === 'connected' : undefined)
  const statusLabel = connected === false ? 'WhatsApp desconectado' : onlineLabel
  const waitingLabel = section !== 'master' && waitingQueue?.slug === slug ? waitingQueue.label : ''
  const name = user.fullName || user.email

  return (
    <main className="workspace">
      <header className="workspace-header">
        <div className="header-identity">
          <Brand subtitle="Atentor" />
          <span className="header-rule" aria-hidden="true" />
          <div className="header-heading">
            <span className="header-title">Central de atendimento</span>
            {slug && <span className={`connection-status ${connection === 'live' && connected !== false ? 'connection-live' : ''}`} title={statusLabel} role="status">
              {connected === false ? <WifiOff size={14} /> : <Wifi size={14} />} <span>{statusLabel}</span>
            </span>}
          </div>
        </div>
        <div className="header-queue-alert" aria-live="polite">
          {waitingLabel && <button className="button queue-waiting-button" type="button"
            onClick={() => changeView('queue')} title="Abrir fila de atendimento">
            <Clock3 size={16} aria-hidden="true" /> {waitingLabel}
          </button>}
        </div>
        <div className="header-controls">
          <NotificationCenter {...notifications.center} />
          <ChannelSelector channels={channels} value={slug} onChange={changeChannel} />
        </div>
      </header>
      <div className={`workspace-content ${section === 'attendance' && chat ? 'has-selection' : ''}`}>
        <nav className="workspace-rail" aria-label="Seções">
          {user.isMaster === true && <button className={`rail-button ${section === 'master' ? 'rail-active' : ''}`} onClick={() => setSection('master')} title="Painel master" aria-label="Painel master" aria-pressed={section === 'master'}><LayoutDashboard size={21} aria-hidden="true" /></button>}
          <button className={`rail-button ${section === 'attendance' ? 'rail-active' : ''}`} onClick={() => changeView('mine')} title="Atendimentos" aria-label="Atendimentos" aria-pressed={section === 'attendance'}><MessageCircleMore size={21} aria-hidden="true" /></button>
          <button className={`rail-button ${section === 'contacts' ? 'rail-active' : ''}`} onClick={() => setSection('contacts')} title="Contatos" aria-label="Contatos" aria-pressed={section === 'contacts'}><BookUser size={21} aria-hidden="true" /></button>
          <div className="rail-account">
            <span title={name} aria-label={name}><Avatar name={name} seed={user.id} size="small" src={accountPhoto} /></span>
            <button className="rail-button" disabled={signingOut} onClick={() => {
              setSigningOut(true)
              void api.logout().catch(failure => setNotice(errorText(failure))).finally(() => setSigningOut(false))
            }} title="Sair da conta" aria-label="Sair da conta"><LogOut size={19} /></button>
          </div>
        </nav>
        {section === 'master' ? (
          <MasterPanel key={slug} api={api} slug={slug} channelName={currentChannel?.name ?? slug}
            online={connected !== false} onConnected={() => setProviderOnline(true)} revision={revision}
            channelsBusy={channelsBusy} channelsError={channelsError}
            onReloadChannels={() => setChannelReload(value => value + 1)}
            onOpenView={(next, row) => {
              changeView(next)
              if (row) selectRow(row)
            }} />
        ) : section === 'contacts' ? (
          <ContactsPanel key={slug} api={api} slug={slug} channelsBusy={channelsBusy} online={connected !== false}
            onUpdated={() => { setNotice('Contato atualizado.'); refreshQueue() }} />
        ) : <>
        <section className="queue-panel" aria-label="Lista de atendimentos">
          <header className="queue-header">
            <div className="queue-title">
              <div><h1>Atendimentos</h1><p>WhatsApp</p></div>
              <button className="button button-primary new-attendance" onClick={() => setOperation({ type: 'open' })} disabled={!slug} title="Novo atendimento"><Plus size={17} /> Novo</button>
            </div>
            <label className="queue-search">
              <Search size={17} aria-hidden="true" />
              <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar atendimento" aria-label="Buscar atendimento" disabled={!slug} maxLength={100} />
              {search && <button type="button" className="icon-button" onClick={() => setSearch('')} aria-label="Limpar busca"><X size={15} /></button>}
            </label>
            <div className="queue-tabs" role="group" aria-label="Situação do atendimento">
              {(Object.keys(views) as AttendanceView[]).map(key => <button key={key} onClick={() => changeView(key)} aria-pressed={view === key} className={view === key ? 'tab-active' : ''}>{views[key].label}</button>)}
            </div>
          </header>
          <div className="queue-list" aria-busy={waitingForList || channelsBusy}>
            {channelsBusy || waitingForList ? <EmptyList icon={<LoaderCircle className="spin" size={22} />} title="Carregando atendimentos…" />
              : channelsError ? <EmptyList icon={<CircleAlert size={22} />} title="Não foi possível carregar os canais" text={channelsError} retry={() => setChannelReload(previous => previous + 1)} />
                : !slug ? <EmptyList icon={<WifiOff size={21} />} title="Nenhum canal disponível" text="Confira se sua conta tem acesso a uma sessão de WhatsApp ativa no RestGo." retry={() => setChannelReload(previous => previous + 1)} />
                  : listError ? <EmptyList icon={<CircleAlert size={22} />} title="Não foi possível carregar a lista" text={listError} retry={refreshQueue} />
                    : visibleRows.length === 0 ? <EmptyList icon={view === 'history' ? <Clock3 size={22} /> : <Inbox size={22} />} title={query ? 'Nenhum resultado' : views[view].empty} text={query ? 'Busque por outro nome, número ou setor.' : views[view].hint} />
                      : visibleRows.map(row => {
                        const contact = row.contactName || displayNumber(row.chatJid)
                        const preview = previews[row.chatJid]
                        const selected = chat?.jid === row.chatJid
                        const timestamp = 'closedAt' in row ? row.closedAt : preview?.at || row.openedAt
                        return (
                          <button className={`queue-row ${selected ? 'queue-row-active' : ''}`} key={row.id} onClick={() => selectRow(row)} aria-current={selected ? 'true' : undefined}>
                            <ContactAvatar api={api} slug={slug} jid={row.chatJid} name={contact} online={connected === true} />
                            <span className="queue-row-body">
                              <span className="queue-row-line"><strong>{contact}</strong><time dateTime={timestamp}>{activityTime(timestamp)}</time></span>
                              <span className="queue-preview">{view !== 'history' && preview ? preview.text || attachmentLabel(preview.kind) : displayNumber(row.chatJid)}</span>
                              <span className="queue-department">{row.departmentName}</span>
                            </span>
                          </button>
                        )
                      })}
            {hasMore && visibleRows.length > 0 && <button className="button button-ghost queue-more" type="button" onClick={() => { void loadMore() }} disabled={moreBusy || listBusy}>{moreBusy ? 'Carregando…' : 'Carregar mais'}</button>}
          </div>
        </section>
        <section className="conversation-area" aria-label="Conversa">
          {chat && currentChannel
            ? <ConversationPane
              key={`${chat.slug}:${chat.jid}`}
              api={api}
              chat={chat}
              userId={user.id}
              providerOnline={connected}
              canSend={currentChannel.canSend}
              observePresence={connection === 'live' && Boolean(currentChannel.realtimePresence)}
              draftStore={draftStore}
              sync={sync}
              attendanceRevision={revision}
              subscribe={subscribers}
              onBack={() => setChat(undefined)}
              onReopen={() => setOperation({ type: 'open', chat })}
              onTransfer={ticket => setOperation({ type: 'transfer', chat, ticket })}
              onClose={ticket => setOperation({ type: 'close', chat, ticket })}
              onClaim={() => operationDone('Atendimento assumido.', chat)}
              onContactSaved={() => { setNotice('Contato salvo na agenda.'); refreshQueue() }}
            />
            : <div className="workspace-empty">
              <div className="empty-illustration"><span><MessageCircleMore size={34} strokeWidth={1.7} /></span><span /><span /></div>
              <h2>Selecione um atendimento</h2>
              <p>Abra uma conversa da lista para ver o histórico e responder ao cliente.</p>
              {slug && <button className="button button-secondary" onClick={() => setOperation({ type: 'open' })}><Plus size={16} /> Novo atendimento</button>}
            </div>}
        </section>
        </>}
      </div>
      {operation && currentChannel && <OperationDialog
        key={`${operation.type}:${operation.chat?.jid ?? ''}`}
        api={api}
        slug={slug}
        operation={operation}
        onDismiss={() => setOperation(undefined)}
        onDone={operationDone}
      />}
      {notice ? <div className="toast" role="status"><span>{notice}</span><button className="icon-button" aria-label="Fechar aviso" onClick={() => setNotice('')}><X size={16} /></button></div>
        : notifications.toast && <div className="toast activity-toast">
          <button type="button" onClick={() => notifications.open(notifications.toast!.id)}>
            <span role="status"><strong>{notifications.toast.title}</strong><span>{notifications.toast.body}</span></span>
          </button>
          <button type="button" className="icon-button" aria-label="Fechar notificação" onClick={notifications.dismissToast}><X size={16} /></button>
        </div>}
    </main>
  )
}

function EmptyList({ icon, title, text, retry }: { icon: React.ReactNode; title: string; text?: string; retry?: () => void }) {
  return <div className="queue-empty"><span>{icon}</span><strong>{title}</strong>{text && <p>{text}</p>}{retry && <button className="button button-secondary" onClick={retry}><RefreshCw size={14} /> Atualizar</button>}</div>
}

function OperationDialog({ api, slug, operation, onDismiss, onDone }: {
  api: RestGoApi
  slug: string
  operation: Operation
  onDismiss: () => void
  onDone: (message: string, chat?: ConversationSelection) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const phoneInput = useRef<HTMLInputElement>(null)
  const [directory, setDirectory] = useState<Awaited<ReturnType<RestGoApi['directory']>>>()
  const [phone, setPhone] = useState('')
  const [contactName, setContactName] = useState('')
  const [department, setDepartment] = useState(operation.type === 'transfer' ? String(operation.ticket.departmentId) : '')
  const [attendant, setAttendant] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(operation.type !== 'close')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const departments = directory?.departments.filter(item => operation.type === 'transfer' || item.canOpen) ?? []
  const attendants = directory?.attendants.filter(item => item.departmentIds.includes(Number(department)) && item.userId !== (operation.type === 'transfer' ? operation.ticket.attendantId : '')) ?? []
  const title = operation.type === 'close' ? 'Encerrar atendimento'
    : operation.type === 'transfer' ? 'Transferir atendimento'
      : operation.chat ? 'Reabrir atendimento' : 'Novo atendimento'

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  useEffect(() => {
    if (operation.type === 'close') return
    const request = new AbortController()
    setLoading(true)
    setError('')
    void api.directory(slug, request.signal).then(result => {
      if (request.signal.aborted) return
      setDirectory(result)
      const options = result.departments.filter(item => operation.type === 'transfer' || item.canOpen)
      setDepartment(previous => options.some(option => String(option.id) === previous) ? previous
        : options.length === 1 ? String(options[0].id) : '')
    }).catch(failure => {
      if (!request.signal.aborted) setError(errorText(failure))
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false)
    })
    return () => request.abort()
  }, [api, attempt, operation.type, slug])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || loading) return
    const digits = phone.replace(/\D/g, '')
    if (operation.type === 'open' && !operation.chat && (digits.length < 8 || digits.length > 15)) {
      setError('Informe o número com código do país e DDD.')
      return
    }
    setBusy(true)
    setError('')
    try {
      if (operation.type === 'close') {
        await api.closeAttendance(slug, operation.ticket.id, operation.ticket.openedAt)
        onDone('Atendimento encerrado.')
      } else if (operation.type === 'transfer') {
        await api.routeAttendance(slug, {
          chatJid: operation.chat.jid, departmentId: Number(department),
          attendantId: attendant, openedAt: operation.ticket.openedAt,
        })
        onDone('Atendimento transferido.')
      } else {
        const result = await api.routeAttendance(slug, {
          chatJid: operation.chat?.jid ?? `+${digits}`, departmentId: Number(department),
        })
        const item = result.attendance
        if (!item) throw new Error('O RestGo não retornou o atendimento aberto.')
        onDone(operation.chat ? 'Atendimento reaberto.' : 'Atendimento aberto.', {
          slug,
          jid: item.chatJid,
          name: item.contactName || displayNumber(item.chatJid),
          department: item.departmentName,
          ticket: item,
        })
      }
    } catch (failure) {
      setError(errorText(failure))
      setBusy(false)
    }
  }

  return (
    <dialog className="operation-dialog" ref={dialog} aria-labelledby="operation-title" onCancel={event => { event.preventDefault(); if (!busy) onDismiss() }}>
      <form onSubmit={submit}>
        <header className="operation-heading">
          <span className="operation-icon">{operation.type === 'transfer' ? <ArrowLeftRight size={21} /> : operation.type === 'close' ? <Inbox size={21} /> : <MessageCircleMore size={21} />}</span>
          <button className="icon-button" type="button" onClick={onDismiss} aria-label="Fechar" disabled={busy}><X size={20} /></button>
        </header>
        <h2 id="operation-title">{title}</h2>
        {operation.type === 'close'
          ? <p className="operation-text">Encerrar a conversa com <strong>{operation.chat.name}</strong>? O histórico ficará disponível em Encerrados.</p>
          : <>
            {operation.chat && <p className="operation-text">{operation.chat.name}</p>}
            {!operation.chat && <>
              <label className="form-field">
                <span>Número de WhatsApp</span>
                <input ref={phoneInput} type="tel" value={phone} onChange={event => {
                  setPhone(event.target.value)
                  setContactName('')
                }} autoComplete="tel" placeholder="+55 (11) 99999-9999" required maxLength={28} disabled={busy} />
                <small>{contactName || 'Inclua o código do país e o DDD.'}</small>
              </label>
              <ContactLookup key={slug} api={api} slug={slug} disabled={busy} onSelect={contact => {
                setPhone(displayNumber(`${contact.phone}@s.whatsapp.net`))
                setContactName(contact.name)
                phoneInput.current?.focus()
              }} />
            </>}
            <label className="form-field"><span>Setor</span><span className="form-select">
              <select value={department} onChange={event => { setDepartment(event.target.value); setAttendant('') }} required disabled={loading || !directory || busy}>
                <option value="">{loading ? 'Carregando setores…' : 'Selecione um setor'}</option>
                {departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select><ChevronDown size={16} />
            </span></label>
            {operation.type === 'transfer' && <label className="form-field"><span>Destino</span><span className="form-select">
              <select value={attendant} onChange={event => setAttendant(event.target.value)} disabled={!department || busy}>
                <option value="">Fila do setor</option>
                {attendants.map(item => <option key={item.userId} value={item.userId}>{item.fullName}</option>)}
              </select><ChevronDown size={16} />
            </span></label>}
            {directory && departments.length === 0 && <p className="inline-error" role="status">Sua conta não tem um setor ativo disponível para esta operação.</p>}
          </>}
        {error && <p className="inline-error" role="alert">{error}</p>}
        <footer>
          <button className="button button-secondary" type="button" onClick={onDismiss} disabled={busy}>Cancelar</button>
          {error && !directory && operation.type !== 'close'
            ? <button className="button button-primary" type="button" onClick={() => setAttempt(previous => previous + 1)}>Tentar novamente</button>
            : <button className={`button ${operation.type === 'close' ? 'button-danger' : 'button-primary'}`} type="submit" disabled={busy || loading || (operation.type !== 'close' && !department)}>
              {busy ? <LoaderCircle size={16} className="spin" /> : operation.type === 'transfer' ? <ChevronRight size={16} /> : null}
              {operation.type === 'close' ? 'Encerrar' : operation.type === 'transfer' ? 'Transferir' : 'Abrir atendimento'}
            </button>}
        </footer>
      </form>
    </dialog>
  )
}
