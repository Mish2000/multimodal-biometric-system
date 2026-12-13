// H78, the two scenes both pore stories open with. "Level 3": the two captures arrive, and the camera dives into 4 mm of
// the stored print around the pore the stories follow, down to its native pixels; a lens then shows the same skin at 500
// dots per inch (computed: resampled to half and back), where the pores blur away, which is why the research reads only
// native 1000 ppi images (its rule D1). "Spots": the detector's own probability rises over the stored print as one wave
// and drains into the spots it keeps, one in each 17 px box (its NMS), then the new capture's spots follow.
import { beat, clamp, easeInOut, easeOut, lerp } from '../motion'
import type { Scene } from '../scene'
import { HEAT_FLOOR, type Stage } from '../stage'
import type { PoreStory } from '../types'
import { layout, plateAt } from '../sift/layout'
import { type Ctx, dots, QUIET, waveOf } from './shared'

const ARRIVE = [300, 1100] as const
const DIVE = [1400, 3000] as const
const LENS = [3500, 5000] as const
const CLOSE = [7300, 8000] as const
const RETURN = [8000, 9300] as const

/** The dive's square on the stage, and the native window it shows at depth `z` (0 the whole print on its plate). */
function camera(c: Ctx, z: number) {
  const L = layout(c.W, c.H)
  const R = plateAt(L, L.x2)
  const D = Math.round(Math.min(c.H - 70, c.W * 0.5, 520))
  const V = { x: Math.round((c.W - D) / 2), y: Math.round((c.H - D) / 2 - 18), s: D }
  const [tx, ty] = c.data.follow.twin_xy
  const box = { x: lerp(R.x, V.x, z), y: lerp(R.y, V.y, z), s: lerp(R.s, V.s, z) }
  const win = { x: lerp(0, tx - 80, z), y: lerp(0, ty - 80, z), s: lerp(1000, 160, z) }
  return { L, R, V, box, win }
}

/** The stored print as the camera sees it: the display image while it is sharp enough, then its native crop. */
function drawView(stage: Stage, c: Ctx, z: number, a: number): void {
  const g = stage.g
  if (g === null || a <= 0) return
  const { box, win } = camera(c, z)
  const display = stage.tint('reference', stage.c.ink, stage.c.surface)
  const native = stage.tint('ppi1000', stage.c.ink, stage.c.surface)
  const k = c.data.display_side / c.data.native_side
  const [tx, ty] = c.data.follow.twin_xy
  const sharp = easeInOut(clamp((z - 0.55) / 0.35))
  g.save()
  g.beginPath()
  g.roundRect(box.x - 10 * (1 - z), box.y - 10 * (1 - z), box.s + 20 * (1 - z), box.s + 20 * (1 - z), 12)
  g.clip()
  g.globalAlpha = a * stage.alpha
  g.fillStyle = stage.c.surface
  g.fillRect(box.x - 10, box.y - 10, box.s + 20, box.s + 20)
  if (display && sharp < 1) {
    g.globalAlpha = a * stage.alpha * (1 - sharp)
    g.imageSmoothingQuality = 'high'
    g.drawImage(display, win.x * k, win.y * k, win.s * k, win.s * k, box.x, box.y, box.s, box.s)
  }
  if (native && sharp > 0) {
    // the native 160 px around the pore, where they fall in the current view
    const scale = box.s / win.s
    g.globalAlpha = a * stage.alpha * sharp
    g.imageSmoothingEnabled = z < 0.98
    g.drawImage(native, box.x + (tx - 80 - win.x) * scale, box.y + (ty - 80 - win.y) * scale, 160 * scale, 160 * scale)
  }
  g.restore()
}

export const levels: Scene<PoreStory> = {
  id: 'levels',
  duration: 9500,
  beats: [ARRIVE[1], DIVE[1], LENS[1], CLOSE[1], RETURN[1], 9500],
  keys: [[0, ARRIVE[1] + 200], [DIVE[1], DIVE[1]], [LENS[1], LENS[1] + 200], [RETURN[1], 9500]],
  draw: (stage, t, c) => {
    const arrive = easeOut(beat(t, ARRIVE[0], ARRIVE[1]))
    const z = easeInOut(beat(t, DIVE[0], DIVE[1])) * (1 - easeInOut(beat(t, RETURN[0], RETURN[1])))
    const { L, V } = camera(c, z)
    const rise = (1 - arrive) * 14
    // the new capture waits on its plate while the camera dives into the stored print
    const P = { ...plateAt(L, L.x1), y: L.y + rise }
    stage.printOn('probe', P, arrive * (1 - z))
    if (z <= 0.001) stage.printOn('reference', { ...plateAt(L, L.x2), y: L.y + rise }, arrive)
    else drawView(stage, c, z, 1)
    const words = arrive * (1 - z)
    const below = L.y + L.s + 34
    stage.text(c.labels.newCapture, P.x, below, 13, 600, stage.c.ink2, words)
    stage.text(c.labels.stored, L.x2, below, 13, 600, stage.c.ink2, words)
    // the lens: from the right, the same skin at 500 dots per inch; its edge is where the resolution changes
    // the lens slides in gently (its first frames reveal less than a pixel), its edge line fading in as it starts
    const lens = easeInOut(beat(t, LENS[0], LENS[1])) * (1 - easeInOut(beat(t, CLOSE[0], CLOSE[1])))
    const edgeA = easeOut(beat(t, LENS[0], LENS[0] + 400)) * (1 - easeInOut(beat(t, CLOSE[0], CLOSE[1])))
    const g = stage.g
    if (g && lens > 0 && z > 0.99) {
      const edge = V.x + V.s - (V.s / 2) * lens
      g.save()
      g.beginPath()
      g.rect(edge, V.y, V.x + V.s - edge, V.s)
      g.clip()
      const half = stage.tint('ppi500', stage.c.ink, stage.c.surface)
      g.globalAlpha = stage.alpha
      if (half) {
        g.imageSmoothingQuality = 'high'
        g.drawImage(half, V.x, V.y, V.s, V.s)
      }
      g.restore()
      stage.line(edge, V.y, edge, V.y + V.s, stage.c.mark, 2, edgeA)
    }
    const la = easeOut(beat(t, LENS[1] - 300, LENS[1] + 300)) * (1 - easeInOut(beat(t, CLOSE[0], CLOSE[1])))
    if (la > 0) {
      stage.text(c.labels.ppi('1000'), V.x, V.y + V.s + 24, 13, 600, stage.c.ink, la)
      stage.text(c.labels.ppi('500'), V.x + V.s, V.y + V.s + 24, 13, 600, stage.c.ink, la, 'right')
    }
    // a millimetre, under the close view
    const ma = easeOut(beat(t, DIVE[1] - 200, DIVE[1] + 300)) * (1 - easeInOut(beat(t, RETURN[0], RETURN[0] + 400)))
    if (ma > 0) {
      const mm = (V.s / 160) * 39.37
      const x0 = V.x + V.s / 2 - mm / 2
      stage.line(x0, V.y + V.s + 18, x0 + mm, V.y + V.s + 18, stage.c.ink2, 1.5, ma)
      stage.text(`1 ${c.labels.mm}`, x0 + mm / 2, V.y + V.s + 36, 12, 400, stage.c.ink2, ma, 'center')
    }
    return {}
  },
}

// ---- the detector ----

const HEAT = [1500, 3300] as const
const DRAIN = [3300, 5000] as const
const NEW_SPOTS = [5000, 6400] as const

function spotsOn(stage: Stage, c: Ctx, role: 'reference' | 'probe', P: { x: number; y: number; k: number }, at: number, a: number): number {
  const spots = c.data.spots[role]
  const order = waveOf(spots, () => spots, c.data.images[role].centre)
  const list: Array<[number, number, number, number]> = []
  let shown = 0
  spots.forEach(([x, y], i) => {
    const v = easeOut(clamp((at - order[i]! * 0.7) / 0.3))
    if (v <= 0) return
    if (v >= 1) shown += 1
    list.push([P.x + x * P.k, P.y + y * P.k, 1.5 + 0.6 * (1 - v), a * v * (stage.dark ? 0.85 : 0.75)])
  })
  dots(stage, list, stage.c.mark)
  return shown
}

export const detector: Scene<PoreStory> = {
  id: 'detector',
  duration: 8000,
  beats: [HEAT[1], DRAIN[1], NEW_SPOTS[1], 8000],
  keys: [[0, HEAT[0]], [HEAT[1], HEAT[1]], [NEW_SPOTS[1], 8000]],
  draw: (stage, t, c) => {
    const L = layout(c.W, c.H)
    const R = plateAt(L, L.x2)
    const P = plateAt(L, L.x1)
    const lead = easeOut(beat(t, HEAT[0], HEAT[0] + 600)) * (1 - easeOut(beat(t, 7000, 7800)))
    const strength = 1 - (1 - QUIET) * lead
    stage.printOn('reference', R, 1, strength)
    stage.printOn('probe', P, 1, strength)
    // the detector's probability, a wave from the print's centre, then drained into its spots
    const heat = stage.tint('heat', stage.c.mark, null, HEAT_FLOOR)
    const g = stage.g
    const rise = beat(t, HEAT[0], HEAT[1])
    const drain = easeInOut(beat(t, DRAIN[0], DRAIN[1]))
    if (g && heat && rise > 0 && drain < 1) {
      const [cx, cy] = c.data.images.reference.centre
      g.save()
      g.beginPath()
      g.arc(R.x + cx * R.k, R.y + cy * R.k, 760 * R.k * easeOut(rise), 0, Math.PI * 2)
      g.clip()
      g.globalAlpha = 0.9 * (1 - drain) * stage.alpha
      g.drawImage(heat, R.x, R.y, R.s, R.s)
      g.restore()
    }
    const storedShown = spotsOn(stage, c, 'reference', R, beat(t, DRAIN[0], DRAIN[1]) * 1.3, 1)
    const newShown = spotsOn(stage, c, 'probe', P, beat(t, NEW_SPOTS[0], NEW_SPOTS[1]) * 1.3, 1)
    const below = L.y + L.s + 40
    const ra = easeOut(beat(t, DRAIN[0], DRAIN[0] + 400))
    const wr = stage.figure(storedShown, R.x, below, 26, stage.c.ink, ra)
    stage.text(c.labels.spotsMarked, R.x + wr + 8, below - 2, 13, 400, stage.c.ink2, ra)
    const pa = easeOut(beat(t, NEW_SPOTS[0], NEW_SPOTS[0] + 400))
    const wp = stage.figure(newShown, P.x, below, 26, stage.c.ink, pa)
    stage.text(c.labels.spotsMarked, P.x + wp + 8, below - 2, 13, 400, stage.c.ink2, pa)
    return {}
  },
}
