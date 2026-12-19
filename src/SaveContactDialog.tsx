import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronDown, LoaderCircle, Pencil, UserPlus, X } from 'lucide-react'
import type { RestGoApi } from './api'
import type { SharedContact } from './contracts'
import { displayNumber, errorText } from './format'

export function SaveContactDialog({ api, slug, contact, contactId, onClose, onSaved }: {
  api: RestGoApi
  slug: string
  contact: SharedContact
  contactId?: number
  onClose: () => void
  onSaved: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(contact.name.slice(0, 120))
  const [phone, setPhone] = useState(contact.phones?.[0] ? `+${contact.phones[0]}` : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController>(undefined)
  const editing = contactId !== undefined

  useEffect(() => {
    dialog.current?.showModal()
    return () => request.current?.abort()
  }, [])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (request.current) return
    const normalized = phone.trim().replace(/[\s().-]/g, '')
    if (!name.trim() || !/^\+?[1-9]\d{6,14}$/.test(normalized)) {
      setError('Informe o nome e um número com código do país e DDD.')
      return
    }
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')
    try {
      if (editing) await api.updateContact(slug, contactId, name.trim(), normalized, controller.signal)
      else await api.saveContact(slug, name.trim(), normalized, controller.signal)
      if (!controller.signal.aborted) onSaved()
    } catch (failure) {
      if (!controller.signal.aborted) setError(errorText(failure))
    } finally {
      if (!controller.signal.aborted) {
        request.current = undefined
        setBusy(false)
      }
    }
  }

  return (
    <dialog className="operation-dialog" ref={dialog} aria-labelledby="save-contact-title" onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
      <form onSubmit={save}>
        <header className="operation-heading">
          <span className="operation-icon">{editing ? <Pencil size={21} /> : <UserPlus size={21} />}</span>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Fechar" disabled={busy}><X size={20} /></button>
        </header>
        <h2 id="save-contact-title">{editing ? 'Editar contato' : 'Adicionar contato'}</h2>
        <label className="form-field">
          <span>Nome</span>
          <input value={name} onChange={event => setName(event.target.value)} required maxLength={120} disabled={busy} />
        </label>
        {(contact.phones?.length ?? 0) > 1 && (
          <label className="form-field">
            <span>Números compartilhados</span>
            <span className="form-select">
              <select value={contact.phones?.includes(phone.replace(/^\+/, '')) ? phone.replace(/^\+/, '') : ''} onChange={event => setPhone(`+${event.target.value}`)} disabled={busy}>
                <option value="" disabled>Escolha um número</option>
                {contact.phones?.map(number => <option key={number} value={number}>{displayNumber(`${number}@s.whatsapp.net`)}</option>)}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </span>
          </label>
        )}
        <label className="form-field">
          <span>Número de WhatsApp</span>
          <input type="tel" value={phone} onChange={event => setPhone(event.target.value)} placeholder="+55 (11) 99999-9999" required maxLength={28} disabled={busy} />
          <small>Inclua o código do país e o DDD.</small>
        </label>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <footer>
          <button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="button button-primary" type="submit" disabled={busy}>
            {busy && <LoaderCircle className="spin" size={16} />} Salvar contato
          </button>
        </footer>
      </form>
    </dialog>
  )
}
