// The system's mark (Light Table 3, flow 6, 2026-12-02): the combined test's three arcs, one per modality (the
// fingerprint, the face, the voice), as long as their shares of H60's first policy, drawn in ink from a formula. It
// stands on the stage of the screens before sign-in and beside the system's name in the bar after it, and flies between
// the two as one shared element when an account signs in or out (MARK). The first time the client shows it, its arcs
// draw themselves one after the other.
import { animate, type AnimationPlaybackControls } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { EASE, slow, useReduced } from '../motion/time'
import { arc } from './Emblems'

export const MARK = 'brand-mark'

const SHARES = [55, 25, 20]
const GAP = 22 // degrees between two arcs, so they read apart even small in the bar

const PATHS = (() => {
  const room = 360 - SHARES.length * GAP
  let at = GAP / 2
  return SHARES.map((share) => {
    const from = at
    const to = from + (room * share) / 100
    at = to + GAP
    return arc(from, to, 62)
  })
})()

// H67: one calm turn of the mark every two seconds while the client starts the server. Once it answers, the mark keeps
// its pace to the last quarter of the turn it is in, then slows to rest where it began, at the pace it had: a sudden
// whirl to the end of the turn read as a jolt.
const TURN_S = 2
const SPEED = 360 / TURN_S // degrees a second
const SLOWING = 75 // the degrees in which the mark comes to rest
const EASE_OUT_QUAD = [0.25, 0.46, 0.45, 0.94] as [number, number, number, number] // starts at 1.84 times its mean pace

export function Mark({ drawing = false, waiting = false }: { drawing?: boolean; waiting?: boolean }) {
  const svg = useRef<SVGSVGElement>(null)
  const angle = useRef(0)
  const settling = useRef<AnimationPlaybackControls | null>(null)
  const reduced = useReduced()
  // H67: while the client starts the server, the mark on the gate's plate turns, and once the server answers it comes
  // to rest where it began. Reduced motion lets it breathe instead. The turn starts as the gate is placed, not after
  // its change of screen (frame/route.ts); a turn that starts again (React's checks place the page twice in
  // development) continues from where the last one was.
  useLayoutEffect(() => {
    const element = svg.current
    if (element === null || !waiting) return
    settling.current?.stop()
    if (reduced) {
      const breath = animate(Number(element.style.opacity || 1), 0.5, {
        duration: 1.2 * slow(), ease: 'easeInOut', repeat: Infinity, repeatType: 'reverse',
        onUpdate: (value) => { element.style.opacity = String(value) },
      })
      return () => {
        breath.stop()
        settling.current = animate(Number(element.style.opacity || 1), 1, {
          duration: 0.2 * slow(), ease: EASE.colour as unknown as [number, number, number, number],
          onUpdate: (value) => { element.style.opacity = value >= 1 ? '' : String(value) },
        })
      }
    }
    const turn = (value: number) => {
      angle.current = value % 360
      element.style.rotate = `${angle.current}deg`
    }
    const from = angle.current
    const turning = animate(from, from + 360, { duration: TURN_S * slow(), ease: 'linear', repeat: Infinity, onUpdate: turn })
    return () => {
      turning.stop()
      const at = angle.current
      if (at === 0) return
      const left = 360 - at
      const slowing = Math.min(left, SLOWING)
      const steady = (left - slowing) / SPEED
      const easing = (EASE_OUT_QUAD[1] / EASE_OUT_QUAD[0]) * slowing / SPEED
      settling.current = animate(at, [at, 360 - slowing, 360], {
        duration: (steady + easing) * slow(),
        times: [0, steady / (steady + easing), 1],
        ease: ['linear', EASE_OUT_QUAD],
        onUpdate: (value: number) => {
          angle.current = value >= 360 ? 0 : value
          element.style.rotate = `${angle.current}deg`
        },
      })
    }
  }, [waiting, reduced])
  return (
    <svg ref={svg} className={drawing ? 'mark is-drawing' : 'mark'} viewBox="0 0 200 200" aria-hidden="true" focusable="false">
      {PATHS.map((d, index) => (
        <path key={index} d={d} pathLength={1} style={{ ['--i' as string]: index }} />
      ))}
    </svg>
  )
}

// Once per launch of the client, the mark draws itself: the screen that shows it first asks, and says so once shown.
let drawn = false
export function useMarkDraws(): boolean {
  const [first] = useState(() => !drawn)
  useEffect(() => {
    drawn = true
  }, [])
  return first
}
