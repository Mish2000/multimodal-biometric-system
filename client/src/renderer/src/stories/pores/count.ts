// H78, the pore methods' counts. The pairs a method counts on the example (the engine's own, each a pore of the new
// capture and its pick in the stored print, both directions passing the ratio test) draw between the two plates as a wave,
// and the count rises with each; then the new capture lies on the stored one by SIFT + geometry's computed pose, so a pair
// whose ends are the same spot of skin closes into a ring (with a dot when it is a real pore found twice) and a chance
// look-alike stays a stretched thread; the plates part again. Another finger: its pairs never meet, and still they add up.
import { beat, clamp, easeInOut, easeOut } from '../motion'
import type { CountState, Scene, SceneOut } from '../scene'
import type { Stage } from '../stage'
import type { PoreCounted, PoreStory } from '../types'
import { type Ctx, drawMeeting, drawPairs, meeting, QUIET, waveOf } from './shared'

interface Beats { draw: [number, number]; meet: [number, number]; part: [number, number] | null }

/** One comparison's count on the stage, from its own timeline. Returns the count's block. */
function drawCount(stage: Stage, t: number, c: Ctx, counted: PoreCounted, role: 'probe' | 'other', method: 'pore-sift' | 'learned-pore',
  B: Beats, plateA = 1, a = plateA): CountState {
  const meet = role === 'other' ? 0 : easeInOut(beat(t, B.meet[0], B.meet[1])) * (B.part ? 1 - easeInOut(beat(t, B.part[0], B.part[1])) : 1)
  const m = meeting(c, meet)
  const lead = easeOut(beat(t, B.draw[0], B.draw[0] + 500)) * (B.part ? 1 - easeOut(beat(t, B.part[1], B.part[1] + 600)) : 1)
  drawMeeting(stage, m, 1 - (1 - QUIET) * lead, role, plateA)
  const order = waveOf(counted, () => counted.pairs.map((p) => [p[0], p[1]] as [number, number]), c.data.images[role === 'other' ? 'other' : 'probe'].centre)
  const span = beat(t, B.draw[0], B.draw[1])
  const close = role === 'other' ? 0 : easeInOut(beat(meet, 0.82, 1))
  const { landed } = drawPairs(stage, m, counted.pairs, counted.same, counted.pore,
    (i) => easeOut(clamp((span * 1.5 - order[i]! * 0.5) / 0.35)), close, a)
  // the legend, once the rings have closed
  const la = a * easeOut(beat(close, 0.6, 1)) * (B.part ? 1 - easeOut(beat(t, B.part[0], B.part[0] + 400)) : 1)
  if (la > 0) {
    const x = m.R.x + m.R.s + 26
    const y = m.R.y + 40
    stage.ring(x + 5, y - 4, 4, stage.c.mark, 1.6, la)
    stage.text(c.labels.ringLegend, x + 18, y, 12, 400, stage.c.ink2, la)
    stage.ring(x + 5, y + 18, 4, stage.c.mark, 1.6, la)
    stage.dot(x + 5, y + 18, 1.3, stage.c.mark, la, false)
    stage.text(c.labels.poreLegend, x + 18, y + 22, 12, 400, stage.c.ink2, la)
    stage.line(x, y + 44, x + 11, y + 38, stage.c.ink2, 1.2, la * 0.8)
    stage.text(c.labels.threadLegend, x + 18, y + 44, 12, 400, stage.c.ink2, la)
  }
  return { value: landed, score: counted.score, method, label: 'counted', alpha: a * easeOut(beat(t, B.draw[0], B.draw[0] + 300)),
    decided: landed >= counted.score }
}

const SIFT: Beats = { draw: [500, 2300], meet: [2600, 3900], part: [8800, 10000] }

export const countSift: Scene<PoreStory> = {
  id: 'count-sift',
  duration: 11000,
  beats: [SIFT.draw[1], SIFT.meet[1], SIFT.part![1], 11000],
  keys: [[0, SIFT.draw[1] + 300], [SIFT.meet[1], SIFT.meet[1] + 400], [SIFT.part![1], 11000]],
  draw: (stage, t, c): SceneOut => ({ count: drawCount(stage, t, c, c.data.counted['pore-sift/same'], 'probe', 'pore-sift', SIFT) }),
}

/** Names another finger in its plate's top corner, clear of the print and of the count's block under the plates. */
function nameOther(stage: Stage, c: Ctx, a: number): void {
  const m = meeting(c, 0)
  const rtl = stage.words.rtl
  stage.text(c.labels.otherFinger, rtl ? m.P.x + m.P.s - 16 : m.P.x + 16, m.P.y + 28, 13, 600, stage.c.ink2, a, rtl ? 'right' : 'left')
}

/** Another finger replaces the new capture: the one leaves its plate, then the other arrives (never both at once). */
function swapIn(stage: Stage, c: Ctx, t: number, from: number): number {
  const m = meeting(c, 0)
  const leave = easeInOut(beat(t, from, from + 400))
  const arrive = easeOut(beat(t, from + 400, from + 900))
  if (leave < 1) stage.printOn('probe', m.P, 1 - leave)
  return arrive
}

const OTHER: Beats = { draw: [1300, 3300], meet: [0, 0], part: null }

export const otherSift: Scene<PoreStory> = {
  id: 'other-sift',
  duration: 10000,
  beats: [1300, OTHER.draw[1], 10000],
  keys: [[0, 1300], [OTHER.draw[1] + 200, 10000]],
  draw: (stage, t, c): SceneOut => {
    const arrive = swapIn(stage, c, t, 300)
    const count = drawCount(stage, t, c, c.data.counted['pore-sift/other'], 'other', 'pore-sift', OTHER, arrive)
    nameOther(stage, c, arrive)
    return { count }
  },
}

const CNN: Beats = { draw: [500, 2400], meet: [2700, 4000], part: [6200, 7100] }
const CNN_OTHER: Beats = { draw: [8300, 10000], meet: [0, 0], part: null }

export const countCnn: Scene<PoreStory> = {
  id: 'count-cnn',
  duration: 13000,
  beats: [CNN.draw[1], CNN.meet[1], CNN.part![1], CNN_OTHER.draw[1], 13000],
  keys: [[0, CNN.draw[1] + 300], [CNN.meet[1], CNN.meet[1] + 400], [CNN_OTHER.draw[1] + 300, 13000]],
  draw: (stage, t, c): SceneOut => {
    if (t < CNN.part![1] + 300) {
      const fade = 1 - easeInOut(beat(t, CNN.part![1] - 100, CNN.part![1] + 300))
      return { count: drawCount(stage, t, c, c.data.counted['learned-pore/same'], 'probe', 'learned-pore', CNN, 1, Math.max(fade, 0.0001)) }
    }
    const arrive = swapIn(stage, c, t, CNN.part![1] + 300)
    const count = drawCount(stage, t, c, c.data.counted['learned-pore/other'], 'other', 'learned-pore', CNN_OTHER, arrive)
    nameOther(stage, c, arrive)
    return { count }
  },
}
