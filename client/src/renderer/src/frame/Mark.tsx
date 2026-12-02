// The system's mark (Light Table 3, flow 6, 2026-12-02): the combined test's three arcs, one per modality (the
// fingerprint, the face, the voice), as long as their shares of H60's first policy, drawn in ink from a formula. It
// stands on the stage of the screens before sign-in and beside the system's name in the bar after it, and flies between
// the two as one shared element when an account signs in or out (MARK). The first time the client shows it, its arcs
// draw themselves one after the other.
import { useEffect, useState } from 'react'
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

export function Mark({ drawing = false }: { drawing?: boolean }) {
  return (
    <svg className={drawing ? 'mark is-drawing' : 'mark'} viewBox="0 0 200 200" aria-hidden="true" focusable="false">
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
