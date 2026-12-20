import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight, Building2, CheckCheck, ChevronRight, Clock3, Headset, Inbox,
  LayoutDashboard, ListChecks, LoaderCircle, Network, QrCode, RefreshCw, UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { ContactAvatar } from './Avatar'
import { MasterDirectory } from './MasterDirectory'
import { MasterDepartments } from './MasterDepartments'
import { MasterPairingDialog } from './MasterPairingDialog'
import { CompanySettings } from './CompanySettings'
import { ApiError, type RestGoApi } from './api'
import type { Attendance, AttendanceHistory, AttendanceView, ListPage } from './contracts'
import { activityTime, displayNumber, errorText } from './format'
import { loadMasterOverview, masterAttendants, masterDepartments, type MasterAttendant, type MasterDepartment, type MasterOverview } from './masterApi'
import './master.css'

type Row = Attendance | AttendanceHistory
type OpenView = (view: AttendanceView, row?: Row) => void
type PanelData = { tab: 'overview'; overview: MasterOverview } | { tab: 'management'; departments: MasterDepartment[]; attendants: MasterAttendant[] }
type PanelTab = 'overview' | 'team' | 'departments' | 'company'

function Metric({ page, label, icon: Icon, tone, onClick }: {
  page: ListPage<Row>
  label: string
  icon: LucideIcon
  tone: string
  onClick: () => void
}) {
  return (
    <button type="button" className={`master-metric master-tone-${tone}`} onClick={onClick}>
      <span className="master-metric-icon"><Icon size={19} aria-hidden="true" /></span>
      <span className="master-metric-value">{page.data.length}{page.has_more && '+'}</span>
      <span className="master-metric-label">{label}</span>
      <ArrowUpRight className="master-metric-arrow" size={16} aria-hidden="true" />
    </button>
  )
}

function AttendanceList({ api, slug, online, title, rows, empty, icon: Icon, onSelect }: {
  api: RestGoApi
  slug: string
  online: boolean
  title: string
  rows: Row[]
  empty: string
  icon: LucideIcon
  onSelect: (row: Row) => void
}) {
  return (
    <section className="master-list" aria-label={title}>
      <h2>{title}</h2>
      {rows.length ? <ul>{rows.slice(0, 5).map(row => {
        const name = row.contactName || displayNumber(row.chatJid)
        const closed = 'closedAt' in row
        const at = closed ? row.closedAt : row.openedAt
        return <li key={row.id}>
          <button type="button" className="master-row" onClick={() => onSelect(row)}>
            <ContactAvatar api={api} slug={slug} jid={row.chatJid} name={name} online={online} size="small" />
            <span className="master-row-contact"><strong>{name}</strong><span>{row.departmentName}</span></span>
            <time dateTime={at} title={`${closed ? 'Encerrado' : 'Aberto'} em ${new Date(at).toLocaleString('pt-BR')}`}>{activityTime(at)}</time>
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </li>
      })}</ul> : <p className="master-list-empty"><Icon size={23} strokeWidth={1.6} aria-hidden="true" />{empty}</p>}
    </section>
  )
}

function QueueByDepartment({ queue }: { queue: ListPage<Attendance> }) {
  if (!queue.data.length) return null
  const departments = new Map<number, { name: string; count: number }>()
  for (const row of queue.data) {
    const group = departments.get(row.departmentId)
    if (group) group.count++
    else departments.set(row.departmentId, { name: row.departmentName, count: 1 })
  }
  const groups = [...departments.entries()].sort(([, a], [, b]) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR'))
  return (
    <section className="master-breakdown" aria-label="Fila por setor">
      <h2>Fila por setor</h2>
      {queue.has_more && <p>Distribuição dos primeiros {queue.data.length} atendimentos da fila.</p>}
      <dl>{groups.map(([id, group]) => <div key={id}><dt>{group.name}</dt><dd>{group.count}</dd></div>)}</dl>
    </section>
  )
}

export function MasterPanel({ api, slug, channelName, online, revision, channelsBusy, channelsError, onReloadChannels, onConnected, onOpenView }: {
  api: RestGoApi
  slug: string
  channelName: string
  online: boolean
  revision: number
  channelsBusy: boolean
  channelsError: string
  onReloadChannels: () => void
  onConnected: () => void
  onOpenView: OpenView
}) {
  const [tab, setTab] = useState<PanelTab>(() => !slug && api.session?.account?.role === 'owner' ? 'company' : 'overview')
  const [pairing, setPairing] = useState(false)
  const company = api.session?.account
  const companyTab = tab === 'company' && company?.role === 'owner'
  const mode = companyTab ? 'company' : tab === 'overview' ? 'overview' : 'management'
  const refreshTab = useRef<() => void>(undefined)
  const [data, setData] = useState<PanelData>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (mode === 'company' || (!slug && mode === 'overview')) return
    const request = new AbortController()
    let running = false
    let pending = false
    async function refresh() {
      if (running) {
        pending = true
        return
      }
      running = true
      setLoading(true)
      setError('')
      do {
        pending = false
        try {
          let result: PanelData
          if (mode === 'overview') {
            result = { tab: mode, overview: await loadMasterOverview(api, slug, request.signal) }
          } else {
            const [departments, attendants] = await Promise.all([masterDepartments(api, request.signal), masterAttendants(api, request.signal)])
            result = { tab: 'management', departments, attendants }
          }
          if (request.signal.aborted) return
          setData(result)
          setError('')
        } catch (failure) {
          if (request.signal.aborted) return
          setData(undefined)
          setError(mode === 'management' && failure instanceof ApiError && (failure.status === 404 || failure.status === 405)
            ? 'Atualize o RestGo para habilitar a gestão de atendentes e setores no ChatGO.'
            : errorText(failure))
        }
      } while (pending)
      running = false
      setLoading(false)
    }
    refreshTab.current = () => { void refresh() }
    return () => {
      request.abort()
      refreshTab.current = undefined
    }
  }, [api, slug, mode])

  const overviewRevision = mode === 'overview' ? revision : 0
  useEffect(() => { refreshTab.current?.() }, [api, slug, mode, overviewRevision])

  const channelLoading = mode === 'overview' && channelsBusy
  const busy = channelLoading || ((mode === 'management' || Boolean(slug)) && loading)
  const failure = (mode === 'overview' && channelsError) || error
  const activeData = data?.tab === mode ? data : undefined
  const overview = activeData?.tab === 'overview' ? activeData.overview : undefined

  return (
    <section className="master-page" aria-labelledby="master-title">
      <div className="master-content">
        <header className="master-heading">
          <div><h1 id="master-title">Painel master</h1><p>Gerencie atendentes e setores e acompanhe seus atendimentos.</p></div>
          <div className="master-heading-actions">
            {slug && !online && <button type="button" className="button button-primary" onClick={() => setPairing(true)}>
              <QrCode size={16} aria-hidden="true" />Reconectar WhatsApp
            </button>}
            {!companyTab && <button className="button button-secondary" type="button" disabled={busy} onClick={() => {
              if (mode === 'overview' && (!slug || channelsError)) onReloadChannels()
              else refreshTab.current?.()
            }}><RefreshCw size={15} className={busy ? 'spin' : ''} aria-hidden="true" /> Atualizar</button>}
          </div>
        </header>
        <div className="master-tabs" role="group" aria-label="Seções do painel master">
          <button type="button" aria-pressed={tab === 'overview'} onClick={() => setTab('overview')}><LayoutDashboard size={16} aria-hidden="true" />Visão geral</button>
          <button type="button" aria-pressed={tab === 'team'} onClick={() => setTab('team')}><UsersRound size={16} aria-hidden="true" />Atendentes</button>
          <button type="button" aria-pressed={tab === 'departments'} onClick={() => setTab('departments')}><Network size={16} aria-hidden="true" />Setores</button>
          {company?.role === 'owner' && <button type="button" aria-pressed={companyTab} onClick={() => setTab('company')}><Building2 size={16} aria-hidden="true" />Empresa</button>}
        </div>
        {companyTab ? <CompanySettings api={api} name={company?.companyName} onChannelsChanged={onReloadChannels} />
          : failure ? <p className="inline-error" role="alert">{failure}</p>
          : channelLoading || ((slug || mode === 'management') && !activeData) ? <p className="master-status" role="status"><LoaderCircle size={20} className="spin" />Carregando painel…</p>
          : activeData?.tab === 'management' ? (tab === 'team'
            ? <MasterDirectory api={api} departments={activeData.departments} attendants={activeData.attendants} onSaved={() => refreshTab.current?.()}
                onInvite={company?.role === 'owner' ? () => setTab('company') : undefined} />
            : <MasterDepartments api={api} departments={activeData.departments} attendants={activeData.attendants} onSaved={() => refreshTab.current?.()} />)
          : !slug ? <p className="master-status" role="status"><Inbox size={23} />Nenhum canal de WhatsApp disponível para a sua conta.</p>
          : overview && <>
            <div className="master-metrics">
              <Metric page={overview.queue} label="Na fila dos meus setores" icon={Clock3} tone="amber" onClick={() => onOpenView('queue')} />
              <Metric page={overview.mine} label="Em atendimento comigo" icon={Headset} tone="purple" onClick={() => onOpenView('mine')} />
              <Metric page={overview.history} label="Encerrados por mim" icon={CheckCheck} tone="green" onClick={() => onOpenView('history')} />
            </div>
            <QueueByDepartment queue={overview.queue} />
            <div className="master-lists">
              <AttendanceList api={api} slug={slug} online={online} title="Primeiros da fila" rows={overview.queue.data} icon={Inbox}
                empty="A fila dos seus setores está vazia." onSelect={row => onOpenView('queue', row)} />
              <AttendanceList api={api} slug={slug} online={online} title="Meus últimos encerramentos" rows={overview.history.data} icon={ListChecks}
                empty="Você ainda não encerrou atendimentos neste canal." onSelect={row => onOpenView('history', row)} />
            </div>
          </>}
      </div>
      {pairing && <MasterPairingDialog api={api} slug={slug} name={channelName} onClose={() => setPairing(false)} onConnected={onConnected} />}
    </section>
  )
}
