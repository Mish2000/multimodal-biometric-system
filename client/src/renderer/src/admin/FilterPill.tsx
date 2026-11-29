// H61: one filter of the attempt history or of the reports (H62) as a pill, in Light Table 3 (H22, 2026-11-28). Closed
// it names the filter, or what is counted without it; set, it shows its value and can be removed on its own; opened,
// its menu scales out of the pill as glass, the highlight follows the pointer and the keys alike (arrows, Home, End,
// Enter or Space to choose, Escape to close), the chosen value changes softly in the pill and the pill resizes to it.
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useRef, useState, ViewTransition, type KeyboardEvent, type ReactNode } from 'react'
import { TextSwap, useDismiss } from '../motion/parts'
import { D, instant, spring, tween } from '../motion/time'
import { Icon } from '../ui/Icon'

export interface Choice<V extends string> {
  value: V
  label: ReactNode
}

// Light Table 3's shared element (2026-11-29): what a report hands to the history it opens (its method, its modality
// and each filter it set) flies from its place in the report to the pill that holds it in the history. Without a name,
// or with no partner on the other side, nothing moves on its own.
export function Carry({ name, children }: { name: string | undefined; children: ReactNode }) {
  return (
    <ViewTransition name={name} share="vt-carry" default="none">
      {children}
    </ViewTransition>
  )
}

export function FilterPill<V extends string>({ name, choices, value, shown, onChange, removeLabel, placeholder, carry }: {
  name: string
  choices: ReadonlyArray<Choice<V>>
  value: V | null
  shown: ReactNode // what a set pill shows
  onChange(value: V | null): void
  removeLabel: string
  placeholder?: ReactNode // what an unset pill shows, if not its name
  carry?: string | undefined // the name it shares with a report, while the history opens from it
}) {
  const [open, setOpen] = useState(false)
  const [hover, setHover] = useState(-1)
  const [byKeys, setByKeys] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const pill = useRef<HTMLSpanElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const id = useId()
  const at = choices.findIndex((choice) => choice.value === value)
  useDismiss(open, () => setOpen(false), pill)

  // The menu starts on the chosen value, or on its first choice.
  useEffect(() => {
    if (!open) return
    const options = list.current?.querySelectorAll<HTMLElement>('[role="option"]')
    const chosen = list.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    ;(chosen ?? options?.[0])?.focus()
  }, [open])

  function close() {
    setOpen(false)
    button.current?.focus()
  }

  function choose(next: V) {
    onChange(next)
    close()
  }

  function keys(event: KeyboardEvent<HTMLUListElement>) {
    const options = [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])]
    const now = options.indexOf(document.activeElement as HTMLElement)
    const move = (to: number) => {
      event.preventDefault()
      setByKeys(true)
      options[(to + options.length) % options.length]?.focus()
    }
    if (event.key === 'ArrowDown') move(now + 1)
    else if (event.key === 'ArrowUp') move(now - 1)
    else if (event.key === 'Home') move(0)
    else if (event.key === 'End') move(options.length - 1)
    else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (event.key === 'Tab') setOpen(false)
  }

  const set = value !== null
  return (
    <Carry name={carry}>
      <motion.span ref={pill} layout transition={spring('layout')} style={{ borderRadius: 9999 }} className="filter" data-on={set ? '' : undefined}
        data-open={open ? '' : undefined}>
        <motion.button
          layout="position"
          transition={spring('layout')}
          ref={button}
          type="button"
          className="filter__open"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => {
            setByKeys(false)
            setHover(at)
            setOpen(!open)
          }}
        >
          <TextSwap text={set ? `on-${value}` : 'off'}>{set ? shown : (placeholder ?? name)}</TextSwap>
          {!set && (
            <motion.span className="filter__chevron" animate={{ rotate: open ? 180 : 0 }} transition={tween(D.menuIn)}>
              <Icon name="chevron" />
            </motion.span>
          )}
        </motion.button>
        <AnimatePresence initial={false}>
          {set && (
            <motion.button
              key="remove"
              layout="position"
              type="button"
              className="filter__remove"
              aria-label={`${removeLabel}: ${name}`}
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1, transition: tween(D.enter) }}
              exit={{ opacity: 0, scale: 0.6, transition: tween(D.exit) }}
              onClick={() => onChange(null)}
            >
              <Icon name="close" />
            </motion.button>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {open && (
            <motion.ul
              ref={list}
              id={id}
              role="listbox"
              aria-label={name}
              className="filter__menu glass"
              onKeyDown={keys}
              onPointerLeave={() => setHover(-1)}
              initial={{ opacity: 0, scale: 0.96, y: -4 }}
              animate={{ opacity: 1, scale: 1, y: 0, transition: tween(D.menuIn) }}
              exit={{ opacity: 0, scale: 0.98, y: -2, transition: tween(D.menuOut) }}
            >
              {choices.map((choice, index) => (
                <li
                  key={choice.value}
                  role="option"
                  aria-selected={choice.value === value}
                  tabIndex={-1}
                  onPointerEnter={() => {
                    setByKeys(false)
                    setHover(index)
                  }}
                  onFocus={() => setHover(index)}
                  onClick={() => choose(choice.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      choose(choice.value)
                    }
                  }}
                >
                  {hover === index && (
                    <motion.span className="filter__hover" layoutId={`hover-${id}`} transition={byKeys ? instant : spring('hover')} />
                  )}
                  <span className="filter__label">{choice.label}</span>
                  {choice.value === value && <Icon name="check" className="filter__check" />}
                </li>
              ))}
            </motion.ul>
          )}
        </AnimatePresence>
      </motion.span>
    </Carry>
  )
}
