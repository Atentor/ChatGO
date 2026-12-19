import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronLeft, ChevronRight, LoaderCircle, Search, X } from 'lucide-react'
import type { RestGoApi } from './api'
import type { ListPage } from './contracts'
import { errorText } from './format'
import {
  masterAttendantUsers, saveMasterAttendant,
  type MasterAttendant, type MasterAttendantUser, type MasterDepartment,
} from './masterApi'

function AccountPicker({ api, onSelect }: { api: RestGoApi; onSelect: (account: MasterAttendantUser) => void }) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<ListPage<MasterAttendantUser>>()
  const [failure, setFailure] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const request = new AbortController()
    const timer = window.setTimeout(() => {
      void masterAttendantUsers(api, { q: query.trim(), page }, request.signal).then(users => {
        if (!request.signal.aborted) setResult(users)
      }).catch(reason => {
        if (!request.signal.aborted) setFailure(errorText(reason))
      })
    }, query ? 200 : 0)
    return () => {
      window.clearTimeout(timer)
      request.abort()
    }
  }, [api, query, page, retry])

  function changePage(value: number) {
    setResult(undefined)
    setFailure('')
    setPage(value)
  }

  return <div className="master-account-picker">
    <label className="form-field"><span>Conta do atendente</span>
      <input type="search" autoFocus placeholder="Buscar por nome ou e-mail" maxLength={120} value={query}
        onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }}
        onChange={event => { setQuery(event.target.value); changePage(1) }} />
    </label>
    {failure ? <div className="master-picker-message">
      <p className="inline-error" role="alert">{failure}</p>
      <button type="button" className="button button-secondary" onClick={() => { setFailure(''); setRetry(value => value + 1) }}>Tentar novamente</button>
    </div> : !result ? <p className="contact-lookup-status" role="status">Buscando contas…</p>
      : !result.data.length ? <p className="contact-lookup-status" role="status">{query.trim()
        ? 'Nenhuma conta disponível corresponde à busca.' : 'Nenhuma conta ativa disponível para vincular.'}</p>
      : <ul className="contact-lookup-results" aria-label="Contas disponíveis">
        {result.data.map(account => <li key={account.id}>
          <button type="button" onClick={() => onSelect(account)}>
            <span className="contact-row-copy"><strong>{account.fullName || account.email}</strong>
              {account.fullName && <span>{account.email}</span>}</span><ChevronRight size={15} aria-hidden="true" />
          </button>
        </li>)}
      </ul>}
    {result && (page > 1 || result.has_more) && <div className="master-picker-pages">
      <button type="button" className="icon-button" disabled={page === 1} aria-label="Página anterior de contas"
        onClick={() => changePage(page - 1)}><ChevronLeft size={17} /></button>
      <span>Página {page}</span>
      <button type="button" className="icon-button" disabled={!result.has_more} aria-label="Próxima página de contas"
        onClick={() => changePage(page + 1)}><ChevronRight size={17} /></button>
    </div>}
  </div>
}

export function MasterAttendantDialog({ api, attendant, departments, onSaved, onClose }: {
  api: RestGoApi
  attendant?: MasterAttendant
  departments: MasterDepartment[]
  onSaved: () => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const request = useRef<AbortController>(undefined)
  const [account, setAccount] = useState<MasterAttendantUser>()
  const [signature, setSignature] = useState(attendant?.signatureName ?? '')
  const [active, setActive] = useState(attendant?.active ?? true)
  const [selected, setSelected] = useState<number[]>(attendant?.departmentIds ?? [])
  const [filter, setFilter] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const visible = departments.filter(item => item.name.toLocaleLowerCase('pt-BR').includes(filter.trim().toLocaleLowerCase('pt-BR')))
  const userId = attendant?.userId ?? account?.id
  const self = Boolean(userId && userId === api.session?.user.id)
  const hasActiveSector = departments.some(item => item.active && selected.includes(item.id))
  const identity = attendant ?? account

  useEffect(() => {
    const modal = dialog.current
    modal?.showModal()
    return () => {
      request.current?.abort()
      modal?.close()
    }
  }, [])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (request.current) return
    if (!userId || !selected.length) {
      setError(!userId ? 'Selecione uma conta para o atendente.' : 'Selecione pelo menos um setor.')
      dialog.current?.querySelector<HTMLInputElement>(!userId ? '.master-account-picker input' : '.master-staff-sectors input')?.focus()
      return
    }
    const signatureName = signature.trim()
    if ((attendant && !signatureName) || /[*_~`\p{Cc}\u2028\u2029]/u.test(signatureName)) {
      setError('Informe uma assinatura em uma linha, sem caracteres de formatação.')
      return
    }
    const controller = new AbortController()
    request.current = controller
    setSaving(true)
    setError('')
    try {
      await saveMasterAttendant(api, { userId, active, departmentIds: selected,
        ...(signatureName ? { signatureName } : {}) }, !attendant, controller.signal)
      if (!controller.signal.aborted) onSaved()
    } catch (reason) {
      if (!controller.signal.aborted) setError(errorText(reason))
    } finally {
      if (!controller.signal.aborted) {
        request.current = undefined
        setSaving(false)
      }
    }
  }

  return <dialog className="operation-dialog master-attendant-dialog" ref={dialog} aria-labelledby="master-attendant-title"
    onCancel={event => { event.preventDefault(); if (!saving) onClose() }}>
    <form onSubmit={save}>
      <header className="operation-heading"><h2 id="master-attendant-title">{attendant ? 'Editar atendente' : 'Adicionar atendente'}</h2>
        <button type="button" className="icon-button" aria-label="Fechar" onClick={onClose} disabled={saving}><X size={19} /></button>
      </header>
      <fieldset disabled={saving} className="master-staff-fields">
        {identity ? <div className="master-picked-account">
          <div><strong>{identity.fullName || identity.email}</strong>{identity.fullName && <small>{identity.email}</small>}</div>
          {!attendant && <button type="button" className="button button-ghost" onClick={() => setAccount(undefined)}>Trocar conta</button>}
        </div> : <AccountPicker api={api} onSelect={setAccount} />}
        <label className="form-field">
          <span>Assinatura nas mensagens</span>
          <input value={signature} onChange={event => setSignature(event.target.value)} maxLength={120} required={Boolean(attendant)} autoFocus={Boolean(attendant)}
            placeholder="Usar o nome da conta" />
        </label>
        <fieldset className="master-staff-sectors">
          <legend>Setores de atendimento</legend>
          {departments.length > 6 && <label className="queue-search">
            <Search size={16} aria-hidden="true" />
            <input type="search" aria-label="Buscar setor" placeholder="Buscar setor" value={filter}
              onChange={event => setFilter(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }} />
          </label>}
          <div className="master-staff-choices">
            {visible.map(item => <label key={item.id}>
              <input type="checkbox" checked={selected.includes(item.id)}
                onChange={event => setSelected(event.target.checked ? [...selected, item.id] : selected.filter(id => id !== item.id))} />
              <span>{item.name}</span>{!item.active && <small>Inativo</small>}
            </label>)}
            {!visible.length && <small>Nenhum setor encontrado.</small>}
          </div>
        </fieldset>
        <label className="master-staff-active">
          <input type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} />
          Atendente ativo
        </label>
        {self && selected.length > 0 && (!active || !hasActiveSector) && <p className="master-staff-note">Ao salvar, você perderá o acesso ao ChatGO com esta conta.</p>}
        {attendant && !attendant.userActive && <p className="master-staff-note">Esta conta está inativa no RestGo.</p>}
      </fieldset>
      {error && <p role="alert" className="inline-error">{error}</p>}
      <footer>
        <button type="button" className="button button-secondary" onClick={onClose} disabled={saving}>Cancelar</button>
        <button type="submit" className="button button-primary" disabled={saving}>
          {saving && <LoaderCircle size={15} className="spin" aria-hidden="true" />}Salvar atendente
        </button>
      </footer>
    </form>
  </dialog>
}
