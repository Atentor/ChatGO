import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react'
import {
  Eye, EyeOff, Headset, LoaderCircle, LockKeyhole,
  Mail, MessageCircleMore, ShieldCheck,
} from 'lucide-react'
import { ApiError, RestGoApi } from './api'
import { Brand, BrandIcon } from './Brand'
import { errorText } from './format'
import { Workspace } from './Workspace'
import type { AuthUser } from './contracts'
import { SignUp } from './SignUp'

const api = new RestGoApi()

export function App() {
  const [restoring, setRestoring] = useState(!api.session)
  const [restoreError, setRestoreError] = useState('')
  const [restoreAttempt, setRestoreAttempt] = useState(0)
  const session = useSyncExternalStore(
    listener => api.subscribeSession(listener),
    () => api.session,
  )

  useEffect(() => {
    let active = true
    void api.restoreSession().catch(failure => {
      if (active) setRestoreError(errorText(failure))
    }).finally(() => {
      if (active) setRestoring(false)
    })
    return () => { active = false }
  }, [restoreAttempt])

  if (restoring || restoreError) return (
    <main className="workspace-empty session-check" aria-busy={restoring}>
      <h1>{restoring ? 'Verificando acesso' : 'Sessão indisponível'}</h1>
      <p role="status">{restoreError || 'Restaurando sua sessão no ChatGO.'}</p>
      {restoreError && <button className="button button-secondary" onClick={() => {
        setRestoreError('')
        setRestoring(true)
        setRestoreAttempt(attempt => attempt + 1)
      }}>Tentar novamente</button>}
    </main>
  )

  return session
    ? <AttendantWorkspace key={session.user.id} user={session.user} />
    : <SignIn initialError={api.endedSessionMessage} />
}

function AttendantWorkspace({ user }: { user: AuthUser }) {
  const [validated, setValidated] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const request = new AbortController()
    let checking = false
    async function check() {
      if (checking || request.signal.aborted || document.hidden) return
      checking = true
      try {
        await api.validateAttendantSession(request.signal)
        if (!request.signal.aborted) {
          setValidated(true)
          setError('')
        }
      } catch (failure) {
        if (!request.signal.aborted && api.session) setError(errorText(failure))
      } finally {
        checking = false
      }
    }
    const timer = window.setInterval(() => { void check() }, 5_000)
    const checkVisibility = () => { void check() }
    document.addEventListener('visibilitychange', checkVisibility)
    void check()
    return () => {
      request.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', checkVisibility)
    }
  }, [])

  if (validated) return <Workspace api={api} user={user} />
  return (
    <main className="workspace-empty session-check" aria-busy={!error}>
      <h1>{error ? 'Sessão indisponível' : 'Verificando acesso'}</h1>
      <p role="status">{error || 'Confirmando seu vínculo de atendente no RestGo.'}</p>
      {error && <button className="button button-secondary" onClick={() => { void api.logout().catch(failure => setError(errorText(failure))) }}>Voltar ao login</button>}
    </main>
  )
}

function SignIn({ initialError }: { initialError: string }) {
  const [register, setRegister] = useState<'register' | 'invite' | 'confirm' | null>(null)
  const [notice, setNotice] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(initialError)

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
      })
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'email_confirmation_required') setRegister('confirm')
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
          <BrandIcon className="signin-icon" />
          {register ? <SignUp api={api} initialMode={register} onBack={message => {
            setRegister(null)
            setError('')
            setNotice(message)
          }} /> : <>
          <h1>Entre na central</h1>
          <p>{notice || 'Acesse sua conta para continuar.'}</p>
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
            {error && <p className="inline-error" role="alert">{error}</p>}
            <button className="button button-primary signin-submit" type="submit" disabled={busy}>
              {busy ? <><LoaderCircle size={17} className="spin" /> Entrando…</> : 'Entrar'}
            </button>
          </form>
          <nav className="account-links" aria-label="Cadastro e convites">
            <button type="button" disabled={busy} onClick={() => setRegister('register')}>Criar uma conta</button>
            <button type="button" disabled={busy} onClick={() => setRegister('invite')}>Aceitar convite</button>
          </nav>
          </>}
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
