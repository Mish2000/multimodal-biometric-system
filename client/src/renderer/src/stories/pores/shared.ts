// H78 stage 2: what the scenes of Pore SIFT's and Pore CNN's stories share. The two plates of stage 1 (the new capture
// left, the stored one right, H43) and their meeting: the new capture turns into glass and lies on the stored one by SIFT +
// geometry's computed pose for this very pair, so a pair whose two ends are the same spot of skin closes into a ring
// (stage 1's sign of agreement) and any other pair stays a stretched thread. Many marks are drawn in a few batched paths.
import { apply, beat, clamp, easeInOut, fromMatrix, lerp, mix, similarity, type Pose } from '../motion'
import type { SceneContext } from '../scene'
import type { Plate, Stage } from '../stage'
import type { PoreProgress, PoreStory, XY } from '../types'
import { layout, plateAt, type Layout } from '../sift/layout'

export type Ctx = SceneContext<PoreStory>

/** The print's strength while lines and marks lead (visual-language.md: about 0.6), whole again when a result lands. */
export const QUIET = 0.62

export const poseOf = (d: PoreStory): Pose => fromMatrix(d.pose)

/** The stage's plates at a moment of the meeting: `meet` 0 side by side, 1 the new capture laid on the stored one.
 * `glass` is how far the new capture has turned into glass, `onPlate` how much of it still shows on its own plate. */
export interface Meeting { L: Layout; R: Plate; P: Plate; pose: Pose; glass: number; onPlate: number; meet: number }

export function meeting(c: Ctx, meet: number): Meeting {
  const L = layout(c.W, c.H)
  const R = plateAt(L, lerp(L.x2, L.xo, meet))
  const P = plateAt(L, lerp(L.x1, L.xo, meet))
  const own = similarity(1, 0, (P.x - R.x) / R.k, 0)
  const pose = mix(own, poseOf(c.data), meet)
  return { L, R, P, pose, glass: easeInOut(beat(meet, 0.35, 0.9)), onPlate: 1 - easeInOut(beat(meet, 0.45, 1)), meet }
}

/** Draws the two prints of a meeting: the stored one at `strength` (it stays whatever `a` says: only the new capture or
 * another finger comes and goes), the new capture on its plate and then as glass. */
export function drawMeeting(stage: Stage, m: Meeting, strength: number, newRole: 'probe' | 'other' = 'probe', a = 1): void {
  stage.printOn('reference', m.R, 1, strength)
  if (m.onPlate > 0) stage.printOn(newRole, m.P, a * m.onPlate, strength)
  if (m.glass > 0) {
    stage.placed(newRole, m.pose, m.R, 0.7 * m.glass * a, stage.c.ink2, false)
    stage.outline(m.pose, m.R, stage.c.ink2, 0.5 * m.glass * a)
  }
}

/** Where a point of the new capture is drawn at this moment of the meeting (on its plate, then on the glass). */
export function newPoint(m: Meeting, x: number, y: number): XY {
  if (m.meet <= 0) return [m.P.x + x * m.P.k, m.P.y + y * m.P.k]
  const [px, py] = apply(m.pose, x, y)
  return [m.R.x + px * m.R.k, m.R.y + py * m.R.k]
}

export const storedPoint = (m: Meeting, x: number, y: number): XY => [m.R.x + x * m.R.k, m.R.y + y * m.R.k]

/** How finely the batches round their marks' strength: fine enough that hundreds of overlapping marks fading together
 * never step visibly from one level to the next. */
const LEVELS = 64

/** Lines in batches by strength (rounded to LEVELS), so hundreds of them cost a few dozen strokes. */
export function strokes(stage: Stage, list: Array<[number, number, number, number, number]>, colour: string, width = 1, scale = 1): void {
  const g = stage.g
  if (g === null || list.length === 0) return
  const groups = new Map<number, Path2D>()
  for (const [x1, y1, x2, y2, a] of list) {
    const level = Math.round(clamp(a) * LEVELS) / LEVELS
    if (level <= 0) continue
    let path = groups.get(level)
    if (!path) groups.set(level, path = new Path2D())
    path.moveTo(x1, y1)
    path.lineTo(x2, y2)
  }
  g.save()
  g.strokeStyle = colour
  g.lineWidth = width
  g.lineCap = 'round'
  // a fade of the whole batch multiplies every level at once, so it never steps
  for (const [level, path] of groups) {
    g.globalAlpha = level * stage.alpha * scale
    g.stroke(path)
  }
  g.restore()
}

/** Rings in batches by strength, each on a thin halo of the surface (stage.ring's look), so they read over ridges. */
export function rings(stage: Stage, list: Array<[number, number, number, number]>, colour: string, width = 1.6): void {
  const g = stage.g
  if (g === null || list.length === 0) return
  const groups = new Map<number, Path2D>()
  for (const [x, y, r, a] of list) {
    const level = Math.round(clamp(a) * LEVELS) / LEVELS
    if (level <= 0 || r <= 0.3) continue
    let path = groups.get(level)
    if (!path) groups.set(level, path = new Path2D())
    path.moveTo(x + r, y)
    path.arc(x, y, r, 0, Math.PI * 2)
  }
  g.save()
  for (const [level, path] of groups) {
    g.globalAlpha = 0.85 * level * stage.alpha
    g.strokeStyle = stage.c.surface
    g.lineWidth = width + 2.4
    g.stroke(path)
    g.globalAlpha = level * stage.alpha
    g.strokeStyle = colour
    g.lineWidth = width
    g.stroke(path)
  }
  g.restore()
}

/** Dots in batches by strength. */
export function dots(stage: Stage, list: Array<[number, number, number, number]>, colour: string, scale = 1): void {
  const g = stage.g
  if (g === null || list.length === 0) return
  const groups = new Map<number, Path2D>()
  for (const [x, y, r, a] of list) {
    const level = Math.round(clamp(a) * LEVELS) / LEVELS
    if (level <= 0) continue
    let path = groups.get(level)
    if (!path) groups.set(level, path = new Path2D())
    path.moveTo(x + r, y)
    path.arc(x, y, r, 0, Math.PI * 2)
  }
  g.save()
  g.fillStyle = colour
  for (const [level, path] of groups) {
    g.globalAlpha = level * stage.alpha * scale
    g.fill(path)
  }
  g.restore()
}

/**
 * Pairs of the new capture and the stored print during a meeting: each grows from its new spot toward its stored spot
 * (a wave in `order`), and a pair whose ends are the same spot of skin closes into a ring as the glass lands (a dot in it
 * when both ends are a real pore of the generator); any other pair stays a stretched thread in the second ink.
 * Returns how many pairs have landed (they count) and how many have closed.
 */
export function drawPairs(stage: Stage, m: Meeting, pairs: Array<[number, number, number, number]>, same: boolean[], pore: boolean[] | null,
  grow: (index: number) => number, close: number, a = 1): { landed: number; closed: number } {
  const lines: Array<[number, number, number, number, number]> = []
  const chance: Array<[number, number, number, number, number]> = []
  const ringList: Array<[number, number, number, number]> = []
  const dotList: Array<[number, number, number, number]> = []
  let landed = 0
  let closed = 0
  pairs.forEach(([x1, y1, x2, y2], i) => {
    const k = grow(i)
    if (k <= 0) return
    if (k >= 1) landed += 1
    const [sx, sy] = newPoint(m, x1, y1)
    const [ex, ey] = storedPoint(m, x2, y2)
    if (same[i]) {
      const shut = close * clamp(k)
      if (shut < 1) lines.push([sx, sy, lerp(sx, ex, k * (1 - shut)), lerp(sy, ey, k * (1 - shut)), a * (0.75 + 0.2 * shut)])
      if (shut > 0) {
        ringList.push([ex, ey, 3.2 * shut, a * shut])
        if (pore?.[i]) dotList.push([ex, ey, 1.25 * shut, a * shut])
        if (shut >= 1) closed += 1
      }
    } else chance.push([sx, sy, lerp(sx, ex, k), lerp(sy, ey, k), a * 0.62])
  })
  strokes(stage, chance, stage.c.ink2, 1)
  strokes(stage, lines, stage.c.mark, 1.25)
  rings(stage, ringList, stage.c.mark)
  dots(stage, dotList, stage.c.mark)
  return { landed, closed }
}

/** The order of a wave from the print's centre, 0 to 1, for points given in native pixels of the new capture. */
export function waveFrom(points: XY[], centre: XY): Float32Array {
  const out = new Float32Array(points.length)
  let far = 1
  points.forEach(([x, y], i) => {
    out[i] = Math.hypot(x - centre[0], y - centre[1])
    far = Math.max(far, out[i]!)
  })
  for (let i = 0; i < out.length; i += 1) out[i] = out[i]! / far
  return out
}

/** Where the window of the pore the stories follow sits in the rival scene (the dive hands its view over to it). */
export function followTile(W: number, H: number): { x: number; y: number; s: number } {
  return { x: Math.round(W * 0.04), y: Math.round(H * 0.08), s: Math.round(Math.min(H * 0.36, 190)) }
}

/** Draws a scene's picture fading out by `out` (1 whole, 0 gone): the stage clears before a scene whose picture has nothing
 * of this one's (checks.md: never a dissolve between two unrelated pictures). */
export function fading<T>(stage: Stage, out: number, draw: () => T): T {
  const alpha = stage.alpha
  stage.alpha = alpha * out
  try {
    return draw()
  } finally {
    stage.alpha = alpha
  }
}

const WAVES = new WeakMap<object, Float32Array>()

/** waveFrom, computed once for a data object that never changes (the scenes ask for it every frame, and its arrays
 * would otherwise be garbage sixty times a second). */
export function waveOf(key: object, points: () => XY[], centre: XY): Float32Array {
  let order = WAVES.get(key)
  if (order === undefined) WAVES.set(key, (order = waveFrom(points(), centre)))
  return order
}

/** A window of the story (a 32 px tile) drawn at `size` with a thin frame, its pixels crisp. */
export function tile(stage: Stage, name: string, x: number, y: number, size: number, a = 1, frame: string | null = null): void {
  const g = stage.g
  const image = stage.tint(name, stage.c.ink, stage.c.surface)
  if (g === null || image === null || a <= 0) return
  g.save()
  g.globalAlpha = a * stage.alpha
  g.imageSmoothingEnabled = false
  g.drawImage(image, x, y, size, size)
  g.restore()
  if (frame) {
    g.save()
    g.globalAlpha = a * stage.alpha
    g.strokeStyle = frame
    g.lineWidth = 1.5
    g.strokeRect(x - 0.75, y - 0.75, size + 1.5, size + 1.5)
    g.restore()
  }
}

export const NAMES = { 'pore-sift': 'Pore SIFT', 'learned-pore': 'Pore CNN' } as const

/** How far a value has crossed from one state's to the next's as the change `k` (already eased) goes: over most of it, so
 * a figure never swaps in a few frames. */
export const crossing = (k: number): number => clamp((k - 0.1) / 0.8)

/** Two values in one place while one state becomes the next: the old fades out as the new fades in, around the middle of
 * the change `k` (the change is an illustration; each value is a computed state's). */
export function swapped<T>(a: T, b: T, k: number, draw: (value: T, alpha: number) => void): void {
  if (a === b) {
    draw(b, 1)
    return
  }
  // a crossfade in place: text that rolls by less than a pixel a frame steps from one pixel row to the next
  const s = crossing(k)
  if (s < 1) draw(a, 1 - s)
  if (s > 0) draw(b, s)
}

/** The saved rounds of the repeat the scenes show, each computed (the others are in the data too): enough to see the
 * learning, few enough that each change has time to be seen. */
export const SHOWN_ROUNDS = new Set(['0', '1', '10', '50', '100', '200', '500', '1000', '2000', '3000', '5000', '7000', '9000'])

/** The states the training scenes run through: the repeat's shown rounds from 0, then the model the system uses. */
export function shownStates(d: PoreStory): PoreProgress[] {
  return d.progression.filter((p) => SHOWN_ROUNDS.has(p.state) || p.state === 'trained')
}
