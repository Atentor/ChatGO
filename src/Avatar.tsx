import { useEffect, useRef, useState } from 'react'
import { Headset } from 'lucide-react'
import type { RestGoApi } from './api'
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

export function useContactAvatar(api: RestGoApi, slug: string, jid: string, enabled = true) {
  const [image, setImage] = useState<{ slug: string; jid: string; url: string | null }>()
  useEffect(() => {
    if (!enabled || !slug || !/@(?:s\.whatsapp\.net|lid)$/.test(jid)) return
    let active = true
    void api.contactAvatar(slug, jid).then(url => {
      if (active) setImage({ slug, jid, url })
    })
    return () => { active = false }
  }, [api, enabled, jid, slug])
  return image?.slug === slug && image.jid === jid ? image.url : null
}

export function Avatar({ name, seed, size = 'normal', src }: {
  name: string
  seed: string
  size?: 'normal' | 'small'
  src?: string | null
}) {
  return <span className={`avatar avatar-${avatarTone(seed)} avatar-${size}`} aria-hidden="true">
    {initials(name) || <Headset size={16} />}
    <AvatarImage src={src} />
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
      if (!entry.isIntersecting) return
      observer.disconnect()
      setVisible(true)
    })
    observer.observe(target.current)
    return () => observer.disconnect()
  }, [])
  const url = useContactAvatar(api, slug, jid, visible && online)
  return <span className="contact-avatar-slot" ref={target}><Avatar name={name} seed={jid} size={size} src={url} /></span>
}
