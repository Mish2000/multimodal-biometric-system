// H78, the SIFT story's scene 7: SIFT + geometry keeps only the pairs that agree on one turn and one shift. The scene is
// a function of its time: every frame is computed from the data file (tools/method-stories/sift.py) and the stage's
// size, so a pause freezes it, a seek lands anywhere and a check can draw any moment.
//
// What moves explains the method. Each new spot reaches for its look-alike; the stored spots answer with a pulse back
// along the lines chosen both ways, and a reach nobody answers is let go at its stored end and falls. The plates meet,
// and RANSAC's trials pick two pairs at a
// time: the plate takes the pose that makes those two meet exactly, and the pairs that agree with it light up, slowly
// at first and then quicker, as a search (trials drawn with a fixed seed). It goes back to the best pose, refines it
// into the engine's own and lands; a front runs out from the print's centre and closes each agreeing pair into a ring,
// counted as it closes, while the other pairs snap. Then the plates part and the kept pairs stay as the 1:1 result's
// threads. The new capture is drawn in the second ink, as ridges are (H22), so that the mark stays with what the method
// found and keeps.
import { apply, beat, clamp, easeInOut, easeOut, fromMatrix, IDENTITY, lerp, mix, similarity, waveOrder, type Pose } from '../motion'
import type { SiftStory, Trial } from '../types'
import type { Layout } from './layout'

/** The trials' slots in milliseconds: two slow enough to learn what a trial does, the best one held, then quicker and
 * quicker, as a search that keeps trying (an even pace read as a metronome). */
const SLOTS = [1000, 760, 1200, 480, 400, 340, 290, 250, 220, 200, 180, 170]
/** Within a slot: two pairs are picked, the plate takes the pose they set, the pairs that agree light up, and it holds. */
const PICK = 0.24
const GLIDE = 0.34
const LIGHT = 0.14

const FORWARD = [400, 1000] as const
const LINE = 420
const ANSWER = [1400, 1900] as const
const ANSWER_MS = 400
/** Once every answer has come back, the reaches nobody answered are let go at their stored end together, outward from
 * the stored print's centre within this window, and fall. */
const DROP = [ANSWER[1] + ANSWER_MS, ANSWER[1] + ANSWER_MS + 200] as const
const DROP_MS = 560
const DROP_TURN = (26 * Math.PI) / 180
const MEET = [3250, 4000] as const
const TRIALS = 4150
const STARTS = SLOTS.map((_, n) => TRIALS + SLOTS.slice(0, n).reduce((sum, slot) => sum + slot, 0))
const TRIALS_END = TRIALS + SLOTS.reduce((sum, slot) => sum + slot, 0)
const BEST = [TRIALS_END, TRIALS_END + 600] as const
const LAND = [BEST[1] + 150, BEST[1] + 600] as const
const WAVE = [LAND[1], LAND[1] + 1300] as const
const RING_MS = 260
const PULSE_MS = 420
const SNAP_MS = 380
const PART = [WAVE[1] + 1700, WAVE[1] + 3100] as const
const MUTUAL_DONE = DROP[1] + DROP_MS
/** The last unanswered line counts as gone half-way through its fall: the funnel then reads "chose each other". */
const CHOSEN = DROP[1] + 0.5 * DROP_MS

export const SCENE7 = {
  forward: FORWARD, answer: ANSWER, drop: DROP, mutualDone: MUTUAL_DONE, meet: MEET, trials: STARTS, slots: SLOTS,
  trialsEnd: TRIALS_END, best: BEST, land: LAND, wave: WAVE, part: PART, total: PART[1] + 2400,
} as const
/** Where a press completes the current beat (H22: a press plays out whatever is left). */
export const BEATS7 = [400, FORWARD[1] + LINE, MUTUAL_DONE, MEET[1], TRIALS_END, LAND[1], WAVE[1] + PULSE_MS, PART[1], SCENE7.total]
/** Reduced motion: the scene told in key moments (from this clock time, show this frame), changed by fades. */
export const KEYS7: Array<[number, number]> = [
  [0, CHOSEN + 400],
  [MEET[0], STARTS[0]! + 0.9 * SLOTS[0]!],
  [STARTS[2]!, STARTS[2]! + 0.9 * SLOTS[2]!],
  [TRIALS_END, LAND[0] - 10],
  [LAND[0], WAVE[1] + 600],
  [PART[0], PART[1]],
]

export { layout, type Layout } from './layout'

export type LineRole = 'candidate' | 'answer' | 'agree' | 'emphasis' | 'thread'
/** A line from (x1, y1) to (x2, y2), drawn from `from` to `grow` of its length (0 to 1), or with a gap opening in its
 * middle as it snaps. */
export interface FrameLine { x1: number; y1: number; x2: number; y2: number; role: LineRole; alpha: number; width: number; grow: number; gap: number; from?: number }
export interface PlateState { x: number; y: number; s: number; alpha: number }
export interface Bar { value: number; grow: number; state: 'best' | 'current' | 'past' }
export interface Frame {
  W: number
  H: number
  reference: PlateState
  /** The new capture on its own plate, in ink. */
  probe: PlateState | null
  /** The new capture in the second ink over the stored one, placed by `pose` (native pixels of the stored plate). It is
   * clipped to the stored plate while the trials place it anywhere, and its edge fades as it lands; as the plates part
   * the clip widens toward the new capture's plate by `span`, so nothing of it appears below or above the plates. */
  overlay: { pose: Pose; alpha: number; lift: number; clip: boolean; span: number; edge: number } | null
  /** How strongly the prints are drawn: dimmed while the lines and the trials hold the eye, whole once the plate lands. */
  contrast: number
  /** The best pose so far, as a dashed outline (an illustration: the pose itself is computed); `was` is the one it
   * replaces, crossing out as the new leader's crosses in. */
  best: { pose: Pose; alpha: number; was: { pose: Pose; alpha: number } | null } | null
  /** Lines are clipped to the stored plate while the two lie on each other. */
  clip: boolean
  lines: FrameLine[]
  rings: Array<{ x: number; y: number; r: number; alpha: number; pulse: number }>
  dots: Array<{ x: number; y: number; alpha: number }>
  /** The two pairs that set a trial's pose, at both of their ends: under that pose each pair's ends meet exactly. */
  pins: Array<{ x: number; y: number; alpha: number }>
  /** The lock's front, growing from the stored print's centre (an illustration of the order in which pairs close). */
  front: { x: number; y: number; r: number; alpha: number } | null
  /** Inside this circle the prints are drawn whole while the rest is still dimmed: the lock spreading with its front. */
  reveal: { x: number; y: number; r: number } | null
  /** The look-alike lines on the stage, counted as they arrive and as they withdraw; `chosen` turns the label from
   * "look-alikes" to "chose each other" (0 to 1). */
  funnel: { x: number; y: number; value: number; chosen: number; alpha: number } | null
  /** `agreeAlpha` fades the figure in the first time it shows (before the first trial's pairs light, there is none). */
  readout: { x: number; y: number; trial: number; agree: number | null; agreeAlpha: number; best: number; bars: Bar[]; alpha: number } | null
  note: { x: number; y: number; alpha: number } | null
  /** Kept pairs closed so far, each counted as it closes, and how much the count's block shows. */
  count: number
  countAlpha: number
}

const trialPose = (trial: Trial): Pose => similarity(trial.scale, trial.rotation, trial.shift[0], trial.shift[1])

/** Where on its curve a growth of `duration` stands once it is drawn to 98% (it counts then, as the 1:1 threads do). */
const AT98 = (() => {
  for (let x = 0; x <= 1; x += 0.005) if (easeOut(x) >= 0.98) return x
  return 1
})()

/** The lock's front runs out from the print's centre and slows as it nears the edge, gently enough for the eye to follow
 * it (H22's arriving curve put nearly every ring in its first quarter): its radius at `u` of its run, and the point of
 * its run at which it reaches a radius `y` (both 0 to 1). */
const frontAt = (u: number): number => 1 - (1 - u) * (1 - u)
const reachedAt = (y: number): number => 1 - Math.sqrt(Math.max(0, 1 - y))

/** How many of the sorted `times` have passed by `t`. */
function passed(times: Float32Array, t: number): number {
  let low = 0
  let high = times.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (times[middle]! <= t) low = middle + 1
    else high = middle
  }
  return low
}

interface Prepared {
  /** Each look-alike line's start, outward from the new capture's centre. */
  forwardAt: Float32Array
  /** When the answers' front, outward from the stored print's centre, reaches each line's stored spot, and when a line
   * nobody answered is let go there. */
  answerAt: Float32Array
  dropAt: Float32Array
  /** When each line counts as arrived, and when each unanswered one has gone (both sorted). */
  arrived: Float32Array
  gone: Float32Array
  /** When the lock's front reaches each mutual pair's stored spot, and the kept pairs' times (sorted). */
  waveAt: Float32Array
  keptAt: Float32Array
  centre: [number, number]
  reach: number
  trials: Trial[]
  poses: Pose[]
  agree: Uint8Array[]
  best: number
  model: Pose
}
const prepared = new WeakMap<SiftStory['geometry']['same'], Prepared>()

/** What a frame needs that does not change with time: the waves' orders, the counts' times, and which pairs agree with
 * each trial pose (within the engine's own 20 px). */
function prepare(data: SiftStory): Prepared {
  const g = data.geometry.same
  const known = prepared.get(g)
  if (known) return known
  const [pcx, pcy] = data.images.probe.centre
  const centre = data.images.reference.centre
  const forwardOrder = waveOrder(g.forward.map((row) => [row[0], row[1]] as const), pcx, pcy)
  const answerOrder = waveOrder(g.forward.map((row) => [row[2], row[3]] as const), centre[0], centre[1])
  const forwardAt = Float32Array.from(forwardOrder, (order) => lerp(FORWARD[0], FORWARD[1], order))
  const answerAt = Float32Array.from(answerOrder, (order) => lerp(ANSWER[0], ANSWER[1], order))
  const dropAt = Float32Array.from(answerOrder, (order) => lerp(DROP[0], DROP[1], order))
  const arrived = Float32Array.from(forwardAt, (at) => at + AT98 * LINE).sort()
  const gone = Float32Array.from(g.forward.flatMap((row, index) => (row[4] === 0 ? [] : [dropAt[index]! + (row[4] === 1 ? 0.5 * DROP_MS : 150)]))).sort()
  let reach = 1
  for (const [, , rx, ry] of g.mutual) reach = Math.max(reach, Math.hypot(rx - centre[0], ry - centre[1]))
  const waveAt = Float32Array.from(g.mutual, ([, , rx, ry]) => WAVE[0] + (WAVE[1] - WAVE[0]) * reachedAt(Math.hypot(rx - centre[0], ry - centre[1]) / reach))
  const keptAt = Float32Array.from(g.mutual.flatMap((_, index) => (g.kept[index] ? [waveAt[index]!] : []))).sort()
  const trials = (g.trials ?? []).slice(0, SLOTS.length)
  const poses = trials.map(trialPose)
  const tolerance = data.geometry.tolerance
  const agree = poses.map((pose) => Uint8Array.from(g.mutual, ([px, py, rx, ry]) => {
    const [x, y] = apply(pose, px, py)
    return Math.hypot(x - rx, y - ry) <= tolerance ? 1 : 0
  }))
  let best = 0
  trials.forEach((trial, index) => {
    if (trial.agree > trials[best]!.agree) best = index
  })
  const result = { forwardAt, answerAt, dropAt, arrived, gone, waveAt, keptAt, centre, reach, trials, poses, agree, best,
    model: g.model ? fromMatrix(g.model) : IDENTITY }
  prepared.set(g, result)
  return result
}

/** The trial whose slot holds `t`, how far into it, and its length; past the trials shown, the last one, complete. */
function slotAt(t: number, shown: number): { n: number; u: number; d: number } | null {
  if (shown === 0 || t < TRIALS || t >= TRIALS_END) return null
  let n = SLOTS.length - 1
  while (n > 0 && t < STARTS[n]!) n -= 1
  if (n >= shown) return { n: shown - 1, u: SLOTS[shown - 1]!, d: SLOTS[shown - 1]! }
  return { n, u: t - STARTS[n]!, d: SLOTS[n]! }
}

/** When trial `n` lights the pairs that agree with it. */
const litFrom = (n: number) => STARTS[n]! + (PICK + GLIDE) * SLOTS[n]!
/** The quickest fades of the quickest trials: below these a pick or a light would pop in a frame or two. */
const PICK_MS = 60
const LIGHT_MS = 60
const UNLIGHT_MS = 50

export function frame7(t: number, data: SiftStory, L: Layout, dark: boolean): Frame {
  const g = data.geometry.same
  const p = prepare(data)
  const shown = p.trials.length
  const meet = easeInOut(beat(t, MEET[0], MEET[1]))
  const part = easeInOut(beat(t, PART[0], PART[1]))
  const land = easeOut(beat(t, LAND[0], LAND[1]))
  const together = meet * (1 - part)
  const R = { x: lerp(L.x2, L.xo, together), y: L.y, s: L.s }
  const P = { x: lerp(L.x1, L.xo, together), y: L.y, s: L.s }
  const own = similarity(1, 0, (P.x - R.x) / L.k, 0)
  const slot = slotAt(t, shown)
  const bestPose = shown > 0 ? p.poses[p.best]! : p.model

  // the new capture's pose: its own place until the trials; each trial's pose, reached from the one before as the two
  // pairs pull it in; back to the best one; refined into the engine's and landed; then its own place again
  let pose: Pose
  if (t < TRIALS || shown === 0) pose = t < LAND[0] ? own : mix(own, p.model, land)
  else if (slot !== null) {
    const from = slot.n === 0 ? IDENTITY : p.poses[slot.n - 1]!
    pose = mix(from, p.poses[slot.n]!, easeOut(clamp((slot.u - PICK * slot.d) / (GLIDE * slot.d))))
  } else if (t < LAND[0]) pose = mix(p.poses[shown - 1]!, bestPose, easeInOut(beat(t, BEST[0], BEST[1])))
  else pose = mix(bestPose, p.model, land)
  if (part > 0) pose = mix(p.model, own, part)
  const lift = t < TRIALS ? meet : 1 - land
  // the prints are dimmed while the lines and the trials hold the eye; once the plate has landed they come back whole
  // inside the lock's front as it spreads (the reveal below), and everywhere as it ends
  const whole = easeOut(beat(t, WAVE[1] - 150, WAVE[1] + 250))
  const contrast = 1 - 0.4 * easeInOut(beat(t, FORWARD[0], FORWARD[0] + 600)) * (1 - whole)

  const faint = dark ? 0.36 : 0.3
  const searching = dark ? 0.2 : 0.15
  const toR = (x: number, y: number): [number, number] => [R.x + x * L.k, R.y + y * L.k]
  const placed = (x: number, y: number) => {
    const [a, b] = apply(pose, x, y)
    return toR(a, b)
  }
  const lines: FrameLine[] = []
  const rings: Frame['rings'] = []
  const dots: Frame['dots'] = []
  const pins: Frame['pins'] = []

  // which trial's agreeing pairs are lit, and how much: the current trial's once its pose is reached; the previous
  // one's while the next two pairs are being picked; the best one's as the plate comes back to it
  let lit: { set: Uint8Array; alpha: number } | null = null
  if (slot !== null) {
    const from = (PICK + GLIDE) * slot.d
    if (slot.u >= from) lit = { set: p.agree[slot.n]!, alpha: easeOut(clamp((slot.u - from) / Math.max(LIGHT_MS, LIGHT * slot.d))) }
    else if (slot.n > 0) {
      const fading = 1 - clamp((slot.u - PICK * slot.d) / Math.max(UNLIGHT_MS, 0.25 * GLIDE * slot.d))
      if (fading > 0) lit = { set: p.agree[slot.n - 1]!, alpha: fading }
    }
  } else if (shown > 0 && t >= TRIALS_END && t < PART[0]) {
    if (t < BEST[0] + 120) lit = { set: p.agree[shown - 1]!, alpha: 1 - beat(t, BEST[0], BEST[0] + 120) }
    else if (t >= BEST[1] - 250) lit = { set: p.agree[p.best]!, alpha: easeOut(beat(t, BEST[1] - 250, BEST[1])) }
  }
  const picked = slot !== null ? p.trials[slot.n]!.pairs : null
  const pick = slot !== null ? easeOut(clamp(slot.u / Math.max(PICK_MS, 0.5 * PICK * slot.d))) : 0

  if (t < MEET[0]) {
    // look-alikes at the 0.8 ratio reach from each new spot, outward from the new capture's centre. The stored spots
    // answer: a pulse runs back along each line chosen both ways, outward from the stored print's centre, and the line
    // holds a little firmer; a reach nobody answers is let go at its stored end and falls away (a place already taken
    // by a more distinctive pair simply fades: most of those are the same two spots twice)
    const held = faint + (dark ? 0.12 : 0.1)
    g.forward.forEach(([px, py, rx, ry, fate], index) => {
      const grow = easeOut(beat(t, p.forwardAt[index]!, p.forwardAt[index]! + LINE))
      if (grow <= 0) return
      const x1 = P.x + px * L.k
      const y1 = P.y + py * L.k
      const [x2, y2] = toR(rx, ry)
      const answered = p.answerAt[index]!
      if (fate === 0) {
        const run = beat(t, answered, answered + ANSWER_MS)
        lines.push({ x1, y1, x2, y2, role: 'candidate', alpha: lerp(faint, held, run), width: 0.8, grow, gap: 0 })
        if (run > 0 && run < 1) {
          // the answer, a short pulse from the stored spot back to the new one
          const head = 1 - easeInOut(run)
          const glow = Math.min(1, run / 0.15, (1 - run) / 0.2)
          lines.push({ x1, y1, x2, y2, role: 'answer', alpha: (dark ? 0.7 : 0.85) * glow, width: 1.5, from: head, grow: Math.min(1, head + 0.14), gap: 0 })
        }
        return
      }
      const start = p.dropAt[index]!
      if (fate === 2) {
        const away = easeOut(beat(t, start, start + 300))
        if (away < 1) lines.push({ x1, y1, x2, y2, role: 'candidate', alpha: faint * (1 - away), width: 0.8, grow, gap: 0 })
        return
      }
      const fall = beat(t, start, start + DROP_MS)
      if (fall >= 1) return
      // let go at the stored end, the line brightens for an instant, swings down from the new spot that still holds
      // it, and fades as it falls
      const released = dark ? 0.62 : 0.5
      const alpha = fall <= 0 ? faint : fall < 0.12 ? lerp(faint, released, fall / 0.12) : released * (1 - easeInOut((fall - 0.12) / 0.88))
      const turn = (x2 >= x1 ? 1 : -1) * DROP_TURN * easeInOut(fall)
      const dx = x2 - x1
      const dy = y2 - y1
      lines.push({ x1, y1, x2: x1 + dx * Math.cos(turn) - dy * Math.sin(turn), y2: y1 + dx * Math.sin(turn) + dy * Math.cos(turn),
        role: 'candidate', alpha, width: fall > 0 ? 0.9 : 0.8, grow, gap: 0 })
    })
  } else if (part === 0) {
    const tense = t >= LAND[0] ? easeOut(beat(t, LAND[0], LAND[1])) : 0
    g.mutual.forEach(([px, py, rx, ry], index) => {
      const [x1, y1] = placed(px, py)
      const [x2, y2] = toR(rx, ry)
      if (t < TRIALS) {
        // the plates meet, and the pairs chosen both ways quieten for the search
        lines.push({ x1, y1, x2, y2, role: 'candidate', alpha: lerp(faint + (dark ? 0.12 : 0.1), searching, meet), width: lerp(0.8, 0.7, meet), grow: 1, gap: 0 })
        return
      }
      const agrees = lit !== null && lit.set[index] === 1
      if (picked !== null && (picked[0] === index || picked[1] === index)) {
        // the two pairs that set this trial's pose: drawn from both ends, they meet as the plate takes it
        lines.push({ x1, y1, x2, y2, role: 'emphasis', alpha: pick, width: 2, grow: 1, gap: 0 })
        pins.push({ x: x1, y: y1, alpha: pick }, { x: x2, y: y2, alpha: pick })
        if (agrees) dots.push({ x: x2, y: y2, alpha: 0.95 * lit!.alpha })
        return
      }
      // as the plate lands, the pairs it does not fit are drawn taut, and the agreeing ones wait, quieter, for the front
      const taut = lerp(searching, dark ? 0.42 : 0.34, tense)
      if (t >= WAVE[0]) {
        const reached = p.waveAt[index]!
        if (g.kept[index]) {
          if (t >= reached) {
            // the pair closes into a ring as the front passes it, and is counted then
            rings.push({ x: x2, y: y2, r: lerp(2.6, 4.6, easeOut(beat(t, reached, reached + RING_MS))), alpha: 1, pulse: beat(t, reached, reached + PULSE_MS) })
            return
          }
        } else if (t >= reached) {
          // a pair the pose does not fit snaps in its middle, and its halves fall back to their spots
          const snap = easeOut(beat(t, reached, reached + SNAP_MS))
          if (snap < 1) lines.push({ x1, y1, x2, y2, role: 'candidate', alpha: taut * (1 - 0.6 * snap), width: 0.8, grow: 1, gap: snap })
          return
        }
      }
      if (agrees) {
        const waiting = 0.95 * lit!.alpha * (1 - 0.5 * tense)
        lines.push({ x1, y1, x2, y2, role: 'agree', alpha: waiting, width: 1.3, grow: 1, gap: 0 })
        dots.push({ x: x2, y: y2, alpha: waiting })
        return
      }
      lines.push({ x1, y1, x2, y2, role: 'candidate', alpha: taut, width: lerp(0.7, 0.8, tense), grow: 1, gap: 0 })
    })
  } else {
    // parting: the kept pairs stretch into threads between the two plates, as on the 1:1 result
    g.mutual.forEach(([px, py, rx, ry], index) => {
      if (!g.kept[index]) return
      const [x1, y1] = placed(px, py)
      const [x2, y2] = toR(rx, ry)
      lines.push({ x1, y1, x2, y2, role: 'thread', alpha: 0.85 * easeOut(clamp(part / 0.2)), width: 1.2, grow: 1, gap: 0 })
      if (part < 1) rings.push({ x: x2, y: y2, r: 4.6, alpha: 1 - part, pulse: 1 })
    })
  }

  // the count: kept pairs closed by the front so far, rising one ring at a time to the engine's score
  const count = t >= WAVE[1] ? g.score : t >= WAVE[0] ? passed(p.keptAt, t) : 0

  // the funnel: the look-alike lines on the stage, counted as each arrives and as each unanswered one goes
  // (it stays through the meeting and leaves as the search begins, so its last words can be read)
  const funnel = t >= FORWARD[0] && t < TRIALS ? {
    x: L.x1, y: L.y + L.s + 22, value: passed(p.arrived, t) - passed(p.gone, t), chosen: beat(t, CHOSEN, CHOSEN + 360),
    alpha: beat(t, FORWARD[0], FORWARD[0] + 240) * (1 - beat(t, TRIALS - 300, TRIALS)),
  } : null

  // the search's readout, beside the stored plate: the trial, how many pairs agree with it, one bar per trial so far
  let readout: Frame['readout'] = null
  if (shown > 0 && t >= TRIALS && t < LAND[0] + 250) {
    const current = slot !== null ? slot.n : t >= BEST[1] - 250 ? p.best : shown - 1
    let done = 0
    for (let n = 0; n < shown; n += 1) if (t >= litFrom(n)) done = n + 1
    let leader = -1
    for (let n = 0; n < done; n += 1) if (leader < 0 || p.trials[n]!.agree > p.trials[leader]!.agree) leader = n
    const shownAgree = slot !== null ? (t >= litFrom(slot.n) ? slot.n : slot.n - 1) : current
    readout = {
      x: R.x + L.s + 36, y: R.y + 10, trial: current + 1,
      agree: shownAgree >= 0 ? p.trials[shownAgree]!.agree : null,
      agreeAlpha: easeOut(beat(t, litFrom(0), litFrom(0) + 220)),
      best: leader >= 0 ? p.trials[leader]!.agree : 0,
      bars: p.trials.map((trial, n) => ({ value: trial.agree, grow: easeOut(beat(t, litFrom(n), litFrom(n) + 240)),
        state: n === leader ? 'best' as const : n === current ? 'current' as const : 'past' as const })),
      alpha: beat(t, TRIALS, TRIALS + 300) * (1 - beat(t, LAND[0], LAND[0] + 250)),
    }
  }

  // the best pose so far stays as a dashed outline, so the return to it reads; a new leader's outline crosses in as the
  // one before crosses out; it goes as the plate lands
  let best: Frame['best'] = null
  if (shown > 0 && t >= litFrom(0) && t < LAND[1]) {
    let leader = 0
    let before = -1
    let since = litFrom(0)
    for (let n = 1; n < shown; n += 1) {
      if (t >= litFrom(n) && p.trials[n]!.agree > p.trials[leader]!.agree) {
        before = leader
        leader = n
        since = litFrom(n)
      }
    }
    const base = 0.42 * beat(t, litFrom(0), litFrom(0) + 200) * (1 - land)
    const cross = before >= 0 ? easeOut(beat(t, since, since + 240)) : 1
    best = { pose: p.poses[leader]!, alpha: base * cross, was: cross < 1 ? { pose: p.poses[before]!, alpha: base * (1 - cross) } : null }
  }

  const overlayOn = t >= MEET[0] && part < 1
  const clipped = t >= TRIALS && part === 0
  const [cx, cy] = toR(p.centre[0], p.centre[1])
  const radius = p.reach * L.k * frontAt(beat(t, WAVE[0], WAVE[1]))
  const front = t >= WAVE[0] && t < WAVE[1] + 150 ? {
    x: cx, y: cy, r: radius, alpha: 0.6 * (1 - beat(t, WAVE[0] + 300, WAVE[1] + 150)),
  } : null
  const reveal = t >= WAVE[0] && whole < 1 && part === 0 ? { x: cx, y: cy, r: radius + 2 } : null
  const meetLinear = beat(t, MEET[0], MEET[1])
  return {
    W: L.W, H: L.H,
    reference: { ...R, alpha: 1 },
    // the new capture leaves its own plate as it lifts onto the stored one, and comes back to it as they part
    probe: t < MEET[0] ? { ...P, alpha: 1 } : t < TRIALS ? (meetLinear < 1 ? { ...P, alpha: 1 - easeInOut(beat(meetLinear, 0.45, 1)) } : null)
      : part > 0 ? { ...P, alpha: part } : null,
    overlay: overlayOn ? {
      pose, lift, clip: t >= TRIALS, span: part > 0 ? R.x - P.x : 0,
      alpha: 0.7 * (t < TRIALS ? easeInOut(beat(meetLinear, 0.35, 0.9)) : 1) * (1 - part),
      edge: t < TRIALS ? easeInOut(beat(meetLinear, 0.35, 0.9)) : part > 0 ? 0 : 1 - land,
    } : null,
    contrast,
    best,
    clip: clipped,
    lines,
    rings,
    dots,
    pins,
    front,
    reveal,
    funnel,
    readout,
    note: t >= WAVE[0] + 300 && part < 1 ? { x: R.x + L.s + 36, y: R.y + 10, alpha: beat(t, WAVE[0] + 300, WAVE[0] + 700) * (1 - part) } : null,
    count: Math.min(count, g.score),
    countAlpha: beat(t, LAND[0], LAND[0] + 300),
  }
}
