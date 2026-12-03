// Light Table 3's moving parts (H22, approved on 2026-11-28), from its live catalog: an icon button with its tooltip,
// an info control with its glass popover, words that change softly, digits that roll, a toast, a chip that draws its
// check, and the hooks they share. Every one is a real control with its accessible name; a keyboard action never
// waits for an animation, and reduced motion leaves fades only.
import { AnimatePresence, animate, motion, useIsPresent, useMotionValue, useTransform } from 'motion/react'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react'
import { Icon, type IconName } from '../ui/Icon'
import { D, EASE, ms, spring, tween, useReduced } from './time'

// ------------------------------------------------------------------------------------------------ dismissing
// A floating surface closes on a press outside the given elements, or on Escape.
export function useDismiss(open: boolean, close: () => void, ...inside: Array<RefObject<HTMLElement | null>>): void {
  const keep = useRef({ close, inside })
  useLayoutEffect(() => {
    keep.current = { close, inside }
  })
  useEffect(() => {
    if (!open) return
    const down = (event: PointerEvent) => {
      if (keep.current.inside.some((element) => element.current?.contains(event.target as Node))) return
      keep.current.close()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') keep.current.close()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key)
    }
  }, [open])
}

// A floating surface's place in the window (2026-11-29): under its trigger, or over it when the window has no room
// below, at the trigger's start or end, so a panel that scrolls never clips it; it follows the trigger while anything
// scrolls. The place is written to the element itself, so following it renders nothing.
export function useFloating<T extends HTMLElement = HTMLDivElement>(open: boolean, anchor: RefObject<HTMLElement | null>,
  align: 'start' | 'end' = 'start', gap = 8) {
  const floating = useRef<T>(null)
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const element = floating.current
      const trigger = anchor.current
      if (element === null || trigger === null) return
      const box = trigger.getBoundingClientRect()
      const rtl = getComputedStyle(trigger).direction === 'rtl'
      const height = element.offsetHeight
      const below = box.bottom + gap + height <= window.innerHeight - 8 || box.top - gap - height < 8
      const left = (align === 'start') !== rtl
      element.style.top = `${Math.round(below ? box.bottom + gap : box.top - gap - height)}px`
      element.style.left = left ? `${Math.round(Math.max(8, box.left - 6))}px` : 'auto'
      element.style.right = left ? 'auto' : `${Math.round(Math.max(8, document.documentElement.clientWidth - box.right - 6))}px`
      element.style.transformOrigin = `${below ? 'top' : 'bottom'} ${left ? 'left' : 'right'}`
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open, anchor, align, gap])
  return floating
}

// Something that arrives in the page: it fades in with a slight rise and blur, and what is under it makes room.
export function Arriving({ children, ref }: { children: ReactNode; ref?: Ref<HTMLDivElement> }) {
  return (
    <motion.div ref={ref} className="arriving" layout="position"
      initial={{ opacity: 0, y: -6, filter: 'blur(3px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)', transition: tween(D.enter) }}
      exit={{ opacity: 0, transition: tween(D.exit) }}>
      {children}
    </motion.div>
  )
}

// What waits for the server says so only after a moment, quietly.
export function Waiting({ text }: { text: string }) {
  return <p className="waiting" role="status">{text}</p>
}

// The size of an element as its layout gives it; nothing that draws to it is drawn before it is known.
export function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [box, setBox] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const element = ref.current
    if (element === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (rect === undefined) return
      setBox((before) => (before.width === rect.width && before.height === rect.height ? before : { width: rect.width, height: rect.height }))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, box] as const
}

// --------------------------------------------------------------------------------------------- icon buttons
// A tooltip waits before it shows; once one has shown, the next within 600 ms shows at once and without motion.
let lastTip = 0

type IconButtonProps = {
  icon: IconName
  label: string
  active?: boolean
  tip?: boolean
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>

export function IconButton({ icon, label, active = false, tip = true, className, onClick, ...rest }: IconButtonProps) {
  const [shown, setShown] = useState<'off' | 'soft' | 'instant'>('off')
  const timer = useRef(0)
  const show = () => {
    if (!tip) return
    window.clearTimeout(timer.current)
    if (performance.now() - lastTip < ms(600)) setShown('instant')
    else timer.current = window.setTimeout(() => setShown('soft'), ms(D.tipDelay))
  }
  const hide = () => {
    window.clearTimeout(timer.current)
    if (shown !== 'off') lastTip = performance.now()
    setShown('off')
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return (
    <span className="icon-btn-wrap">
      <button
        type="button"
        className={['icon-btn', active ? 'is-active' : '', className ?? ''].filter(Boolean).join(' ')}
        aria-label={label}
        onPointerEnter={(event) => event.pointerType === 'mouse' && show()}
        onPointerLeave={hide}
        onFocus={(event) => event.currentTarget.matches(':focus-visible') && show()}
        onBlur={hide}
        onClick={(event) => {
          hide()
          onClick?.(event)
        }}
        {...rest}
      >
        <Icon name={icon} />
      </button>
      <AnimatePresence>
        {shown !== 'off' && !active && (
          <motion.span
            className="tip glass"
            aria-hidden="true"
            initial={shown === 'instant' ? false : { opacity: 0, scale: 0.97, y: 2 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, transition: tween(80) }}
            transition={tween(D.tipIn)}
          >
            {label}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  )
}

// ------------------------------------------------------------------------------------------- info popovers
// Details on demand: an info control whose content opens in a glass popover anchored to it, from its own corner. In a
// list that scrolls inside its panel, the popover floats in the window instead (useFloating), so the panel never
// clips it.
export function InfoTip({ label, children, align = 'start', className, floating = false }: {
  label: string
  children: ReactNode
  align?: 'start' | 'end'
  className?: string
  floating?: boolean
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const id = useId()
  const pop = useFloating(open && floating, box, align)
  useDismiss(open, () => setOpen(false), box)
  return (
    <span className={className === undefined ? 'info' : `info ${className}`} ref={box} onKeyDown={(event) => {
      // Escape closes the popover only, not what holds it.
      if (open && event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
      }
    }}>
      <IconButton icon="info" label={label} active={open} aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => setOpen((before) => !before)} />
      <AnimatePresence>
        {open && (
          <motion.div
            ref={floating ? pop : undefined}
            id={id}
            className={floating ? 'popover popover--floating glass' : `popover glass popover--${align}`}
            role="dialog"
            aria-label={label}
            initial={{ opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: tween(D.menuIn) }}
            exit={{ opacity: 0, scale: 0.98, transition: tween(D.menuOut) }}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  )
}

// A popover's rows: a short name and what it says.
export function InfoRows({ rows }: { rows: Array<[ReactNode, ReactNode]> }) {
  return (
    <dl className="popover__rows">
      {rows.map(([name, value], index) => (
        <div key={index}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

// --------------------------------------------------------------------------------------- words and numbers
// Words change softly: the old leave with a slight blur while the new rise into the same place. Only the words that
// stay are read by assistive technology.
export function TextSwap({ text, children, className }: { text: string; children?: ReactNode; className?: string }) {
  const reduced = useReduced()
  return (
    <span className={className === undefined ? 'swap' : `swap ${className}`}>
      <AnimatePresence initial={false} mode="popLayout">
        <SwapPiece key={text} reduced={reduced}>
          {children ?? text}
        </SwapPiece>
      </AnimatePresence>
    </span>
  )
}

function SwapPiece({ children, reduced, ref }: { children: ReactNode; reduced: boolean; ref?: Ref<HTMLSpanElement> }) {
  const present = useIsPresent()
  return (
    <motion.span
      ref={ref}
      className="swap__text"
      aria-hidden={present ? undefined : true}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4, filter: 'blur(4px)' }}
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)', transition: tween(reduced ? 160 : D.swapIn, EASE.out, reduced ? 0 : 40) }}
      exit={reduced ? { opacity: 0, transition: tween(120) } : { opacity: 0, y: -4, filter: 'blur(2px)', transition: tween(D.swapOut) }}
    >
      {children}
    </motion.span>
  )
}

// The direction a number moved in, kept beside the value it was computed for (set while rendering, as React allows).
function useDirection(value: number): number {
  const [seen, setSeen] = useState({ value, direction: 1 })
  if (seen.value !== value) {
    const next = { value, direction: value >= seen.value ? 1 : -1 }
    setSeen(next)
    return next.direction
  }
  return seen.direction
}

// A figure whose digits roll, each in its own column and in the direction of the change; a digit that appears or
// leaves fades while the figure widens or narrows. Figures stay left to right in both languages; the figure itself is
// read once, as text.
export function NumberRoll({ value, format, className }: { value: number; format: (value: number) => string; className?: string }) {
  const reduced = useReduced()
  const direction = useDirection(value)
  const text = format(value)
  const classes = className === undefined ? 'roll' : `roll ${className}`
  if (reduced) return <TextSwap text={text} className={classes} />
  const chars = [...text]
  return (
    <motion.span layout="size" transition={spring('layout')} className={classes} dir="ltr">
      <span className="visually-hidden">{text}</span>
      <span className="roll__digits" aria-hidden="true">
        <AnimatePresence initial={false} mode="popLayout">
          {chars.map((char, index) => {
            const fromEnd = chars.length - index
            return /\d/.test(char)
              ? <Digit key={`d${fromEnd}`} digit={Number(char)} direction={direction} />
              : <Separator key={`s${fromEnd}${char}`} char={char} />
          })}
        </AnimatePresence>
      </span>
    </motion.span>
  )
}

function Separator({ char, ref }: { char: string; ref?: Ref<HTMLSpanElement> }) {
  return (
    <motion.span ref={ref} className="roll__sep" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={tween(160)}>
      {char}
    </motion.span>
  )
}

const CELLS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0]
function Digit({ digit, direction, ref }: { digit: number; direction: number; ref?: Ref<HTMLSpanElement> }) {
  const at = useRef(digit)
  const turn = useMotionValue(digit)
  const y = useTransform(turn, (value) => `${-(((value % 10) + 10) % 10)}em`)
  useLayoutEffect(() => {
    const current = ((Math.round(at.current) % 10) + 10) % 10
    if (current !== digit) {
      const steps = direction > 0 ? (digit - current + 10) % 10 : -((current - digit + 10) % 10)
      at.current += steps
    }
    // A roll stopped on its way, as when the number turned back before this digit arrived, goes on from where it is
    // (H64's offscreen check found a digit left on its old value, 2026-12-02).
    if (turn.get() === at.current) return
    const run = animate(turn, at.current, spring('digit'))
    return () => run.stop()
  }, [digit, direction, turn])
  return (
    <motion.span ref={ref} className="roll__col" initial={{ opacity: 0, filter: 'blur(3px)' }} animate={{ opacity: 1, filter: 'blur(0px)' }}
      exit={{ opacity: 0, filter: 'blur(3px)' }} transition={tween(200)}>
      <motion.span className="roll__strip" style={{ y }}>
        {CELLS.map((cell, index) => <span key={index} className="roll__cell">{cell}</span>)}
      </motion.span>
    </motion.span>
  )
}

// ------------------------------------------------------------------------------------------ checks and chips
// A check that draws itself when it appears.
export function DrawnCheck() {
  const reduced = useReduced()
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={reduced ? { opacity: 0 } : { pathLength: 0 }}
        animate={reduced ? { opacity: 1 } : { pathLength: 1 }} transition={tween(220, EASE.out, 60)} />
    </svg>
  )
}

// A chip: a toggle or one choice of a few, whose check draws in when it is on.
export function Chip({ on, children, className, ...rest }: { on: boolean; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={['chip', on ? 'is-on' : '', className ?? ''].filter(Boolean).join(' ')} {...rest}>
      <AnimatePresence initial={false}>
        {on && (
          <motion.span key="check" className="chip__check" initial={{ width: 0, opacity: 0 }} animate={{ width: 20, opacity: 1 }}
            exit={{ width: 0, opacity: 0, transition: tween(D.exit) }} transition={spring('layout')}>
            <DrawnCheck />
          </motion.span>
        )}
      </AnimatePresence>
      <span>{children}</span>
    </button>
  )
}

// ------------------------------------------------------------------------------------------------- toasts
// A confirmation that floats down over the top of the page for a few seconds; its check draws in.
export function Toast({ text }: { text: string }) {
  const reduced = useReduced()
  return (
    <motion.div
      className="toast glass"
      role="status"
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: tween(D.toastIn, EASE.colour) }}
      exit={reduced ? { opacity: 0, transition: tween(D.toastOut) } : { opacity: 0, y: -6, transition: tween(D.toastOut) }}
    >
      <span className="toast__mark"><DrawnCheck /></span>
      <span>{text}</span>
    </motion.div>
  )
}
