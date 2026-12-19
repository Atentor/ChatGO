import { useEffect, useId, useState } from 'react'
import { BookUser, ChevronDown, ChevronRight, Search } from 'lucide-react'
import { ApiError, type RestGoApi } from './api'
import type { SavedContact } from './contracts'
import { displayNumber, errorText } from './format'

type SearchResult = { query: string; contacts: SavedContact[]; hasMore: boolean; error?: string }

export function ContactLookup({ api, slug, disabled, onSelect }: {
  api: RestGoApi
  slug: string
  disabled: boolean
  onSelect: (contact: SavedContact) => void
}) {
  const panelId = useId()
  const [expanded, setExpanded] = useState(false)
  const [search, setSearch] = useState('')
  const [result, setResult] = useState<SearchResult>()
  const query = search.trim()
  const current = result?.query === query ? result : undefined

  useEffect(() => {
    if (!expanded || !query) return
    const request = new AbortController()
    const timer = window.setTimeout(() => {
      void api.listContacts(slug, { q: query, limit: 12 }, request.signal).then(page => {
        if (!request.signal.aborted) setResult({ query, contacts: page.data, hasMore: Boolean(page.nextCursor) })
      }).catch(failure => {
        if (request.signal.aborted) return
        const error = failure instanceof ApiError && failure.status === 404 && !failure.code
          ? 'Esta versão do RestGo ainda não oferece a agenda para atendentes.'
          : errorText(failure)
        setResult({ query, contacts: [], hasMore: false, error })
      })
    }, 240)
    return () => {
      window.clearTimeout(timer)
      request.abort()
    }
  }, [api, expanded, query, slug])

  function close() {
    setExpanded(false)
    setSearch('')
    setResult(undefined)
  }

  return (
    <div className="contact-lookup">
      <button className="button button-ghost contact-lookup-toggle" type="button" disabled={disabled}
        aria-expanded={expanded} aria-controls={expanded ? panelId : undefined}
        onClick={() => {
          if (expanded) close()
          else setExpanded(true)
        }}>
        <BookUser size={16} aria-hidden="true" /> Buscar contato salvo
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {expanded && <div id={panelId} className="contact-lookup-panel">
        <label className="queue-search">
          <Search size={17} aria-hidden="true" />
          <input type="search" value={search} autoFocus disabled={disabled}
            onChange={event => {
              const value = event.target.value
              setSearch(value)
              if (value.trim() !== query) setResult(undefined)
            }}
            onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }}
            placeholder="Buscar por nome ou telefone" aria-label="Buscar contatos salvos"
            autoComplete="off" maxLength={120} />
        </label>
        {query && (!current ? <p className="contact-lookup-status" role="status">Buscando contatos…</p>
          : current.error ? <p className="inline-error" role="alert">{current.error}</p>
          : current.contacts.length === 0 ? <p className="contact-lookup-status" role="status">Nenhum contato encontrado.</p>
          : <>
            <ul className="contact-lookup-results" aria-label="Contatos encontrados">
              {current.contacts.map(contact => <li key={contact.id}>
                <button type="button" disabled={disabled} onClick={() => {
                  close()
                  onSelect(contact)
                }}>
                  <span className="contact-row-copy">
                    <strong>{contact.name}</strong>
                    <span>{displayNumber(`${contact.phone}@s.whatsapp.net`)}</span>
                  </span>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </li>)}
            </ul>
            {current.hasMore && <p className="contact-lookup-status">Refine a busca para encontrar outros contatos.</p>}
          </>)}
      </div>}
    </div>
  )
}
