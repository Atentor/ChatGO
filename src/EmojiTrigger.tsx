import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Smile, SmilePlus } from 'lucide-react'

const EmojiPicker = lazy(() => import('./EmojiPicker'))

export function EmojiTrigger({ reactions = false, disabled, onSelect }: {
  reactions?: boolean
  disabled?: boolean
  onSelect: (emoji: string) => void
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const popover = useRef<HTMLDivElement>(null)
  const label = reactions ? 'Reagir com emoji' : 'Inserir emoji'
  const Icon = reactions ? SmilePlus : Smile

  function close(restoreFocus: boolean) {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus()
  }

  useLayoutEffect(() => {
    if (!open || disabled) return
    const button = trigger.current
    const panel = popover.current
    if (!button || !panel) return
    const position = () => {
      const anchor = button.getBoundingClientRect()
      const { width, height } = panel.getBoundingClientRect()
      const below = anchor.bottom + height + 8 <= window.innerHeight - 8
      const top = reactions && below ? anchor.bottom + 8 : anchor.top - height - 8
      panel.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8))}px`
      panel.style.top = `${Math.max(8, Math.min(top, window.innerHeight - height - 8))}px`
    }
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !panel.contains(event.target) && !button.contains(event.target)) close(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close(true)
    }
    panel.focus()
    position()
    const resize = new ResizeObserver(position)
    resize.observe(panel)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      resize.disconnect()
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [disabled, open, reactions])

  return <>
    <button className={`chat-icon-button ${reactions ? 'chat-reaction-trigger' : ''}`} type="button" ref={trigger}
      aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open && !disabled}
      disabled={disabled} onClick={() => setOpen(!open)}>
      <Icon size={reactions ? 17 : 21} />
    </button>
    {open && !disabled && createPortal(
      <div className="chat-emoji-popover" role="dialog" aria-label={label} ref={popover} tabIndex={-1}>
        <Suspense fallback={<span className="chat-emoji-loading" role="status">Carregando emojis…</span>}>
          <EmojiPicker reactions={reactions} onSelect={emoji => { close(true); onSelect(emoji) }} />
        </Suspense>
      </div>, document.body,
    )}
  </>
}
