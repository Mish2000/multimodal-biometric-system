// Light Table 3 (flow 6, 2026-12-02): a change that turns the whole window at once, the theme (H24) or the language
// (H31), is one view transition of the window alone. While it runs, every named part of the page joins the window's
// snapshot (styles.css, `.whole-window`), so nothing moves on its own: a new theme spreads in a circle from the control
// that chose it, a new language's words cross-fade with a soft blur. A choice made from the keyboard fades in 160 ms,
// as reduced motion does; without view transitions the change happens at once.
import { flushSync } from 'react-dom'
import type { Origin } from '../ui/Segmented'

type Running = { finished: Promise<unknown> }
type Start = (options: { update: () => Promise<void>; types?: string[] }) => Running

export function changeWholeWindow(kind: 'theme' | 'language', update: () => void, origin: Origin, settle?: () => Promise<void>): void {
  const root = document.documentElement
  const start = (document as Document & { startViewTransition?: Start }).startViewTransition
  if (typeof start !== 'function') {
    update()
    return
  }
  if (origin !== null) {
    const radius = Math.hypot(Math.max(origin.x, window.innerWidth - origin.x), Math.max(origin.y, window.innerHeight - origin.y))
    root.style.setProperty('--reveal-x', `${Math.round(origin.x)}px`)
    root.style.setProperty('--reveal-y', `${Math.round(origin.y)}px`)
    root.style.setProperty('--reveal-r', `${Math.ceil(radius)}px`)
  }
  root.classList.add('whole-window')
  const done = () => root.classList.remove('whole-window')
  const running = start.call(document, {
    update: async () => {
      flushSync(update)
      if (settle !== undefined) await settle()
    },
    types: [origin === null ? 'whole-fade' : kind],
  })
  running.finished.then(done, done)
}

// The window's colours follow the theme only once the main process has set it (H24) and the page has heard of it: a
// media query's change event waits for the page to draw, which a view transition holds back, so the query is read
// again until it says the theme the window should now have. "Windows' setting" may say either, so it waits briefly.
export function schemeSettles(theme: 'light' | 'dark' | 'system'): Promise<void> {
  const query = window.matchMedia('(prefers-color-scheme: dark)')
  const before = query.matches
  const expected = theme === 'system' ? null : theme === 'dark'
  const limit = expected === null ? 120 : 600
  const started = performance.now()
  return new Promise((resolve) => {
    const look = () => {
      const now = query.matches
      if ((expected === null ? now !== before : now === expected) || performance.now() - started > limit) resolve()
      else window.setTimeout(look, 16)
    }
    look()
  })
}
