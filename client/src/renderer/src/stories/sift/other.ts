// H78, scene 7 of SIFT + geometry's story: another finger. Its look-alikes chosen both ways are drawn, the plates meet,
// and RANSAC's first five trials (drawn with the fixed seed, as in scene 6) find only two to five pairs that agree;
// the engine's own best pose holds 7 pairs and shrinks the print to 0.80, outside the turns and shifts that keep a
// finger's size (0.8 to 1.25), so nothing is kept and the plates part with a count of 0.
import { apply, beat, clamp, easeInOut, easeOut, fromMatrix, IDENTITY, lerp, mix, similarity, waveOrder, type Pose } from '../motion'
import type { Scene } from '../scene'
import type { Trial } from '../types'
import { drawLines, READOUT_W } from './draw7'
import { layout, plateAt } from './layout'
import type { FrameLine } from './scene7'

const SWAP = [400, 1300] as const
const DRAW = [1400, 2400] as const
const MEET = [2500, 3200] as const
const TRIALS = 3350
const SLOTS = [900, 700, 520, 440, 380]
const STARTS = SLOTS.map((_, n) => TRIALS + SLOTS.slice(0, n).reduce((sum, slot) => sum + slot, 0))
const TRIALS_END = TRIALS + SLOTS.reduce((sum, slot) => sum + slot, 0)
const SETTLE = [TRIALS_END, TRIALS_END + 800] as const
const VERDICT = SETTLE[1] + 700
const PART = [VERDICT + 900, VERDICT + 1800] as const
const PICK = 0.24
const GLIDE = 0.34
const LIGHT = 0.14
/** The quickest fades, as in scene 6 (sift/scene7.ts). */
const PICK_MS = 60
const LIGHT_MS = 60
/** The trials' readout leaves before the best pose's arrives in its place; the last trial's lit pairs go with it. */
const OUT_MS = 260
const trialPose = (trial: Trial): Pose => similarity(trial.scale, trial.rotation, trial.shift[0], trial.shift[1])

export const otherGeometry: Scene = {
  id: 'other-geometry',
  duration: PART[1] + 1400,
  beats: [SWAP[1], DRAW[1], MEET[1], TRIALS_END, SETTLE[1], VERDICT, PART[1], PART[1] + 1400],
  keys: [[0, SWAP[1] + 100], [DRAW[0], DRAW[1] + 100], [MEET[0], STARTS[0]! + 0.9 * SLOTS[0]!], [TRIALS_END, VERDICT + 300], [PART[0], PART[1] + 1400]],
  draw: (stage, t, c) => {
    const L = layout(c.W, c.H)
    const G = c.data.geometry.other
    const rows = G.mutual
    const trials = (G.trials ?? []).slice(0, SLOTS.length)
    const tolerance = c.data.geometry.tolerance
    const centre = c.data.images.other.centre
    const order = waveOrder(rows.map((r) => [r[0], r[1]] as const), centre[0], centre[1])
    const swap = easeInOut(beat(t, SWAP[0], SWAP[1]))
    const meet = easeInOut(beat(t, MEET[0], MEET[1]))
    const part = easeInOut(beat(t, PART[0], PART[1]))
    const settle = easeInOut(beat(t, SETTLE[0], SETTLE[1]))
    const together = meet * (1 - part)
    const R = plateAt(L, lerp(L.x2, L.xo, together))
    const P = plateAt(L, lerp(L.x1, L.xo, together))
    const own = similarity(1, 0, (P.x - R.x) / R.k, 0)
    const model = G.model ? fromMatrix(G.model) : IDENTITY
    let n = -1
    let u = 0
    if (t >= TRIALS && t < TRIALS_END) {
      n = SLOTS.length - 1
      while (n > 0 && t < STARTS[n]!) n -= 1
      u = t - STARTS[n]!
    }
    const slot = n >= 0 ? SLOTS[n]! : 0
    // just after the trials, the last one is still shown, fading
    const after = t >= TRIALS_END ? 1 - easeOut(beat(t, TRIALS_END, TRIALS_END + OUT_MS)) : 0
    const last = SLOTS.length - 1
    let pose: Pose
    if (t < TRIALS) pose = own
    else if (n >= 0) pose = mix(n === 0 ? IDENTITY : trialPose(trials[n - 1]!), trialPose(trials[n]!), easeOut(clamp((u - PICK * slot) / (GLIDE * slot))))
    else pose = mix(trialPose(trials[trials.length - 1]!), model, settle)
    if (part > 0) pose = mix(model, own, part)
    const strength = 1 - 0.4 * easeInOut(beat(t, DRAW[0], DRAW[0] + 600)) * (1 - easeOut(beat(t, PART[0], PART[1])))
    stage.printOn('reference', R, 1, strength)
    // the other finger leaves its plate as it lifts onto the stored one, and fades back onto it as the plates part
    const onPlate = part > 0 ? part : t < MEET[0] ? 1 : 1 - easeInOut(beat(meet, 0.45, 1))
    if (swap < 1) stage.printOn('probe', P, onPlate * (1 - swap), strength)
    stage.printOn('other', P, onPlate * swap, strength)
    const glass = easeInOut(beat(meet, 0.35, 0.9)) * (1 - part)
    const lift = t < TRIALS ? meet : 1 - part
    if (glass > 0) {
      const raised = 0.25 * lift * easeOut(beat(t, TRIALS, TRIALS + 300))
      if (raised > 0.003) stage.outline(pose, R, stage.c.ink2, raised, null, 4, 28)
      stage.placed('other', pose, R, 0.7 * glass, stage.c.ink2, t >= TRIALS && part === 0)
      stage.outline(pose, R, stage.c.ink2, 0.7 * glass, null, 1.25, t >= TRIALS ? 12 : null)
    }
    // which pairs agree with the current trial, once its pose is reached; the two that set it are drawn at both ends;
    // the last trial's fade as the trials end
    const lit = n >= 0 && u >= (PICK + GLIDE) * slot ? trials[n]! : after > 0 ? trials[last]! : null
    const litAlpha = n >= 0 ? (lit ? easeOut(clamp((u - (PICK + GLIDE) * slot) / Math.max(LIGHT_MS, LIGHT * slot))) : 0) : after
    const litPose = lit ? trialPose(lit) : null
    const picked = n >= 0 ? trials[n]!.pairs : after > 0 ? trials[last]!.pairs : null
    const pick = n >= 0 ? easeOut(clamp(u / Math.max(PICK_MS, 0.5 * PICK * slot))) : after
    const draw = beat(t, DRAW[0], DRAW[1])
    const faint = stage.dark ? 0.36 : 0.3
    const searching = stage.dark ? 0.2 : 0.15
    // no pose keeps a pair: the look-alike lines leave as the verdict lands, toward the mist
    const leaving = 1 - easeOut(beat(t, VERDICT - 500, VERDICT + 300))
    const lines: FrameLine[] = []
    const dots: Array<[number, number, number]> = []
    const pins: Array<[number, number, number]> = []
    if (part === 0) {
      rows.forEach(([px, py, rx, ry], i) => {
        const grow = clamp(draw * 1.8 - order[i]! * 0.8)
        if (grow <= 0) return
        const [ax, ay] = t < MEET[0] ? [P.x + px * P.k, P.y + py * P.k] : (() => {
          const [x, y] = apply(pose, px, py)
          return [R.x + x * R.k, R.y + y * R.k]
        })()
        const [bx, by] = [R.x + rx * R.k, R.y + ry * R.k]
        if (picked && (picked[0] === i || picked[1] === i)) {
          lines.push({ x1: ax, y1: ay, x2: bx, y2: by, role: 'emphasis', alpha: pick, width: 2, grow: 1, gap: 0 })
          pins.push([ax, ay, pick], [bx, by, pick])
          return
        }
        if (litPose) {
          const [x, y] = apply(litPose, px, py)
          if (Math.hypot(x - rx, y - ry) <= tolerance) {
            lines.push({ x1: ax, y1: ay, x2: bx, y2: by, role: 'agree', alpha: 0.95 * litAlpha, width: 1.3, grow: 1, gap: 0 })
            dots.push([bx, by, 0.95 * litAlpha])
            return
          }
        }
        lines.push({ x1: ax, y1: ay, x2: bx, y2: by, role: 'candidate', alpha: lerp(faint, searching, meet) * leaving, width: 0.8, grow: t < MEET[0] ? grow : 1, gap: 0 })
      })
    }
    const g = stage.g
    if (g) {
      g.save()
      if (t >= TRIALS) {
        g.beginPath()
        g.roundRect(R.x - 10, R.y - 10, R.s + 20, R.s + 20, 12)
        g.clip()
      }
      drawLines(stage, lines)
      g.restore()
    }
    for (const [x, y, a] of pins) stage.ring(x, y, 5.5, stage.c.ink, 2, a)
    for (const [x, y, a] of dots) stage.dot(x, y, 2.6, stage.c.mark, a)
    // beside the stored plate: the trial and how many pairs agree with it; then the engine's best pose
    const rtl = stage.words.rtl
    const x = R.x + R.s + 36
    const label = (value: string, y: number, size: number, weight: number, a: number) =>
      stage.text(value, rtl ? x + READOUT_W : x, y, size, weight, stage.c.ink2, a, rtl ? 'right' : 'left')
    const readout = n >= 0 ? easeOut(beat(t, TRIALS, TRIALS + 300)) : after
    if (readout > 0) {
      const shownN = n >= 0 ? n : last
      label(c.labels.trial(shownN + 1), R.y + 22, 12, 600, readout)
      const shownTrial = n < 0 || u >= (PICK + GLIDE) * slot ? shownN : shownN - 1
      if (shownTrial >= 0) {
        const first = easeOut(beat(t, STARTS[0]! + (PICK + GLIDE) * SLOTS[0]!, STARTS[0]! + (PICK + GLIDE) * SLOTS[0]! + 220))
        stage.figure(trials[shownTrial]!.agree, rtl ? x + READOUT_W : x, R.y + 66, 40, stage.c.ink, readout * first, rtl ? 'right' : 'left')
        label(c.labels.agree, R.y + 88, 13, 600, readout * first)
      }
    }
    const best = easeOut(beat(t, SETTLE[0] + OUT_MS, SETTLE[0] + OUT_MS + 400)) * (1 - part)
    if (best > 0) {
      label(c.labels.bestPose, R.y + 22, 12, 600, best)
      stage.figure(G.inliers, rtl ? x + READOUT_W : x, R.y + 66, 40, stage.c.ink, best, rtl ? 'right' : 'left')
      label(c.labels.agree, R.y + 88, 13, 600, best)
      stage.text(c.labels.tooSmall, rtl ? x + READOUT_W : x, R.y + 112, 13, 600, stage.c.ink, best, rtl ? 'right' : 'left')
    }
    return { count: { value: G.score, score: G.score, method: 'sift-geometry', label: 'kept', alpha: easeOut(beat(t, VERDICT - 300, VERDICT)),
      decided: t >= VERDICT } }
  },
}
