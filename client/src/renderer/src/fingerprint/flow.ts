// Flow 2 (Light Table 3, 2026-11-30): the fingerprint screen's views and sub-screens change as a change of screen
// does (frame/route.ts): forward when they go deeper, back when they return, in place when they replace each other.
// The capture flies between them as one shared element (CAPTURE), so the scan's plate becomes the result's plate.
import { startTransition } from 'react'

export type Move = 'forward' | 'back' | 'side'

export function move(direction: Move, update: () => void): void {
  document.documentElement.dataset.route = direction
  startTransition(update)
}

/** The one capture that flies from one sub-screen to the next: the method's card, the scan's glass, the result. */
export const CAPTURE = 'capture-plate'

type ActiveTransition = { finished: Promise<unknown>; skipTransition(): void }
const active = () => (document as Document & { activeViewTransition?: ActiveTransition | null }).activeViewTransition ?? null
const transitionAnimations = () => typeof document.getAnimations !== 'function' ? []
  : document.getAnimations().filter((animation) =>
    (animation.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition') ?? false)

/** Settles when the page's view transition has ended, at once when none runs: the result's moment starts after it. */
export function viewTransitionDone(): Promise<void> {
  const running = active()
  if (running) return running.finished.then(() => undefined, () => undefined)
  return Promise.all(transitionAnimations().map((animation) => animation.finished.catch(() => undefined))).then(() => undefined)
}

/** Ends the page's view transition at once, as a press ends the result's moment at once. */
export function skipViewTransition(): void {
  const running = active()
  if (running) return running.skipTransition()
  for (const animation of transitionAnimations()) animation.finish()
}
