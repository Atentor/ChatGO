import { useEffect, useRef, useState } from 'react'
import { Headset } from 'lucide-react'
import type { ContactPhoto, RestGoApi } from './api'
import { avatarTone, initials } from './format'

export function AvatarImage({ src }: { src?: string | null }) {
  const [failed, setFailed] = useState<string>()
  if (!src || src === failed) return null
  return <img className="avatar-image" src={src} alt="" referrerPolicy="no-referrer"
    onError={() => setFailed(src)} />
}

export function useAccountAvatar(api: RestGoApi, path?: string | null) {
  const [image, setImage] = useState<{ path: string; url: string }>()
  useEffect(() => {
    if (!path) return
    const request = new AbortController()
    let url: string | undefined
    void api.accountAvatar(path, request.signal).then(blob => {
      if (!blob || request.signal.aborted) return
      url = URL.createObjectURL(blob)
      setImage({ path, url })
    }).catch(() => {})
    return () => {
      request.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [api, path])
  return image?.path === path ? image?.url : undefined
}

export function ContactImage({ api, slug, jid, enabled }: {
  api: RestGoApi; slug: string; jid: string; enabled: boolean
}) {
  const [image, setImage] = useState<{ slug: string; jid: string; photo: ContactPhoto }>()
  const [failure, setFailure] = useState<typeof image>()
  const current = image?.slug === slug && image.jid === jid ? image : undefined
  useEffect(() => {
    if (!enabled || !slug || !/@(?:s\.whatsapp\.net|lid)$/.test(jid)) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function load(failed?: ContactPhoto) {
      const photo = await api.contactAvatar(slug, jid, failed)
      if (!active) return
      setImage({ slug, jid, photo })
      if (photo.retryAt) timer = setTimeout(() => void load(), Math.max(0, photo.retryAt - Date.now()))
    }
    if (failure?.slug === slug && failure.jid === jid) {
      timer = setTimeout(() => void load(failure.photo), Math.max(60_000, (failure.photo.retryAt ?? 0) - Date.now()))
    } else {
      void load()
    }
    return () => { active = false; clearTimeout(timer) }
  }, [api, enabled, jid, slug, failure])
  if (!current?.photo.url || current === failure) return null
  return <img className="avatar-image" src={current.photo.url} alt="" referrerPolicy="no-referrer"
    onError={() => setFailure(current)} />
}

export function Avatar({ name, seed, size = 'normal', src, children }: {
  name: string
  seed: string
  size?: 'normal' | 'small'
  src?: string | null
  children?: React.ReactNode
}) {
  return <span className={`avatar avatar-${avatarTone(seed)} avatar-${size}`} aria-hidden="true">
    {initials(name) || <Headset size={16} />}
    <AvatarImage src={src} />
    {children}
  </span>
}

export function ContactAvatar({ api, slug, jid, name, online, size }: {
  api: RestGoApi
  slug: string
  jid: string
  name: string
  online: boolean
  size?: 'normal' | 'small'
}) {
  const target = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!target.current) return
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting)
    })
    observer.observe(target.current)
    return () => observer.disconnect()
  }, [])
  return <span className="contact-avatar-slot" ref={target}><Avatar name={name} seed={jid} size={size}>
    <ContactImage api={api} slug={slug} jid={jid} enabled={visible && online} />
  </Avatar></span>
}
