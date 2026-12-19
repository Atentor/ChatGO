import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { CheckCircle2, LoaderCircle, RefreshCw, X } from 'lucide-react'
import { ApiError, type RestGoApi } from './api'
import { errorText } from './format'

type ConnectionStatus = { state: string; paired: boolean; qrExpiresAt?: string; error?: string }

export function MasterPairingDialog({ api, slug, name, onClose, onConnected }: {
  api: RestGoApi
  slug: string
  name: string
  onClose: () => void
  onConnected: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [connected, setConnected] = useState(false)
  const [message, setMessage] = useState('Solicitando conexão…')
  const [error, setError] = useState('')
  const [qr, setQR] = useState('')
  const notifyConnected = useEffectEvent(onConnected)

  useEffect(() => {
    const modal = dialog.current
    modal?.showModal()
    return () => modal?.close()
  }, [])

  useEffect(() => {
    const request = new AbortController()
    const path = `sessions/${encodeURIComponent(slug)}/`
    let poll: number | undefined
    let expiryTimer: number | undefined
    let imageURL = ''
    let expiresAt = ''

    function releaseImage() {
      window.clearTimeout(expiryTimer)
      if (imageURL) URL.revokeObjectURL(imageURL)
      imageURL = ''
      expiresAt = ''
    }

    function hideQR() {
      releaseImage()
      setQR('')
    }

    async function update(start: boolean) {
      try {
        const { data } = await api.masterRequest<{ data: ConnectionStatus }>(path + (start ? 'connect' : 'status'), {
          method: start ? 'POST' : 'GET', signal: request.signal,
        })
        if (request.signal.aborted) return
        if (data.state === 'connected') {
          hideQR()
          setConnected(true)
          notifyConnected()
          return
        }
        if (['retired', 'logged_out', 'error', 'paused', 'disabled', 'disconnected'].includes(data.state)) {
          throw new Error(data.error || 'A instância continua desconectada. Tente conectar novamente.')
        }

        setMessage(data.paired ? 'Vínculo reconhecido. Aguardando a conexão…' : 'Aguardando o QR Code…')
        const expiry = Date.parse(data.qrExpiresAt ?? '')
        if (data.paired || !data.qrExpiresAt || !(expiry > Date.now())) {
          hideQR()
        } else if (expiresAt !== data.qrExpiresAt) {
          hideQR()
          let image: Blob | undefined
          try {
            image = await api.masterPairingQR(slug, request.signal)
          } catch (failure) {
            if (!(failure instanceof ApiError && failure.code === 'qr_unavailable')) throw failure
          }
          if (request.signal.aborted) return
          const remaining = expiry - Date.now()
          if (image && remaining > 0) {
            expiresAt = data.qrExpiresAt
            imageURL = URL.createObjectURL(image)
            setQR(imageURL)
            expiryTimer = window.setTimeout(hideQR, remaining)
          }
        }
        poll = window.setTimeout(() => { void update(false) }, 2000)
      } catch (failure) {
        if (request.signal.aborted) return
        hideQR()
        setError(failure instanceof ApiError && !failure.code && [404, 405].includes(failure.status)
          ? 'Atualize o RestGo para usar a reconexão pelo painel master.' : errorText(failure))
      }
    }

    setError('')
    setQR('')
    setMessage('Solicitando conexão…')
    void update(true)
    return () => {
      request.abort()
      window.clearTimeout(poll)
      releaseImage()
    }
  }, [api, slug, attempt])

  return <dialog ref={dialog} className="operation-dialog master-pair-dialog" aria-labelledby="pair-title"
    onCancel={event => { event.preventDefault(); onClose() }}>
    <header className="operation-heading">
      <div><h2 id="pair-title">Reconectar WhatsApp</h2><p>{name || slug}</p></div>
      <button type="button" className="icon-button" aria-label="Fechar" onClick={onClose}><X size={18} /></button>
    </header>
    {error ? <p className="inline-error" role="alert">{error}</p>
      : connected ? <p className="pair-status" role="status"><CheckCircle2 size={19} />WhatsApp conectado.</p>
      : qr ? <>
        <img className="pair-code" alt="QR Code para vincular o WhatsApp" src={qr} />
        <p className="pair-instructions">No WhatsApp do celular, abra <strong>Aparelhos conectados</strong>, toque em <strong>Conectar um aparelho</strong> e escaneie o código.</p>
      </> : <p className="pair-status" role="status"><LoaderCircle size={18} className="spin" />{message}</p>}
    <footer>
      <button type="button" className="button button-secondary" onClick={onClose}>{connected ? 'Concluir' : 'Fechar'}</button>
      {error && <button type="button" className="button button-primary" onClick={() => setAttempt(value => value + 1)}><RefreshCw size={15} />Tentar novamente</button>}
    </footer>
  </dialog>
}
