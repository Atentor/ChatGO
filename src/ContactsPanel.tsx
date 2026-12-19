import { useEffect, useRef, useState } from 'react'
import { BookUser, CircleAlert, LoaderCircle, Pencil, RefreshCw, Search, X } from 'lucide-react'
import { ApiError, type RestGoApi } from './api'
import { ContactAvatar } from './Avatar'
import type { SavedContact } from './contracts'
import { displayNumber, errorText } from './format'
import { SaveContactDialog } from './SaveContactDialog'

export function ContactsPanel({ api, slug, channelsBusy, online, onUpdated }: {
  api: RestGoApi
  slug: string
  channelsBusy: boolean
  online: boolean
  onUpdated: () => void
}) {
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState<SavedContact[]>([])
  const [cursor, setCursor] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const [pageError, setPageError] = useState('')
  const [reload, setReload] = useState(0)
  const [editing, setEditing] = useState<SavedContact>()
  const moreRequest = useRef<AbortController>(undefined)

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 240)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    if (!slug) return
    const request = new AbortController()
    setLoading(true)
    setLoadingMore(false)
    setError('')
    setPageError('')
    void api.listContacts(slug, { q: query, limit: 35 }, request.signal).then(page => {
      if (request.signal.aborted) return
      setRows(page.data)
      setCursor(page.nextCursor)
    }).catch(failure => {
      if (request.signal.aborted) return
      setError(failure instanceof ApiError && failure.status === 404 && !failure.code
        ? 'Esta versão do RestGo ainda não oferece a agenda para atendentes.'
        : errorText(failure))
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false)
    })
    return () => {
      request.abort()
      moreRequest.current?.abort()
      moreRequest.current = undefined
    }
  }, [api, query, reload, slug])

  async function loadMore() {
    if (!cursor || moreRequest.current) return
    const request = new AbortController()
    moreRequest.current = request
    setLoadingMore(true)
    setPageError('')
    try {
      const page = await api.listContacts(slug, { q: query, limit: 35, before: cursor }, request.signal)
      if (request.signal.aborted) return
      setRows(previous => [...new Map([...previous, ...page.data].map(contact => [contact.id, contact])).values()])
      setCursor(page.nextCursor)
    } catch (failure) {
      if (!request.signal.aborted) setPageError(errorText(failure))
    } finally {
      if (!request.signal.aborted) {
        moreRequest.current = undefined
        setLoadingMore(false)
      }
    }
  }

  return (
    <section className="contacts-page" aria-labelledby="contacts-title">
      <header className="contacts-header">
        <h1 id="contacts-title">Contatos</h1>
        <label className="queue-search contacts-search">
          <Search size={17} aria-hidden="true" />
          <input type="search" value={search} onChange={event => setSearch(event.target.value)}
            placeholder="Buscar por nome ou telefone" aria-label="Buscar contatos" maxLength={120} disabled={!slug} />
          {search && <button type="button" className="icon-button" onClick={() => setSearch('')} aria-label="Limpar busca"><X size={15} /></button>}
        </label>
      </header>
      <div className="contacts-scroll" aria-busy={channelsBusy || Boolean(slug && loading)}>
        {channelsBusy || (slug && loading) ? (
          <div className="queue-empty" role="status"><span><LoaderCircle className="spin" size={22} /></span><strong>Carregando contatos…</strong></div>
        ) : !slug ? (
          <div className="queue-empty"><span><BookUser size={22} /></span><strong>Nenhum canal disponível</strong></div>
        ) : error ? (
          <div className="queue-empty" role="alert">
            <span><CircleAlert size={22} /></span><strong>Não foi possível carregar os contatos</strong><p>{error}</p>
            <button type="button" className="button button-secondary" onClick={() => setReload(previous => previous + 1)}><RefreshCw size={14} /> Atualizar</button>
          </div>
        ) : rows.length === 0 ? (
          <div className="queue-empty"><span><BookUser size={22} /></span><strong>{query ? 'Nenhum contato encontrado' : 'Nenhum contato salvo'}</strong></div>
        ) : (
          <>
            <ul className="contacts-list">
              {rows.map(contact => (
                <li key={contact.id} className="contact-row">
                  <ContactAvatar api={api} slug={slug} jid={contact.chatJid || `${contact.phone}@s.whatsapp.net`}
                    name={contact.name} online={online} />
                  <div className="contact-row-copy">
                    <strong>{contact.name}</strong>
                    <span>{displayNumber(`${contact.phone}@s.whatsapp.net`)}</span>
                  </div>
                  <button type="button" className="button button-secondary contact-edit" onClick={() => setEditing(contact)}
                    aria-label={`Editar ${contact.name}`}><Pencil size={15} aria-hidden="true" /><span>Editar</span></button>
                </li>
              ))}
            </ul>
            {cursor && <button type="button" className="button button-ghost contacts-more" onClick={() => { void loadMore() }} disabled={loadingMore}>
              {loadingMore ? 'Carregando…' : 'Carregar mais'}
            </button>}
            {pageError && <p className="inline-error" role="alert">{pageError}</p>}
          </>
        )}
      </div>
      {editing && <SaveContactDialog api={api} slug={slug} contactId={editing.id}
        contact={{ name: editing.name, phones: [editing.phone] }}
        onClose={() => setEditing(undefined)}
        onSaved={() => {
          setEditing(undefined)
          setReload(previous => previous + 1)
          onUpdated()
        }}
      />}
    </section>
  )
}
