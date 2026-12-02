import { motion } from 'motion/react'
import { useId, useState, type ReactNode } from 'react'
import { spring } from '../motion/time'

/** Where a pointer chose an option, in the window: a change of the whole window spreads from there. */
export type Origin = { x: number; y: number } | null

// Light Table 3's segmented control (H22, flow 6, 2026-12-02), from its live catalog: one choice of a few, as radios in
// one pill, whose thumb slides to the option chosen. The arrows choose the next option at once, its thumb jumping there;
// a pointer's choice also says where it was made, so a change of the whole window (the theme) can spread from it.
export function Segmented<T extends string>({ label, options, value, onChange, className }: {
  label: string
  options: Array<{ value: T; label: ReactNode; lang?: string }>
  value: T
  onChange(value: T, origin: Origin): void
  className?: string
}) {
  const id = useId()
  // A choice made from the keyboard moves the thumb at once and keeps the focus on the option chosen.
  const [byKeys, setByKeys] = useState(false)
  const index = options.findIndex((option) => option.value === value)
  const choose = (by: number) => {
    setByKeys(true)
    const next = options[(index + by + options.length) % options.length]
    if (next !== undefined && next.value !== value) onChange(next.value, null)
  }
  return (
    <div className={className === undefined ? 'seg' : `seg ${className}`} role="radiogroup" aria-label={label}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
        event.preventDefault()
        const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
        choose((event.key === 'ArrowRight') !== rtl ? 1 : -1)
      }}>
      {options.map((option) => {
        const on = option.value === value
        return (
          <button key={option.value} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} lang={option.lang}
            className={on ? 'seg__option is-on' : 'seg__option'}
            ref={(element) => {
              if (element !== null && on && byKeys && element.parentElement?.contains(document.activeElement)) element.focus()
            }}
            onClick={(event) => {
              // A click from the keyboard (Enter or Space) has no place on the screen; it counts as the keyboard's.
              setByKeys(event.detail === 0)
              if (on) return
              const box = event.currentTarget.getBoundingClientRect()
              onChange(option.value, event.detail === 0 ? null : { x: box.left + box.width / 2, y: box.top + box.height / 2 })
            }}>
            {on && <motion.span className="seg__thumb" layoutId={`seg-${id}`} transition={byKeys ? { duration: 0 } : spring('slide')} />}
            <span className="seg__label">{option.label}</span>
          </button>
        )
      })}
    </div>
  )
}
