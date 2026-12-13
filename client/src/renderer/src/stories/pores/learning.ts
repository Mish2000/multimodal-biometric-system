// H78, Pore CNN's scenes on the print before and through its training. The new capture lies on the stored one (SIFT +
// geometry's computed pose for this pair, as in stage 1), so a pair whose ends are the same spot of skin closes into a
// ring, and a ring with a dot in it is a real pore of the generator found twice; any other pair stays a stretched
// thread. "Before": the model before its training asks, for each new spot whose same spot was also detected, which stored
// spot looks most like it. "Learning": the pairs the method actually counts, state by state through a repeat of its
// training (computed), then with the model the system uses: rings multiply, chance threads thin out.
import { beat, clamp, easeInOut, easeOut } from '../motion'
import type { Scene } from '../scene'
import type { PoreProgress, PoreStory, XY } from '../types'
import { crossing, dots, drawMeeting, fading, meeting, newPoint, QUIET, rings, shownStates, storedPoint, strokes, swapped, waveOf } from './shared'

const MEET = [400, 1800] as const

/** The spot of the CNN template's row `row` on a print. */
const probeSpot = (d: PoreStory, row: number): XY => d.spots.probe[d.question.cnn.probe_rows[row]!]!
const storedSpot = (d: PoreStory, row: number): XY => d.spots.reference[d.question.cnn.reference_rows[row]!]!

// ---- before its training: the look-alike question ----

const ASK = [1900, 3300] as const

export const before: Scene<PoreStory> = {
  id: 'before',
  duration: 8500,
  beats: [MEET[1], ASK[1] + 700, 8500],
  keys: [[0, ASK[0] - 300], [ASK[1] + 700, 8500]],
  draw: (stage, t, c) => {
    const d = c.data
    const m = meeting(c, easeInOut(beat(t, MEET[0], MEET[1])))
    const strength = 1 - (1 - QUIET) * easeOut(beat(t, MEET[0] + 400, MEET[1]))
    drawMeeting(stage, m, strength)
    const start = d.progression.find((p) => p.state === '0')!
    const q = d.question.cnn
    const order = waveOf(q, () => q.rows.map((row) => probeSpot(d, row)), d.images.probe.centre)
    const lines: Array<[number, number, number, number, number]> = []
    const ringList: Array<[number, number, number, number]> = []
    let right = 0
    q.rows.forEach((row, i) => {
      const delay = ASK[0] + 1100 * easeOut(order[i]!)
      const grow = easeOut(beat(t, delay, delay + 380))
      if (grow <= 0) return
      const close = easeInOut(beat(t, delay + 380, delay + 700))
      const [sx, sy] = newPoint(m, ...probeSpot(d, row))
      const answer = start.answers[i]!
      const [ex, ey] = storedPoint(m, ...storedSpot(d, answer))
      if (answer === q.partner[i]) {
        if (close < 1) lines.push([sx, sy, sx + (ex - sx) * grow * (1 - close), sy + (ey - sy) * grow * (1 - close), 0.85])
        if (close > 0) ringList.push([ex, ey, 3.2 * close, close])
        if (close >= 0.5) right += 1
      } else lines.push([sx, sy, sx + (ex - sx) * grow, sy + (ey - sy) * grow, 0.5])
    })
    strokes(stage, lines.filter((l) => l[4] < 0.8), stage.c.ink2, 1)
    strokes(stage, lines.filter((l) => l[4] >= 0.8), stage.c.mark, 1.25)
    rings(stage, ringList, stage.c.mark)
    // the count of right answers, under the meeting
    const a = easeOut(beat(t, ASK[0] - 200, ASK[0] + 300))
    const y = m.L.y + m.L.s + 50
    const x = m.R.x
    stage.figure(right, x, y, 30, stage.c.ink, a)
    stage.text(c.labels.foundTwin(q.rows.length.toLocaleString(stage.words.locale)), x + 64, y - 2, 13, 400, stage.c.ink2, a)
    stage.text(c.labels.start, m.R.x + m.R.s, y - 2, 13, 600, stage.c.ink2, a, 'right')
    return {}
  },
}

// ---- learning: the method's own pairs, state by state ----

const DRAW = [1900, 3300] as const
const RUN = [3600, 9400] as const
const KEPT = [9600, 10600] as const
export const LEARNING_DURATION = 12000

/** The state shown at `t` and the next, with how far the change between them has come. */
function at(d: PoreStory, t: number): { a: PoreProgress; b: PoreProgress; k: number; index: number } {
  const list = shownStates(d)
  if (t < RUN[0]) return { a: list[0]!, b: list[0]!, k: 0, index: 0 }
  if (t >= KEPT[0]) return { a: list.at(-2)!, b: list.at(-1)!, k: easeInOut(beat(t, KEPT[0], KEPT[1])), index: list.length - 1 }
  const run = list.slice(0, -1)
  const u = beat(t, RUN[0], RUN[1]) * (run.length - 1)
  const index = Math.min(run.length - 2, Math.floor(u))
  const local = u - index
  return { a: run[index]!, b: run[index + 1]!, k: easeInOut(clamp(local / 0.6)), index: index + 1 }
}

export const learning: Scene<PoreStory> = {
  id: 'learning',
  duration: LEARNING_DURATION,
  beats: [MEET[1], DRAW[1], RUN[1], KEPT[1], LEARNING_DURATION],
  keys: [[0, DRAW[1] + 200], [RUN[0] + 2000, RUN[0] + 2000], [KEPT[1], KEPT[1] + 400]],
  draw: (stage, t, c) => fading(stage, 1 - easeInOut(beat(t, LEARNING_DURATION - 700, LEARNING_DURATION - 50)), () => {
    const d = c.data
    const m = meeting(c, easeInOut(beat(t, MEET[0], MEET[1])))
    const strength = 1 - (1 - QUIET) * easeOut(beat(t, MEET[0] + 400, MEET[1])) * (1 - easeOut(beat(t, KEPT[1], KEPT[1] + 600)))
    drawMeeting(stage, m, strength)
    const { a, b, k } = at(d, t)
    const key = (p: [number, number, number, number]) => `${p[0]}:${p[1]}`
    const inB = new Set(b.counted.map(key))
    const inA = new Set(a.counted.map(key))
    const order = waveOf(a, () => a.counted.map((p) => probeSpot(d, p[0])), d.images.probe.centre)
    const first = easeOut(beat(t, DRAW[0], DRAW[1]))
    const lines: Array<[number, number, number, number, number]> = []
    const chance: Array<[number, number, number, number, number]> = []
    const ringList: Array<[number, number, number, number]> = []
    const dotList: Array<[number, number, number, number]> = []
    const add = (p: [number, number, number, number], alpha: number, grow: number) => {
      const [sx, sy] = newPoint(m, ...probeSpot(d, p[0]))
      const [ex, ey] = storedPoint(m, ...storedSpot(d, p[1]))
      if (p[2]) {
        const shut = easeInOut(clamp((grow - 0.55) / 0.45))
        const reach = easeOut(clamp(grow / 0.55))
        if (shut < 1) lines.push([sx, sy, sx + (ex - sx) * reach * (1 - shut), sy + (ey - sy) * reach * (1 - shut), alpha * 0.85])
        if (shut > 0) {
          ringList.push([ex, ey, 3.2 * shut, alpha * shut])
          if (p[3]) dotList.push([ex, ey, 1.25 * shut, alpha * shut])
        }
      } else chance.push([sx, sy, sx + (ex - sx) * easeOut(clamp(grow)), sy + (ey - sy) * easeOut(clamp(grow)), alpha * 0.6])
    }
    // the first state draws as a wave; afterwards a pair that stays stays, one that leaves fades, a new one grows in
    a.counted.forEach((p, i) => {
      const grow = t < RUN[0] ? clamp(first * 1.6 - order[i]! * 0.6) : 1
      if (grow <= 0) return
      add(p, inB.has(key(p)) ? 1 : 1 - k, grow)
    })
    if (k > 0) b.counted.forEach((p) => {
      if (!inA.has(key(p))) add(p, 1, k)
    })
    strokes(stage, chance, stage.c.ink2, 1)
    strokes(stage, lines, stage.c.mark, 1.25)
    rings(stage, ringList, stage.c.mark)
    dots(stage, dotList, stage.c.mark)
    // the figures under the meeting: the state's round, the pairs it counts and how many are the same spot of skin
    // each value crosses from one state's to the next's, the words after the count following its width
    const fa = easeOut(beat(t, DRAW[0], DRAW[0] + 500))
    const y = m.L.y + m.L.s + 50
    const x = m.R.x
    const share = crossing(k)
    const same = a.score === b.score
    const wa = stage.figure(a.score, x, y, 30, stage.c.ink, same ? fa : fa * (1 - share))
    const wb = same ? wa : stage.figure(b.score, x, y, 30, stage.c.ink, fa * share)
    stage.text(c.labels.counted, x + wa + (wb - wa) * share + 10, y - 2, 13, 400, stage.c.ink2, fa)
    stage.ring(x + 5, y + 20, 4, stage.c.mark, 1.6, fa)
    const locale = stage.words.locale
    const spot = (s: PoreProgress) => c.labels.sameSpot(s.same_spot.toLocaleString(locale), s.pore_pairs.toLocaleString(locale))
    swapped(spot(a), spot(b), k, (text, part) => stage.text(text, x + 16, y + 24, 12, 600, stage.c.markText, fa * part))
    const name = (s: PoreProgress) => s.state === 'trained' ? c.labels.kept : s.state === '0' ? c.labels.start : c.labels.round(Number(s.state).toLocaleString(locale))
    swapped(name(a), name(b), k, (text, part) => stage.text(text, m.R.x + m.R.s, y - 2, 14, 400, stage.c.ink, fa * part, 'right'))
    return {}
  }),
}
