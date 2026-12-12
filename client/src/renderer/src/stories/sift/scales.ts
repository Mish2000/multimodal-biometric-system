// H78, scene 2 of both SIFT stories: spots at every size. The stored print takes the stage alone; SIFT blurs it step by
// step (one blur at the middle of each octave of its scales, computed by the builder) and the spots each blur makes
// stand out light up at their own size, as a wave outward from the print's centre; then the print is sharp again with
// every spot found (the engine's template). The ladder beside it counts the spots each blur found.
import { beat, clamp, easeInOut, easeOut, lerp } from '../motion'
import type { Scene, SceneContext } from '../scene'
import type { Plate, Stage } from '../stage'
import { layout, single } from './layout'

/** The plates hold still while the first scene's words fade away (story.ts's CHANGE), then move. */
const ENTER = [360, 1160] as const
const SWEEP = 1460
const STEP = 760
const LEVELS = 8
const SWEEP_END = SWEEP + LEVELS * STEP
const SHARP = [SWEEP_END, SWEEP_END + 900] as const
/** The share of each step in which its blur crosses into the next one's. */
const CROSS = 0.3

/** How strongly the print is drawn while the spots lead, so that even the finest of them read. */
export const QUIET = 0.62

/** How far the sweep has come at `t`: -1 before it, then one unit per blur. */
const sweepAt = (t: number): number => clamp((t - SWEEP) / STEP, -1, LEVELS)

/**
 * Every spot of the stored print, each lit at its size once the sweep has reached its octave (a wave outward from the
 * print's centre), at `level` of its full strength: the scales scene's spots, and the direction scene's as it lets them
 * go. `skip` leaves one spot out (the one the next scene follows). Spots are batched by their strength, in fine steps so
 * that the waves do not visibly step.
 */
export function drawSpots(stage: Stage, c: SceneContext, P: Plate, at: number, sharp: number, level = 1, skip = -1): void {
  const g = stage.g
  if (g === null || at < 0 || level <= 0) return
  const [cx, cy] = c.data.images.reference.centre
  const buckets = new Map<string, { big: boolean; alpha: number; dots: Path2D; rings: Path2D }>()
  c.data.keypoints.forEach(([x, y, size, octave], index) => {
    if (index === skip) return
    const appear = clamp((at - (octave + 1)) * 2.2 - Math.hypot(x - cx, y - cy) / 520)
    if (appear <= 0) return
    const big = size > 12
    const alpha = (big ? 0.95 : stage.dark ? 0.72 : 0.62) * (big ? 1 : lerp(1, 0.8, sharp)) * (Math.round(appear * 20) / 20) * level
    if (alpha <= 0.004) return
    const key = `${big ? 1 : 0}|${alpha.toFixed(3)}`
    let bucket = buckets.get(key)
    if (!bucket) buckets.set(key, bucket = { big, alpha, dots: new Path2D(), rings: new Path2D() })
    const r = Math.max(1.1, (size / 2) * P.k)
    const px = P.x + x * P.k
    const py = P.y + y * P.k
    if (r < 1.6 && !big) {
      bucket.dots.moveTo(px + r, py)
      bucket.dots.arc(px, py, r, 0, Math.PI * 2)
    } else {
      bucket.rings.moveTo(px + r, py)
      bucket.rings.arc(px, py, r, 0, Math.PI * 2)
    }
  })
  g.save()
  for (const bucket of buckets.values()) {
    g.globalAlpha = bucket.alpha * stage.alpha
    g.fillStyle = stage.c.mark
    g.fill(bucket.dots)
    g.strokeStyle = stage.c.mark
    g.lineWidth = bucket.big ? 1.7 : 1
    g.stroke(bucket.rings)
  }
  g.restore()
}

export const scales: Scene = {
  id: 'scales',
  duration: SHARP[1] + 1700,
  beats: [ENTER[1], SWEEP + 3 * STEP, SWEEP_END, SHARP[1], SHARP[1] + 1700],
  keys: [[0, SWEEP + 0.6 * STEP], [SWEEP + STEP, SWEEP + 2.6 * STEP], [SWEEP + 3 * STEP, SWEEP + 3.6 * STEP], [SWEEP_END, SHARP[1] + 600]],
  draw: (stage, t, c) => {
    const L = layout(c.W, c.H)
    const S = single(c.W, c.H)
    // from the two plates of the first scene: the stored print moves to the stage's middle and grows; the new capture
    // steps aside
    const enter = easeInOut(beat(t, ENTER[0], ENTER[1]))
    if (enter < 1) stage.printOn('probe', { x: L.x1 - 24 * enter, y: L.y, s: L.s, k: L.k }, 1 - enter)
    const s = lerp(L.s, S.s, enter)
    const P: Plate = { x: lerp(L.x2, S.x, enter), y: lerp(L.y, S.y, enter), s, k: s / 1000 }
    const levels = c.data.detection
    const at = sweepAt(t)
    const sharp = easeInOut(beat(t, SHARP[0], SHARP[1]))
    // the print quietens while the spots lead, so that even the finest of them read
    const strength = 1 - (1 - QUIET) * easeInOut(beat(t, SWEEP - 400, SWEEP + 200))
    stage.printOn('reference', P, 1, strength)
    const level = Math.min(LEVELS - 1, Math.floor(Math.max(0, at)))
    const into = at >= 0 && level + 1 < LEVELS ? easeInOut(clamp((at - level - (1 - CROSS)) / CROSS)) : 0
    if (at > -1) {
      // the blur of the current octave, crossing into the next one's: the two weights make the mix exact, so the image
      // does not jump when one blur gives way to the next (a, then b over it, leave the print showing through by 1 - s)
      const shown = Math.min(1, at + 1) * (1 - sharp) * strength
      const a = into > 0 ? (shown * (1 - into)) / (1 - shown * into) : shown
      stage.picture(`blur${level}`, P.x, P.y, P.s, P.s, a)
      if (into > 0) stage.picture(`blur${level + 1}`, P.x, P.y, P.s, P.s, shown * into)
    }
    // every spot of its octave lights at its size as the wave passes it; the few large ones stay bold
    drawSpots(stage, c, P, at, sharp)
    // the ladder: each blur as a small plate, and the spots it found once it has been reached; the outline of the
    // current blur slides down the ladder as one blur gives way to the next, and goes as the print sharpens
    const ladder = easeOut(beat(t, ENTER[1] - 200, SWEEP))
    const th = Math.min(52, (P.s - 60) / LEVELS - 8)
    const lx = S.x + S.s + 56
    const ly = S.y + (S.s - (th * LEVELS + 8 * (LEVELS - 1))) / 2
    stage.text(c.labels.blur, lx, ly - 14, 12, 600, stage.c.ink2, ladder)
    for (let i = 0; i < LEVELS; i += 1) {
      const n = c.data.per_octave[String(levels[i]!.octave)] ?? 0
      const yy = ly + i * (th + 8)
      const reached = easeInOut(clamp((at - i + 0.3) / 0.3))
      stage.plate(lx + 6, yy + 6, th - 12, ladder * lerp(0.4, 1, reached), th - 12)
      stage.picture(`blur${i}`, lx + 2, yy + 2, th - 4, th - 4, ladder * lerp(0.35, 1, reached))
      if (at >= i) stage.figure(n, lx + th + 16, yy + th / 2 + 6, 17, stage.c.ink, ladder * easeOut(beat(at, i, i + 0.4)))
    }
    const outline = ladder * Math.min(1, Math.max(0, at + 1)) * (1 - easeOut(beat(t, SHARP[0], SHARP[0] + 400)))
    if (outline > 0) {
      const oy = ly + (level + into) * (th + 8)
      stage.outline({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, { x: lx - 3, y: oy - 3, s: th + 6, k: (th + 6) / 1000 }, stage.c.ink, outline, null, 1.5)
    }
    if (sharp > 0) {
      const fx = lx + th + 110
      stage.figure(c.data.keypoints.length, fx, S.y + S.s / 2 + 10, 44, stage.c.ink, sharp)
      stage.text(c.labels.spots, fx, S.y + S.s / 2 + 32, 13, 600, stage.c.ink2, sharp)
    }
    return {}
  },
}

/** The sweep's state at the scene's last frame (every spot lit, the print sharp but quiet): where the next scene starts. */
export const SCALES_END = { at: LEVELS, sharp: 1 } as const
