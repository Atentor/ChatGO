import { useState } from 'react'
import { Pencil, Search, UserPlus } from 'lucide-react'
import { Avatar } from './Avatar'
import type { RestGoApi } from './api'
import { MasterAttendantDialog } from './MasterAttendantDialog'
import type { MasterAttendant, MasterDepartment } from './masterApi'
import './master-directory.css'

function searchable(text: string) {
  return text.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{M}/gu, '')
}

export function MasterDirectory({ api, departments, attendants, onSaved, onInvite }: {
  api: RestGoApi
  departments: MasterDepartment[]
  attendants: MasterAttendant[]
  onSaved: () => void
  onInvite?: () => void
}) {
  const [search, setSearch] = useState('')
  const [sector, setSector] = useState('')
  const [editor, setEditor] = useState<MasterAttendant | 'new'>()
  const [notice, setNotice] = useState('')
  const byId = new Map(departments.map(item => [item.id, item]))
  const query = searchable(search.trim())
  const visible = attendants.filter(member =>
    (!sector || member.departmentIds.includes(Number(sector))) &&
    [member.fullName, member.email, member.signatureName].some(value => searchable(value).includes(query)))

  function openEditor(item: MasterAttendant | 'new') {
    setNotice('')
    setEditor(item)
  }

  return (
    <section className="master-directory" aria-label="Configurar atendentes">
      <div className="master-directory-tools">
        <label className="queue-search master-directory-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" value={search} onChange={event => setSearch(event.target.value)}
            placeholder="Buscar nome, e-mail ou assinatura" aria-label="Buscar atendente" />
        </label>
        <select className="master-sector-filter" aria-label="Filtrar por setor" value={sector} onChange={event => setSector(event.target.value)}>
          <option value="">Todos os setores</option>
          {departments.map(item => <option key={item.id} value={item.id}>{item.name}{!item.active && ' (inativo)'}</option>)}
        </select>
        <button className="button button-primary" type="button" disabled={!departments.length}
          onClick={onInvite ?? (() => openEditor('new'))}><UserPlus size={16} aria-hidden="true" />{onInvite ? 'Convidar atendente' : 'Adicionar atendente'}</button>
      </div>
      {notice && <p className="master-staff-notice" role="status">{notice}</p>}
      {!departments.length && <p className="master-staff-note">Cadastre um setor na aba Setores para adicionar atendentes.</p>}
      <div className="master-staff-card">
        {visible.length ? <ul className="master-staff-list" aria-label="Atendentes">
          {visible.map(member => {
            const name = member.fullName || member.email
            const assignments = member.departmentIds.map(id => byId.get(id)).filter(item => item !== undefined)
            const state = !member.userActive ? 'Conta inativa' : !member.active ? 'Inativo'
              : assignments.some(item => item.active) ? 'Ativo' : 'Sem setor ativo'
            return <li key={member.userId}>
              <div className="master-staff-account">
                <Avatar name={name} seed={member.userId} size="small" />
                <div><strong>{name}</strong>{member.fullName && <small>{member.email}</small>}</div>
              </div>
              <div className="master-staff-assignment">
                <span>{assignments.map(item => item.name).join(', ') || 'Sem setor'}</span>
                <small>{member.isMaster ? 'Master' : 'Atendente'}</small>
              </div>
              <span className={`master-staff-state${state === 'Ativo' ? ' is-active' : ''}`}>{state}</span>
              <button type="button" className="button button-secondary" aria-label={`Editar atendente ${name}`}
                onClick={() => openEditor(member)}><Pencil size={14} aria-hidden="true" />Editar</button>
            </li>
          })}
        </ul> : <p className="master-status" role="status">{attendants.length ? 'Nenhum atendente corresponde aos filtros.' : 'Nenhum atendente cadastrado.'}</p>}
      </div>
      {editor && <MasterAttendantDialog api={api} departments={departments}
        attendant={editor === 'new' ? undefined : editor} onClose={() => setEditor(undefined)}
        onSaved={() => {
          setNotice(editor === 'new' ? 'Atendente adicionado.' : 'Alterações salvas.')
          setEditor(undefined)
          onSaved()
        }} />}
    </section>
  )
}
