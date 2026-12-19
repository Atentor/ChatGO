import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Layers3, LoaderCircle, Pencil, Plus, Search, UsersRound, X } from 'lucide-react'
import type { RestGoApi } from './api'
import { errorText } from './format'
import { saveMasterDepartment, type MasterAttendant, type MasterDepartment } from './masterApi'
import './master-departments.css'

function searchKey(value: string) {
  return value.trim().normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR')
}

function DepartmentDialog({ api, department, onClose, onSaved }: {
  api: RestGoApi
  department: MasterDepartment | null
  onClose: () => void
  onSaved: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(department?.name ?? '')
  const [description, setDescription] = useState(department?.description ?? '')
  const [active, setActive] = useState(department?.active ?? true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController>(undefined)

  useEffect(() => {
    dialog.current?.showModal()
    return () => request.current?.abort()
  }, [])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (request.current || !name.trim()) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')
    try {
      await saveMasterDepartment(api, { name: name.trim(), description: description.trim(), active }, department?.id, controller.signal)
      if (!controller.signal.aborted) onSaved()
    } catch (failure) {
      if (!controller.signal.aborted) setError(errorText(failure))
    } finally {
      request.current = undefined
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <dialog ref={dialog} className="operation-dialog master-department-dialog" aria-labelledby="department-dialog-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <form onSubmit={save}>
      <header className="operation-heading">
        <h2 id="department-dialog-title">{department ? 'Editar setor' : 'Novo setor'}</h2>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Fechar" disabled={busy}><X size={18} /></button>
      </header>
      <label className="form-field"><span>Nome do setor</span>
        <input autoFocus required maxLength={120} value={name} disabled={busy} onChange={event => setName(event.target.value)} />
      </label>
      <label className="form-field"><span>Descrição <small>(opcional)</small></span>
        <textarea rows={3} maxLength={500} value={description} disabled={busy} onChange={event => setDescription(event.target.value)} />
      </label>
      <label className="department-check"><input type="checkbox" checked={active} disabled={busy} onChange={event => setActive(event.target.checked)} />
        Setor ativo
      </label>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <footer>
        <button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>Cancelar</button>
        <button className="button button-primary" type="submit" disabled={busy || !name.trim()}>
          {busy && <LoaderCircle size={15} className="spin" />}Salvar setor
        </button>
      </footer>
    </form>
  </dialog>
}

export function MasterDepartments({ api, departments, attendants, onSaved }: {
  api: RestGoApi
  departments: MasterDepartment[]
  attendants: MasterAttendant[]
  onSaved: () => void
}) {
  const [search, setSearch] = useState('')
  const [onlyMine, setOnlyMine] = useState(false)
  const [editing, setEditing] = useState<MasterDepartment | null>()
  const myDepartments = attendants.find(person => person.userId === api.session?.user.id)?.departmentIds
  const members = useMemo(() => {
    const result = new Map<number, MasterAttendant[]>()
    for (const attendant of attendants) {
      for (const id of attendant.departmentIds) {
        const group = result.get(id)
        if (group) group.push(attendant)
        else result.set(id, [attendant])
      }
    }
    return result
  }, [attendants])
  const query = searchKey(search)
  const visible = departments.flatMap(department => {
    if (onlyMine && !myDepartments?.includes(department.id)) return []
    const allMembers = members.get(department.id) ?? []
    if (searchKey(department.name).includes(query)) return [{ department, people: allMembers }]
    const people = allMembers.filter(person => searchKey(person.fullName + ' ' + person.email).includes(query))
    return people.length ? [{ department, people }] : []
  })

  return <section className="master-departments" aria-label="Setores de atendimento">
    <header className="department-heading">
      <h2>Setores de atendimento</h2>
      <button type="button" className="button button-primary" onClick={() => setEditing(null)}><Plus size={16} />Novo setor</button>
    </header>
    <div className="department-tools">
      <label className="queue-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" aria-label="Buscar setor ou atendente" placeholder="Buscar setor ou atendente"
          value={search} onChange={event => setSearch(event.target.value)} />
      </label>
      <label className="department-check">
        <input type="checkbox" checked={onlyMine} onChange={event => setOnlyMine(event.target.checked)} />Somente meus setores
      </label>
    </div>
    {visible.length > 0 ? <div className="department-grid">
      {visible.map(({ department, people }) => <article key={department.id} className="department-card" aria-label={department.name}>
        <header>
          <span className="department-icon"><Layers3 size={18} aria-hidden="true" /></span>
          <div className="department-title"><h3>{department.name}</h3><span>{department.active ? 'Ativo' : 'Inativo'}</span></div>
          <button type="button" className="button button-secondary" onClick={() => setEditing(department)} aria-label={`Editar setor ${department.name}`}>
            <Pencil size={14} aria-hidden="true" />Editar
          </button>
        </header>
        {department.description && <p className="department-description">{department.description}</p>}
        <div className="department-members">
          {people.length > 0 ? <ul aria-label={`Atendentes de ${department.name}`}>
            {people.map(person => <li key={person.userId}><UsersRound size={14} aria-hidden="true" />
              <span>{person.fullName || person.email}{(!person.active || !person.userActive) && <small> · Inativo</small>}</span>
            </li>)}
          </ul> : <p>Nenhum atendente vinculado.</p>}
        </div>
      </article>)}
    </div> : <p className="department-empty" role="status">
      {query ? 'Nenhum setor ou atendente encontrado.' : onlyMine ? 'Nenhum setor vinculado à sua conta.' : 'Nenhum setor cadastrado.'}
    </p>}
    {editing !== undefined && <DepartmentDialog api={api} department={editing} onClose={() => setEditing(undefined)}
      onSaved={() => { setEditing(undefined); onSaved() }} />}
  </section>
}
