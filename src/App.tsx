import { useState, useSyncExternalStore, type FormEvent } from 'react'
import {
  ChevronDown, CircleHelp, Eye, EyeOff, Headset, LoaderCircle, LockKeyhole,
  Mail, MessageCircleMore, ShieldCheck,
} from 'lucide-react'
import { RestGoApi } from './api'
import { Brand } from './Brand'
import { errorText } from './format'
import { Workspace } from './Workspace'

const api = new RestGoApi()

export function App() {
  const session = useSyncExternalStore(
    listener => api.subscribeSession(listener),
    () => api.session,
  )

  return session
    ? <Workspace key={session.user.id} api={api} user={session.user} />
    : <SignIn />
}

function SignIn() {
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    setError('')
    setBusy(true)
    try {
      await api.login({
        email: String(fields.get('email') ?? '').trim(),
        password: String(fields.get('password') ?? ''),
        planToken: String(fields.get('planToken') ?? '').trim(),
      })
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="signin">
      <section className="signin-form-area">
        <Brand />
        <div className="signin-content">
          <div className="signin-icon"><Headset size={25} strokeWidth={1.7} /></div>
          <h1>Entre na central</h1>
          <p>Acesse sua conta de atendente para continuar.</p>
          <form onSubmit={signIn}>
            <label className="form-field">
              <span>E-mail</span>
              <span className="input-icon">
                <Mail size={17} aria-hidden="true" />
                <input name="email" type="email" autoComplete="username" placeholder="nome@empresa.com" required />
              </span>
            </label>
            <label className="form-field">
              <span>Senha</span>
              <span className="input-icon">
                <LockKeyhole size={17} aria-hidden="true" />
                <input name="password" type={passwordVisible ? 'text' : 'password'} autoComplete="current-password" placeholder="Sua senha" required />
                <button className="icon-button password-toggle" type="button" aria-label={passwordVisible ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => setPasswordVisible(!passwordVisible)}>
                  {passwordVisible ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </span>
            </label>
            <details className="signin-plan">
              <summary><CircleHelp size={15} /> Minha empresa usa token de plano <ChevronDown size={15} /></summary>
              <label className="form-field">
                <span>Token de plano</span>
                <input name="planToken" type="password" autoComplete="off" placeholder="Token fornecido pela empresa" />
              </label>
            </details>
            {error && <p className="inline-error" role="alert">{error}</p>}
            <button className="button button-primary signin-submit" type="submit" disabled={busy}>
              {busy ? <><LoaderCircle size={17} className="spin" /> Entrando…</> : 'Entrar'}
            </button>
          </form>
        </div>
        <div className="signin-footer"><ShieldCheck size={16} /> Acesso pela sua conta RestGo</div>
      </section>
      <aside className="signin-art" aria-hidden="true">
        <div className="art-grid" />
        <div className="art-orbit art-orbit-outer" />
        <div className="art-orbit art-orbit-inner" />
        <div className="art-bubble art-bubble-secondary"><MessageCircleMore size={79} strokeWidth={1.15} /></div>
        <div className="art-bubble art-bubble-primary"><Headset size={119} strokeWidth={1.25} /></div>
        <span className="art-star art-star-one">✦</span>
        <span className="art-star art-star-two">✧</span>
      </aside>
    </main>
  )
}
