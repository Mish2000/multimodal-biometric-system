// The controls of flow 4 (Light Table 3, H22, 2026-12-01). A pill that opens a glass menu from itself: the face's and the
// voice's Verify, Identify and "again" offer the device or a file there (H53, now a menu, as approved on 2026-12-01),
// and the camera's pill lists the cameras. And the deletion of an enrolment, confirmed in a glass popover that grows out
// of its icon button (H34, as for a finger).
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { IconButton, useDismiss, useFloating } from '../motion/parts'
import { D, tween } from '../motion/time'
import { useSession } from '../session'
import { Icon } from '../ui/Icon'

export interface MenuItem {
  key: string
  label: string
  detail?: string | undefined
  current?: boolean | undefined
}

export function PillMenu({ label, className, items, onChoose, disabled = false, ariaLabel }: {
  label: ReactNode
  className: string
  items: MenuItem[]
  onChoose(key: string): void
  disabled?: boolean | undefined
  ariaLabel?: string | undefined
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const pop = useFloating(open, button, 'start')
  const id = useId()
  useDismiss(open, () => setOpen(false), box)
  // The menu opens on its current choice, or on its first one.
  useEffect(() => {
    if (!open) return
    const choices = [...(pop.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])]
    ;(choices.find((choice) => choice.dataset.current === 'yes') ?? choices[0])?.focus({ preventScroll: true })
  }, [open, pop])

  const choose = (key: string) => {
    setOpen(false)
    button.current?.focus({ preventScroll: true })
    onChoose(key)
  }
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const choices = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
    const at = choices.indexOf(document.activeElement as HTMLButtonElement)
    const to = event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1
      : event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 : null
    if (to !== null) {
      event.preventDefault()
      choices[(to + choices.length) % choices.length]?.focus()
    } else if (event.key === 'Escape') {
      event.stopPropagation()
      setOpen(false)
      button.current?.focus({ preventScroll: true })
    } else if (event.key === 'Tab') setOpen(false)
  }

  return (
    <span className="pill-menu" ref={box}>
      <button ref={button} type="button" className={`${className} pill-menu__button`} disabled={disabled} aria-haspopup="menu"
        aria-expanded={open} aria-controls={open ? id : undefined} aria-label={ariaLabel}
        onClick={() => setOpen((before) => !before)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            setOpen(true)
          }
        }}>
        <span>{label}</span>
        <Icon name="chevron" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div ref={pop} id={id} role="menu" className="pop pop--floating glass pill-menu__list" onKeyDown={keys}
            initial={{ opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: tween(D.menuIn) }}
            exit={{ opacity: 0, scale: 0.98, transition: tween(D.menuOut) }}>
            {items.map((item) => (
              <button key={item.key} type="button" role="menuitem" className="pill-menu__item"
                data-current={item.current ? 'yes' : undefined} onClick={() => choose(item.key)}>
                <span className="pill-menu__label">{item.label}</span>
                {item.detail && <span className="pill-menu__detail">{item.detail}</span>}
                {item.current && <Icon name="check" />}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  )
}

/** An enrolment's deletion, confirmed in a glass popover from its icon button; its harmless choice has the focus. */
export function DeletePopover({ label, title, text, confirm, busyText, onConfirm }: {
  label: string
  title: string
  text: string
  confirm: string
  busyText: string
  onConfirm(): Promise<boolean>
}) {
  const { t } = useSession()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const anchor = useRef<HTMLSpanElement>(null)
  const pop = useFloating(open, anchor, 'start')
  useDismiss(open && !busy, () => setOpen(false), box)
  useEffect(() => {
    if (open) pop.current?.querySelector<HTMLButtonElement>('button.quiet')?.focus({ preventScroll: true })
  }, [open, pop])

  async function remove() {
    setBusy(true)
    const done = await onConfirm()
    setBusy(false)
    if (done) setOpen(false)
  }

  return (
    <span className="delete" ref={box}>
      <span ref={anchor} className="delete__anchor">
        <IconButton icon="trash" label={label} active={open} aria-haspopup="dialog" aria-expanded={open}
          onClick={() => setOpen((before) => !before)} />
      </span>
      <AnimatePresence>
        {open && (
          <motion.div ref={pop} role="alertdialog" aria-label={title} className="pop pop--floating glass"
            initial={{ opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: tween(D.menuIn) }}
            exit={{ opacity: 0, scale: 0.98, transition: tween(D.menuOut) }}>
            <p className="pop__title"><span>{title}</span></p>
            <p className="pop__text">{text}</p>
            <div className="pop__actions">
              <button type="button" className="quiet small" disabled={busy} onClick={() => setOpen(false)}>{t.cancel}</button>
              <button type="button" className="danger small" disabled={busy} onClick={() => void remove()}>
                {busy ? busyText : confirm}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  )
}
