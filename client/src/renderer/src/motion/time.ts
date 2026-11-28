// Light Table 3's motion (H22, approved on 2026-11-28): every duration, curve and spring the client's moving parts
// use, as the live catalog has them. CSS reads the same values through its custom properties, multiplied by --slow.
// In a development build Ctrl+Alt+S runs every animation four times slower, so the motion can be judged by eye; a
// built client always runs at its own speed.
import { useReducedMotion } from 'motion/react'

let SLOW = 1
export function setSlow(factor: number): void {
  SLOW = factor
  document.documentElement.style.setProperty('--slow', String(factor))
}
export const slow = (): number => SLOW
export const ms = (duration: number): number => duration * SLOW

// The two curves of H22 and CSS `ease`, which only colour changes use; nothing eases in.
export const EASE = {
  out: [0.23, 1, 0.32, 1],
  inOut: [0.77, 0, 0.175, 1],
  colour: [0.25, 0.1, 0.25, 1],
} as const satisfies Record<string, readonly [number, number, number, number]>

// Durations in milliseconds at normal speed.
export const D = {
  press: 100,
  release: 160,
  colour: 150,
  tipDelay: 400, // a tooltip waits; the next one within 600 ms shows at once
  tipIn: 125,
  menuIn: 180,
  menuOut: 120,
  swapOut: 120,
  swapIn: 240,
  enter: 250,
  exit: 160,
  routeOut: 120,
  routeIn: 220,
  chartSink: 180,
  chartMove: 420,
  chartRise: 340,
  toastIn: 400,
  toastOut: 160,
  toastStay: 3200,
  busyAfter: 200, // what waits for the server says so only after this
} as const

// Springs by their visual duration in seconds and their bounce (0: no overshoot).
const SPRINGS = {
  slide: [0.3, 0], // a selection, an underline or a thumb moving to its new place
  hover: [0.18, 0], // a highlight following the pointer
  layout: [0.35, 0], // something changing size or making room; bars on the same scale
  digit: [0.5, 0], // a digit rolling to its new value
  pop: [0.28, 0.1], // a control growing into its own editor
  drag: [0.32, 0.15], // a handle settling after it is let go
} as const
export type SpringName = keyof typeof SPRINGS

export const spring = (name: SpringName) => ({
  type: 'spring' as const,
  visualDuration: SPRINGS[name][0] * SLOW,
  bounce: SPRINGS[name][1],
})
export const tween = (duration: number, ease: readonly number[] = EASE.out, delay = 0) => ({
  type: 'tween' as const,
  duration: (duration * SLOW) / 1000,
  ease: ease as unknown as [number, number, number, number],
  delay: (delay * SLOW) / 1000,
})
export const instant = { duration: 0 }

// Reduced motion keeps fades and colour changes only (Light Table 3), following Windows' animation effects.
export function useReduced(): boolean {
  return useReducedMotion() ?? false
}

// The development build's slow-motion switch, with a small note while it is on.
export function installSlowSwitch(): void {
  let note: HTMLElement | null = null
  window.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey && event.altKey && event.code === 'KeyS')) return
    event.preventDefault()
    setSlow(SLOW === 1 ? 4 : 1)
    note?.remove()
    note = null
    if (SLOW === 1) return
    note = document.createElement('div')
    note.className = 'slow-note'
    note.textContent = '×4'
    note.setAttribute('aria-hidden', 'true')
    document.body.append(note)
  })
}
