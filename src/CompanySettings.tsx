import { useEffect, useState, type FormEvent } from 'react'
import type { RestGoApi } from './api'
import { errorText } from './format'
import { masterDepartments, type MasterDepartment } from './masterApi'

export function CompanySettings({ api, name, onChannelsChanged }: {
  api: RestGoApi
  name?: string
  onChannelsChanged: () => void
}) {
  const [busy, setBusy] = useState('')
  const [result, setResult] = useState({ section: '', message: '', error: false })
  const [invitation, setInvitation] = useState<{ inviteCode: string; expiresAt: string }>()
  const [copied, setCopied] = useState(false)
  const [departments, setDepartments] = useState<MasterDepartment[]>()
  const [departmentError, setDepartmentError] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    const request = new AbortController()
    setDepartmentError('')
    void masterDepartments(api, request.signal).then(items => {
      if (!request.signal.aborted) setDepartments(items.filter(item => item.active))
    }).catch(failure => { if (!request.signal.aborted) setDepartmentError(errorText(failure)) })
    return () => request.abort()
  }, [api, reload])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const section = form.dataset.section || ''
    const fields = new FormData(form)
    const value = (field: string) => String(fields.get(field) ?? '').trim()
    setBusy(section)
    setResult({ section, message: '', error: false })
    try {
      if (section === 'invitation') {
        setInvitation(undefined)
        setCopied(false)
        const selected = fields.getAll('departmentId').map(Number)
        if (!selected.length) throw new Error('Selecione pelo menos um setor para o atendente.')
        setInvitation(await api.createInvitation(value('email'), selected))
      } else if (section === 'channel') {
        await api.createCompanyChannel(value('name'), value('slug'))
        setResult({ section, message: 'Canal criado. Selecione o canal para parear o WhatsApp.', error: false })
        onChannelsChanged()
      } else {
        await api.replaceCompanyPlan(value('planToken'))
        setResult({ section, message: 'Token do plano atualizado.', error: false })
        setReload(value => value + 1)
        onChannelsChanged()
      }
      form.reset()
    } catch (failure) {
      setResult({ section, message: errorText(failure), error: true })
    } finally {
      setBusy('')
    }
  }

  function feedback(section: string) {
    if (result.section !== section || !result.message) return null
    return <p className={result.error ? 'inline-error' : 'company-result'} role={result.error ? 'alert' : 'status'}>{result.message}</p>
  }

  return <section className="company-settings" aria-label="Configurações da empresa">
    <h2>{name || 'Empresa'}</h2>
    <div className="company-forms">
      <form data-section="invitation" onSubmit={submit}>
        <h3>Convidar atendente</h3>
        <label className="form-field">E-mail do atendente<input name="email" type="email" required /></label>
        {departments?.length ? <fieldset className="invite-sectors">
          <legend>Setores do atendente</legend>
          {departments.map(item => <label key={item.id}><input type="checkbox" name="departmentId" value={item.id} defaultChecked={departments.length === 1} />{item.name}</label>)}
        </fieldset> : departmentError ? <>
          <p className="inline-error" role="alert">{departmentError}</p>
          <button type="button" className="button button-secondary" onClick={() => setReload(value => value + 1)}>Recarregar setores</button>
        </> : <p className="company-result" role="status">{departments ? 'Crie um setor ativo na aba Setores para convidar um atendente.' : 'Carregando setores…'}</p>}
        <button className="button button-primary" disabled={!!busy || !departments?.length}>Gerar convite</button>
        {feedback('invitation')}
        {invitation && <div className="company-invitation" role="status">
          <label className="form-field">Código do convite<input readOnly value={invitation.inviteCode} onFocus={event => event.target.select()} /></label>
          <small>Envie o código ao atendente. Válido até {new Date(invitation.expiresAt).toLocaleString('pt-BR')}.</small>
          {navigator.clipboard && <button type="button" className="button button-secondary" onClick={async () => {
            try {
              await navigator.clipboard.writeText(invitation.inviteCode)
              setCopied(true)
            } catch {
              setResult({ section: 'invitation', message: 'Selecione o código e copie manualmente.', error: false })
            }
          }}>{copied ? 'Código copiado' : 'Copiar código'}</button>}
        </div>}
      </form>
      <form data-section="channel" onSubmit={submit}>
        <h3>Novo canal do WhatsApp</h3>
        <label className="form-field">Nome do canal<input name="name" required /></label>
        <label className="form-field">Identificador<input name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="atendimento-empresa" autoCapitalize="none" spellCheck={false} /><small>Use letras minúsculas, números e hífens.</small></label>
        <button className="button button-primary" disabled={!!busy}>Criar canal</button>
        {feedback('channel')}
      </form>
      <form data-section="plan" onSubmit={submit}>
        <h3>Plano da empresa</h3>
        <label className="form-field">Novo token do plano<input name="planToken" type="password" required autoComplete="off" /></label>
        <button className="button button-secondary" disabled={!!busy}>Atualizar token</button>
        {feedback('plan')}
      </form>
    </div>
  </section>
}
