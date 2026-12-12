// H78, scene 1 of both SIFT stories: the same finger in two sittings. The two captures arrive side by side, then the new
// one is laid on the stored one exactly as both left the scanner, in the second ink: the ridges do not fall on each
// other, which is the problem every method must solve. Then they part again.
import { beat, easeInOut, easeOut, lerp, similarity } from '../motion'
import type { Scene } from '../scene'
import { layout, plateAt } from './layout'

const ARRIVE = [300, 1100] as const
const MEET = [1500, 2500] as const
const PART = [4300, 5300] as const

export const sittings: Scene = {
  id: 'sittings',
  duration: 6500,
  beats: [ARRIVE[1], MEET[1], PART[0], PART[1], 6500],
  keys: [[0, ARRIVE[1] + 200], [MEET[0], PART[0] - 100], [PART[0], 6500]],
  draw: (stage, t, c) => {
    const L = layout(c.W, c.H)
    const arrive = easeOut(beat(t, ARRIVE[0], ARRIVE[1]))
    const meet = easeInOut(beat(t, MEET[0], MEET[1])) * (1 - easeInOut(beat(t, PART[0], PART[1])))
    const rise = (1 - arrive) * 14
    const R = { ...plateAt(L, lerp(L.x2, L.xo, meet)), y: L.y + rise }
    const P = { ...plateAt(L, lerp(L.x1, L.xo, meet)), y: L.y + rise }
    stage.printOn('reference', R, arrive)
    // the new capture's plate turns into glass as it lies on the stored one: its ridges in the second ink, unaligned
    const glass = easeInOut(beat(meet, 0.35, 0.9))
    stage.printOn('probe', P, arrive * (1 - easeInOut(beat(meet, 0.45, 1))))
    if (glass > 0) {
      stage.placed('probe', similarity(1, 0, (P.x - R.x) / R.k, (P.y - R.y) / R.k), R, 0.72 * glass, stage.c.ink2, false)
      stage.outline(similarity(1, 0, (P.x - R.x) / R.k, 0), R, stage.c.ink2, 0.5 * glass)
    }
    const words = arrive * (1 - meet)
    const below = L.y + L.s + 34
    stage.text(c.labels.newCapture, P.x, below, 13, 600, stage.c.ink2, words)
    stage.text(c.labels.sitting[1], P.x, below + 18, 12, 400, stage.c.ink2, words)
    stage.text(c.labels.stored, R.x, below, 13, 600, stage.c.ink2, words)
    stage.text(c.labels.sitting[0], R.x, below + 18, 12, 400, stage.c.ink2, words)
    // while they lie on each other: which ridges are which
    const legend = beat(meet, 0.6, 1)
    if (legend > 0) {
      const x = R.x
      stage.line(x, below - 4, x + 18, below - 4, stage.c.ink2, 3, legend)
      const w = stage.text(c.labels.newCapture, x + 26, below, 13, 600, stage.c.ink2, legend)
      stage.line(x + 26 + w + 24, below - 4, x + 26 + w + 42, below - 4, stage.c.ink, 3, legend)
      stage.text(c.labels.stored, x + 26 + w + 50, below, 13, 600, stage.c.ink2, legend)
    }
    return {}
  },
}
