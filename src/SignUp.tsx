import { useState, type FormEvent } from 'react'
import type { RestGoApi } from './api'
import { errorText } from './format'

export function SignUp({ api, initialMode, onBack }: {
  api: RestGoApi
  initialMode: 'register' | 'invite' | 'confirm'
  onBack: (message: string) => void
}) {
  const [mode, setMode] = useState(initialMode)
  const [role, setRole] = useState<'owner' | 'attendant'>('owner')
  const [pending, setPending] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const invite = mode === 'invite'
  const owner = !invite && role === 'owner'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const value = (name: string) => String(fields.get(name) ?? '').trim()
    const password = String(fields.get('password') ?? '')
    setBusy(true)
    setError('')
    try {
      if (mode === 'confirm') {
        await api.resendCompanyConfirmation(value('email'))
        onBack('Se a conta aguarda confirmação, você receberá um novo link por e-mail.')
        return
      }
      if (invite) {
        await api.acceptInvitation(value('email'), password, value('inviteCode'))
        onBack('Convite aceito. Entre para acessar sua empresa.')
      } else {
        const account = await api.registerAccount({
          role, email: value('email'), password, fullName: value('fullName'),
          ...(owner ? { companyName: value('companyName') } : { inviteCode: value('inviteCode') || undefined }),
        }, owner ? value('planToken') : undefined)
        form.reset()
        if (account.status === 'pending_email') {
          setMode('confirm')
        } else if (account.status === 'pending') {
          setPending(true)
          setMode('invite')
        } else {
          onBack(owner ? 'Empresa cadastrada. Entre para configurar sua equipe.' : 'Conta vinculada à empresa. Entre para começar.')
        }
      }
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }

  if (mode === 'confirm') return <>
    <h1>Confirme seu e-mail</h1>
    <p>Abra o link enviado ao seu e-mail e entre na central. Se precisar de outro link, informe seu e-mail abaixo.</p>
    <form onSubmit={submit} key={mode}>
      <label className="form-field">E-mail<input name="email" type="email" required autoComplete="email" /></label>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <button className="button button-secondary" disabled={busy}>{busy ? 'Enviando…' : 'Reenviar confirmação'}</button>
    </form>
    <div className="account-links"><button type="button" disabled={busy} onClick={() => onBack('')}>Voltar ao login</button></div>
  </>

  return <>
    <h1>{invite ? 'Aceitar convite' : 'Criar conta'}</h1>
    <p role="status">{invite
      ? pending ? 'Conta criada. Peça um convite à sua empresa para liberar o atendimento.' : 'Entre com os dados da sua conta e o código enviado pela empresa.'
      : 'Escolha como deseja usar a central.'}</p>
    <form onSubmit={submit} key={mode}>
      {!invite && <>
        <label className="form-field">Tipo de conta
          <select value={role} onChange={event => { setRole(event.target.value as typeof role); setError('') }} disabled={busy}>
            <option value="owner">Empresa</option>
            <option value="attendant">Atendente</option>
          </select>
        </label>
        {owner && <label className="form-field">Nome da empresa<input name="companyName" required maxLength={120} autoComplete="organization" /></label>}
        <label className="form-field">Seu nome<input name="fullName" required autoComplete="name" /></label>
      </>}
      <label className="form-field">E-mail<input name="email" type="email" required autoComplete="email" /></label>
      <label className="form-field">Senha<input name="password" type="password" required minLength={invite ? undefined : 6} autoComplete={invite ? 'current-password' : 'new-password'} /></label>
      {owner ? <label className="form-field">Token do plano
        <input key="plan" type="password" name="planToken" autoComplete="off" required />
      </label> : <label className="form-field">{invite ? 'Código do convite' : 'Código do convite (opcional)'}
        <input key="invite" type="text" name="inviteCode" autoComplete="off" required={invite} spellCheck={false} />
        {!invite && <small>Você também pode aceitar um convite depois de criar sua conta.</small>}
      </label>}
      {error && <p className="inline-error" role="alert">{error}</p>}
      <button type="submit" className="button button-primary signin-submit" disabled={busy}>{busy ? 'Aguarde…' : invite ? 'Aceitar convite' : 'Criar conta'}</button>
    </form>
    <div className="account-links"><button type="button" disabled={busy} onClick={() => onBack('')}>Voltar ao login</button></div>
  </>
}
