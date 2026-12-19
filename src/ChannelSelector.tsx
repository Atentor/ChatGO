import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, MessageCircleMore } from 'lucide-react'
import type { WhatsAppSession } from './contracts'

export function ChannelSelector({ channels, value, onChange }: {
  channels: WhatsAppSession[]
  value: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const channel = channels.find(item => item.slug === value) ?? channels[0]

  useEffect(() => {
    if (!open) return
    menu.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus()
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  function closeAndFocus() {
    setOpen(false)
    trigger.current?.focus()
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      closeAndFocus()
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    if (!open) {
      setOpen(true)
      return
    }
    const options = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])
    const index = options.indexOf(document.activeElement as HTMLButtonElement)
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? options.length - 1
      : Math.max(0, Math.min(options.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))
    options[next]?.focus()
  }

  if (!channel) return null
  const label = <><MessageCircleMore className="channel-icon" size={16} aria-hidden="true" /><span className="channel-name">{channel.name}</span></>

  if (channels.length === 1) {
    return <span className="channel-select channel-current" title={channel.name}>{label}</span>
  }

  return (
    <div className="channel-select" ref={root} onKeyDown={handleKey} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }}>
      <button className="channel-trigger" type="button" ref={trigger} title={channel.name}
        aria-label={`Canal do WhatsApp: ${channel.name}`} aria-haspopup="listbox"
        aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen(!open)}>
        {label}
        <ChevronDown className="channel-chevron" size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className="channel-menu" id={menuId} ref={menu} role="listbox" aria-label="Canais do WhatsApp">
          {channels.map(item => (
            <button className="channel-option" key={item.slug} type="button" role="option"
              aria-selected={item.slug === channel.slug} tabIndex={-1} onClick={() => {
                onChange(item.slug)
                closeAndFocus()
              }}>
              <span>{item.name}</span>
              {item.slug === channel.slug && <Check size={15} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
