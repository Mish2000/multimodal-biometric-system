// H78, scene 5 of both SIFT stories: which spots pair at all. It opens on the stored print as the descriptions scene left
// it, close up and turned to the spot's direction, and pulls back into the stored print's plate while the new capture
// arrives beside it. Two of the new capture's spots, chosen by the builder's fixed rule, each ask the stored print for
// its two most alike descriptions (the method's own search): the bars under the plates show how different each is, and
// the method's ratio marks how much closer the best must be. A clear winner pairs; a near tie lets both go. OpenCV
// SIFT's scene ends there (its ratio is 0.7); SIFT + geometry's (0.8) goes on to the look-alikes chosen both ways, drawn
// by sift/scene7.ts and ending on the frame its next scene starts from.
import { beat, clamp, easeInOut, easeOut, lerp } from '../motion'
import type { MethodCode, Scene, SceneContext, SiftMethod } from '../scene'
import type { Plate, Stage } from '../stage'
import type { RatioExample } from '../types'
import { camera, diveImage, focusOf, NUMBERS_VEIL } from './dive'
import { layout, plateAt } from './layout'
import { drawMatching, SETTLED } from './lock'

/** The camera's pull-back from the descriptions' close view into the stored plate, and the new capture's arrival. */
const PULL = [300, 1500] as const
const ARRIVE = [1100, 1750] as const
/** When each example asks, and the beats within it. */
const EXAMPLES = [1900, 4700] as const
const ASK = 500
const CANDIDATES = [500, 1100] as const
const JUDGE = [1500, 2200] as const
const LEAVE = [2500, 2900] as const
/** The first example's panel leaves before the second asks (they follow one another, never mixing). */
const PANEL_SWAP = 350
const PANEL_OUT = [7400, 7800] as const
const MUTUAL_FROM = 7800

/** The stored print's close view as the descriptions scene ends, at `k` (0 to 1) of its way back into plate `R`: it
 * turns back, pulls out, and the veil, the octave image's squares and the spot let go. The camera is an illustration;
 * the print is the one shown throughout. */
function pullBack(stage: Stage, c: SceneContext, k: number, R: Plate): void {
  const d = c.data.dive.reference
  const hw = d.descriptor.hist_width * d.crop.to_original
  const V = { x: 0, y: 0, w: Math.round(c.W * 0.6), h: Math.round(c.H * 0.62) }
  const F = focusOf(d)
  const Z = Math.exp(lerp(Math.log((V.h * 0.84) / (4 * hw)), Math.log(R.k), k))
  const view = { x: lerp(V.x, R.x - 10, k), y: lerp(V.y, R.y - 10, k), w: lerp(V.w, R.s + 20, k), h: lerp(V.h, R.s + 20, k) }
  const cam = camera([lerp(V.x + V.w / 2, R.x + F[0] * R.k, k), lerp(V.y + V.h / 2, R.y + F[1] * R.k, k)], Z,
    (-d.angle * Math.PI / 180) * (1 - k), F)
  diveImage(stage, cam, view, 1 - easeOut(clamp(k / 0.4)), 'reference', d, 1, 1, 1 - easeOut(clamp(k / 0.75)))
  const g = stage.g
  if (g !== null && k < 1) {
    g.save()
    g.globalAlpha = NUMBERS_VEIL * (1 - easeInOut(k)) * stage.alpha
    g.fillStyle = stage.c.surface
    g.beginPath()
    g.roundRect(view.x, view.y, view.w, view.h, 12)
    g.fill()
    g.restore()
  }
  stage.dot(...cam.to(d.x, d.y), 3.5, stage.c.mark, 1 - easeOut(clamp(k / 0.35)))
}

/** The two plates with the examples' lines and the panel of descriptions and differences under them. */
export function drawExamples(stage: Stage, t: number, c: SceneContext, method: MethodCode, panelOut: number): void {
  const L = layout(c.W, c.H)
  const P = plateAt(L, L.x1)
  const R = plateAt(L, L.x2)
  const ratio = method === 'opencv-sift' ? c.data.plain.ratio : c.data.geometry.ratio
  const strength = 1 - 0.25 * easeInOut(beat(t, EXAMPLES[0] - 300, EXAMPLES[0] + 200)) * (1 - panelOut)
  const pull = easeInOut(beat(t, PULL[0], PULL[1]))
  if (pull < 1) pullBack(stage, c, pull, R)
  else stage.printOn('reference', R, 1, strength)
  // the new capture arrives beside it, as the two captures arrived in the first scene
  const arrive = easeOut(beat(t, ARRIVE[0], ARRIVE[1]))
  if (arrive > 0) stage.printOn('probe', { ...P, y: P.y + (1 - arrive) * 14 }, arrive, strength)
  stage.text(c.labels.newCapture, P.x, P.y - 18, 12, 600, stage.c.ink2, arrive * (1 - panelOut))
  stage.text(c.labels.stored, R.x, R.y - 18, 12, 600, stage.c.ink2, easeOut(beat(t, PULL[1] - 300, PULL[1] + 200)) * (1 - panelOut))
  let panel: { e: RatioExample; cand: number; judge: number; kept: boolean; alpha: number } | null = null
  for (let n = 0; n < c.data.ratio.examples.length; n += 1) {
    const e = c.data.ratio.examples[n]!
    const t0 = EXAMPLES[n]!
    const ask = easeOut(beat(t, t0, t0 + ASK))
    if (ask <= 0) continue
    const m = e.methods[method as SiftMethod]
    const kept = m.ratio < ratio
    const cand = easeOut(beat(t, t0 + CANDIDATES[0], t0 + CANDIDATES[1]))
    const judge = easeInOut(beat(t, t0 + JUDGE[0], t0 + JUDGE[1]))
    const leave = beat(t, t0 + LEAVE[0], t0 + LEAVE[1])
    const shown = (kept ? 1 : 1 - leave) * (1 - panelOut)
    if (shown <= 0) continue
    const at = (plate: Plate, xy: [number, number]): [number, number] => [plate.x + xy[0] * plate.k, plate.y + xy[1] * plate.k]
    const [px, py] = at(P, e.probe_xy)
    const [nx, ny] = at(R, m.nearest_xy)
    const [sx, sy] = at(R, m.second_xy)
    // the one most alike stays when it is clearly closer; the second goes in any case, and a tie takes both away
    const first = cand * (kept ? 1 : 1 - judge) * shown
    const second = cand * (1 - judge) * shown
    stage.line(px, py, lerp(px, nx, cand), lerp(py, ny, cand), kept && judge > 0 ? stage.c.ink : stage.c.ink2, kept ? lerp(1.4, 2, judge) : 1.3, first)
    stage.line(px, py, lerp(px, sx, cand), lerp(py, sy, cand), stage.c.ink2, 1.3, second * 0.85, [5, 4])
    stage.ring(nx, ny, 8, stage.c.ink, 1.6, first)
    stage.ring(sx, sy, 8, stage.c.ink, 1.6, second)
    stage.ring(px, py, 10, stage.c.mark, 2.2, ask * shown)
    stage.dot(px, py, 3.2, stage.c.mark, ask * shown)
    // the panel follows its example: it arrives as the spot asks, and the first example's leaves before the second asks
    const next = c.data.ratio.examples.length > n + 1 ? EXAMPLES[n + 1]! : Infinity
    const swap = 1 - beat(t, next - PANEL_SWAP, next - 50)
    if ((t < t0 + LEAVE[1] || kept) && swap > 0) panel = { e, cand, judge, kept, alpha: ask * swap * shown }
  }
  if (panel && panel.alpha > 0) {
    // under the plates: the three descriptions, and how different the two candidates are from the new spot's; the
    // method's ratio of the second's difference is the line the first must stay under
    const { e, cand, judge, kept, alpha } = panel
    const m = e.methods[method as SiftMethod]
    const x = P.x + 112
    const y = L.y + L.s + 26
    const w = Math.round(L.s * 0.95) - 112
    const h = 12
    const bx = x + w + 32
    const bw = R.x + L.s - bx - 8
    const rows: Array<[number[], string, number | null]> = [[e.probe_descriptor, c.labels.newCapture, null],
      [m.nearest_descriptor, c.labels.nearest, m.d1], [m.second_descriptor, c.labels.next, m.d2]]
    stage.text(c.labels.difference, bx, y - 6, 12, 600, stage.c.ink2, alpha * cand)
    rows.forEach(([values, name, distance], i) => {
      const yy = y + 2 + i * 26
      stage.text(name, P.x, yy + 10, 12, 600, stage.c.ink2, alpha * (i === 0 ? 1 : cand))
      stage.strip(values, x, yy, w, h, alpha * (i === 0 ? 1 : cand))
      if (distance === null) return
      if (i === 1) {
        // the ratio's line: the first must end before it
        const g = stage.g
        if (g) {
          g.save()
          g.globalAlpha = alpha * cand * stage.alpha
          g.fillStyle = stage.c.mist
          g.fillRect(bx + bw * ratio, yy - 4, 2, 26 + h + 4)
          g.restore()
        }
        stage.text(ratio.toLocaleString(stage.words.locale), bx + bw * ratio, yy - 8, 11, 600, stage.c.ink2, alpha * cand, 'center')
      }
      const length = (bw * distance) / m.d2 * cand
      const keepRow = i === 1 && kept
      stage.line(bx, yy + h / 2, bx + length, yy + h / 2, keepRow ? stage.c.ink : stage.c.ink2, 7, alpha * (keepRow ? 1 : 1 - 0.7 * judge))
    })
  }
}

/** Reduced motion: the two plates; the clear example kept, its panel still shown; the near tie before its judgement,
 * both candidates and the ratio's line in view; then the tie gone and the clear pair kept. */
const KEYS: Array<[number, number]> = [[0, ARRIVE[1] + 100], [EXAMPLES[0], EXAMPLES[0] + 2400], [EXAMPLES[1], EXAMPLES[1] + 1600],
  [EXAMPLES[1] + 2200, EXAMPLES[1] + 2950]]

export const alikePlain: Scene = {
  id: 'alike-plain',
  duration: PANEL_OUT[1] + 800,
  beats: [ARRIVE[1], EXAMPLES[1], PANEL_OUT[0], PANEL_OUT[1] + 800],
  keys: KEYS,
  draw: (stage, t, c) => {
    drawExamples(stage, t, c, 'opencv-sift', easeInOut(beat(t, PANEL_OUT[0], PANEL_OUT[1])))
    return {}
  },
}

/** The matching frame drawn at a time of the mutual part: it ends on the frame the lock scene starts from. */
export const mutualFrame = (t: number): number => Math.min(SETTLED, 400 + clamp(t - MUTUAL_FROM, 0, SETTLED))

export const alikeMutual: Scene = {
  id: 'alike-mutual',
  duration: MUTUAL_FROM + (SETTLED - 400) + 500,
  beats: [ARRIVE[1], EXAMPLES[1], MUTUAL_FROM, MUTUAL_FROM + 1000, MUTUAL_FROM + (SETTLED - 400), MUTUAL_FROM + (SETTLED - 400) + 500],
  keys: [...KEYS, [MUTUAL_FROM, MUTUAL_FROM + (SETTLED - 400)]],
  draw: (stage, t, c) => {
    if (t < MUTUAL_FROM) {
      drawExamples(stage, t, c, 'sift-geometry', easeInOut(beat(t, PANEL_OUT[0], PANEL_OUT[1])))
      return {}
    }
    // the look-alikes at 0.8 reach out, the answers run back, and the reaches nobody answers fall (sift/scene7.ts)
    drawMatching(stage, mutualFrame(t), c)
    return {}
  },
}
