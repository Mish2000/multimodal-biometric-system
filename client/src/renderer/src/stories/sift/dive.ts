// H78, scenes 3 and 4 of both SIFT stories: the dive into one spot (by the builder's fixed rule) and how SIFT describes
// it. The camera dives from the whole print into the octave image the descriptor reads (each square one of its samples);
// the gradients vote for the spot's direction on a ring of 36 bars, the window of 4 x 4 squares turns to it (so a turned
// finger looks the same), its gradients gather into 16 roses, the roses unroll into the 128 numbers, the tallest are
// capped and all are scaled to whole numbers: the stored description. Every arrow, bar, petal and number is SIFT's own
// (tools/method-stories/sift_replica.py, asserted equal to OpenCV); the camera, the flights and the lens's fade are
// illustrations.
import { beat, clamp, easeInOut, easeOut, lerp } from '../motion'
import type { Scene, SceneContext } from '../scene'
import type { Stage } from '../stage'
import type { Described, SiftStory } from '../types'
import { diveView, single } from './layout'
import { drawSpots, QUIET, SCALES_END } from './scales'

export interface Camera { to: (x: number, y: number) => [number, number]; set: (stage: Stage) => void; zoom: number; rotation: number }

/** Native print coordinates to the screen: around focus F, zoomed by Z, turned by `rotation`, F landing at A. */
export function camera(A: [number, number], Z: number, rotation: number, F: [number, number]): Camera {
  const c = Math.cos(rotation)
  const s = Math.sin(rotation)
  return {
    zoom: Z,
    rotation,
    to: (x, y) => {
      const dx = x - F[0]
      const dy = y - F[1]
      return [A[0] + Z * (c * dx - s * dy), A[1] + Z * (s * dx + c * dy)]
    },
    set: (stage) => {
      const d = stage.dpr
      stage.g?.setTransform(d * Z * c, d * Z * s, -d * Z * s, d * Z * c, d * (A[0] - Z * (c * F[0] - s * F[1])), d * (A[1] - Z * (s * F[0] + c * F[1])))
    },
  }
}

export const focusOf = (d: Described): [number, number] => [d.descriptor.centre[0] * d.crop.to_original, d.descriptor.centre[1] * d.crop.to_original]

const made = new Map<string, HTMLCanvasElement>()

/** The octave image around the spot, each sample a square, fading out beyond the spot (the fade is an illustration). */
function lens(stage: Stage, role: 'reference' | 'probe', d: Described): HTMLCanvasElement | null {
  const key = `lens|${role}|${stage.c.ink}|${stage.c.surface}`
  const known = made.get(key)
  if (known) return known
  const tinted = stage.tint(`octave-${role}`, stage.c.ink, stage.c.surface)
  if (tinted === null) return null
  const n = 4
  const cr = d.crop
  const canvas = document.createElement('canvas')
  canvas.width = cr.side[0] * n
  canvas.height = cr.side[1] * n
  const g = canvas.getContext('2d')
  if (g === null) return null
  g.imageSmoothingEnabled = false
  g.drawImage(tinted, 0, 0, canvas.width, canvas.height)
  const F = focusOf(d)
  const fx = (F[0] / cr.to_original - cr.x0 + 0.5) * n
  const fy = (F[1] / cr.to_original - cr.y0 + 0.5) * n
  const px = n / cr.to_original
  const fade = g.createRadialGradient(fx, fy, 34 * px, fx, fy, 56 * px)
  fade.addColorStop(0, 'rgba(0, 0, 0, 1)')
  fade.addColorStop(1, 'rgba(0, 0, 0, 0)')
  g.globalCompositeOperation = 'destination-in'
  g.fillStyle = fade
  g.fillRect(0, 0, canvas.width, canvas.height)
  made.set(key, canvas)
  return canvas
}

/** The native print around the spot, its edges softened into the display print under it. */
function nativeCrop(stage: Stage, role: 'reference' | 'probe', d: Described): HTMLCanvasElement | null {
  const key = `native|${role}|${stage.c.ink}|${stage.c.surface}`
  const known = made.get(key)
  if (known) return known
  const tinted = stage.tint(`native-${role}`, stage.c.ink, stage.c.surface)
  if (tinted === null) return null
  const side = d.native.side
  const canvas = document.createElement('canvas')
  canvas.width = side
  canvas.height = side
  const g = canvas.getContext('2d')
  if (g === null) return null
  g.drawImage(tinted, 0, 0)
  const fade = g.createRadialGradient(side / 2, side / 2, side * 0.3, side / 2, side / 2, side * 0.5)
  fade.addColorStop(0, 'rgba(0, 0, 0, 1)')
  fade.addColorStop(1, 'rgba(0, 0, 0, 0)')
  g.globalCompositeOperation = 'destination-in'
  g.fillStyle = fade
  g.fillRect(0, 0, side, side)
  made.set(key, canvas)
  return canvas
}

export interface View { x: number; y: number; w: number; h: number }

/** The view of the dive: the print under the camera (at `strength`, dimmed while marks lead), and the octave image as a
 * lens over the spot. */
export function diveImage(stage: Stage, cam: Camera, view: View, lensAlpha: number, role: 'reference' | 'probe', d: Described, a = 1,
  strength = 1, nativeAlpha = 1): void {
  const g = stage.g
  if (g === null || a <= 0) return
  stage.plate(view.x + 10, view.y + 10, view.w - 20, a, view.h - 20)
  g.save()
  g.beginPath()
  g.roundRect(view.x, view.y, view.w, view.h, 12)
  g.clip()
  g.globalAlpha = a * strength * stage.alpha
  cam.set(stage)
  g.imageSmoothingQuality = 'high'
  const print = stage.tint(role, stage.c.ink, stage.c.surface)
  if (print) g.drawImage(print, 0, 0, 1000, 1000)
  const native = nativeAlpha > 0 ? nativeCrop(stage, role, d) : null
  if (native) {
    g.globalAlpha = a * strength * nativeAlpha * stage.alpha
    g.drawImage(native, d.native.x0, d.native.y0, d.native.side, d.native.side)
  }
  const glass = lensAlpha > 0 ? lens(stage, role, d) : null
  if (glass) {
    const o = d.crop.to_original
    g.globalAlpha = lensAlpha * a * stage.alpha
    g.drawImage(glass, d.crop.x0 * o - o / 2, d.crop.y0 * o - o / 2, d.crop.side[0] * o, d.crop.side[1] * o)
  }
  g.restore()
  stage.reset()
}

// ---- scene 3: which way is up ----

/** The scene starts where the spots scene ended (every spot lit on the quiet print) and lets them go, all but the one
 * the dive follows, while the print comes back whole; the camera dives as they go. */
const LET_GO = [150, 950] as const
const DIVE = [700, 2000] as const
const LENS = [2000, 2800] as const
const ARROWS = [2800, 3900] as const
const VOTE = [3900, 5700] as const
const CONDENSE = [5700, 6600] as const
const FRAME = [6200, 6600] as const
const TURN = [6600, 7800] as const
/** How much the print is quietened under the gradients once the direction is chosen: the next scene starts from it. */
export const DIRECTION_VEIL = 0.55 * (1 - 0.4)

/** The index of the dive's spot among the stored print's keypoints (the nearest to it). */
const followedOf = new WeakMap<SiftStory, number>()
function followed(data: SiftStory): number {
  const known = followedOf.get(data)
  if (known !== undefined) return known
  const d = data.dive.reference
  let best = -1
  let near = Infinity
  data.keypoints.forEach(([x, y], index) => {
    const far = Math.hypot(x - d.x, y - d.y)
    if (far < near) {
      near = far
      best = index
    }
  })
  followedOf.set(data, best)
  return best
}

function directionCamera(c: SceneContext, d: Described, t: number) {
  const F = focusOf(d)
  const dive = easeInOut(beat(t, DIVE[0], DIVE[1]))
  const P0 = single(c.W, c.H)
  const V = diveView(c.W, c.H)
  const view = { x: lerp(P0.x, V.x, dive), y: lerp(P0.y, V.y, dive), w: lerp(P0.s, V.w, dive), h: lerp(P0.s, V.h, dive) }
  const k0 = P0.k
  const Zd = V.h / 104
  const Z = Math.exp(lerp(Math.log(k0), Math.log(Zd), dive))
  const u = (Math.log(Z) - Math.log(k0)) / (Math.log(Zd) - Math.log(k0))
  const A0: [number, number] = [P0.x + F[0] * k0, P0.y + F[1] * k0]
  const A1: [number, number] = [V.x + V.w / 2, V.y + V.h / 2]
  return { cam: camera([lerp(A0[0], A1[0], u), lerp(A0[1], A1[1], u)], Z, 0, F), view, V, F }
}

export const direction: Scene = {
  id: 'direction',
  duration: 10200,
  beats: [DIVE[1], ARROWS[1], VOTE[1], CONDENSE[1], TURN[1], 10200],
  keys: [[0, LENS[1]], [ARROWS[0], VOTE[1]], [CONDENSE[0], TURN[1] + 600]],
  draw: (stage, t, c) => {
    const d = c.data.dive.reference
    const o = d.crop.to_original
    const { cam, view, V, F } = directionCamera(c, d, t)
    const letGo = easeOut(beat(t, LET_GO[0], LET_GO[1]))
    diveImage(stage, cam, view, easeOut(beat(t, LENS[0], LENS[1])), 'reference', d, 1, lerp(QUIET, 1, letGo))
    const Z = cam.zoom
    const [kx, ky] = cam.to(d.x, d.y)
    if (letGo < 1) {
      // the spots of the scene before, all but the one followed, go as the camera starts to dive (they ride with it)
      const A = cam.to(0, 0)
      const g0 = stage.g
      g0?.save()
      g0?.beginPath()
      g0?.roundRect(view.x, view.y, view.w, view.h, 12)
      g0?.clip()
      drawSpots(stage, c, { x: A[0], y: A[1], s: 1000 * Z, k: Z }, SCALES_END.at, SCALES_END.sharp, 1 - letGo, followed(c.data))
      g0?.restore()
    }
    const ori = d.orientation
    const hist = ori.hist
    const hmax = Math.max(...hist)
    const maxwm = Math.max(...ori.samples.map((r) => r[2] * r[4]))
    const appear = beat(t, ARROWS[0], ARROWS[1])
    const vote = easeInOut(beat(t, VOTE[0], VOTE[1]))
    const cond = easeInOut(beat(t, CONDENSE[0], CONDENSE[1]))
    const R0 = 25 * Z
    const RL = 19 * Z
    const binOf = (deg: number) => (360 - deg) / 10
    const g = stage.g
    if (g === null) return {}
    g.save()
    g.beginPath()
    g.roundRect(view.x, view.y, view.w, view.h, 12)
    g.clip()
    if (appear > 0) {
      // the print quietens so the gradients read
      g.globalAlpha = 0.55 * appear * (1 - cond * 0.4) * stage.alpha
      g.fillStyle = stage.c.surface
      g.fillRect(view.x, view.y, view.w, view.h)
    }
    if (appear > 0 && cond < 1) {
      // each sample's gradient as an arrow, as long as its weighted strength; they fly to their bin of the ring
      const arrows: Array<[number, number, number, number, number]> = []
      for (const [i, j, w, angle, mag, bin] of ori.samples) {
        const [sx, sy] = cam.to((ori.centre[0] + j) * o, (ori.centre[1] + i) * o)
        const wm = (w * mag) / maxwm
        const here = clamp(appear * 1.7 - (Math.hypot(i, j) / ori.radius) * 0.7)
        if (here <= 0 || wm < 0.03) continue
        const ba = (-bin * 10 * Math.PI) / 180
        const tx = kx + Math.cos(ba) * (R0 + 6)
        const ty = ky + Math.sin(ba) * (R0 + 6)
        let da = bin * 10 - angle
        da = ((da + 540) % 360) - 180
        arrows.push([lerp(sx, tx, vote), lerp(sy, ty, vote), angle + da * vote, (5 + 11 * Math.sqrt(wm)) * lerp(1, 0.55, vote),
          here * (0.3 + 0.7 * Math.sqrt(wm)) * (1 - vote * 0.9) * (1 - cond)])
      }
      stage.arrows(arrows, stage.c.ink, 1.7)
    }
    if (vote > 0) {
      // OpenCV's 36 bins (smoothed) as a ring of bars: each bar's direction is a gradient direction; the two peaks are
      // the two edges of one ridge, and OpenCV keeps a spot for each
      const grow = vote * (1 - cond * 0.8)
      // what is left of the ring once the arrow stands for it goes as the window turns
      const done = 1 - easeOut(beat(t, FRAME[0], TURN[1]))
      for (let b = 0; b < 36; b += 1) {
        const ba = (-b * 10 * Math.PI) / 180
        const len = (RL * hist[b]!) / hmax * grow
        const peak = ori.peaks.some((p) => Math.abs(((binOf(p) - b + 54) % 36) - 18) < 0.5)
        const chosen = Math.abs(((binOf(d.angle) - b + 54) % 36) - 18) < 0.5
        g.save()
        g.strokeStyle = chosen ? stage.c.mark : stage.c.ink
        g.globalAlpha = (chosen ? 1 : peak ? 0.9 : 0.5) * Math.max(grow, 0.2) * done * stage.alpha
        g.lineWidth = Math.max(3, ((2 * Math.PI * R0) / 36) * 0.6)
        g.beginPath()
        g.moveTo(kx + Math.cos(ba) * R0, ky + Math.sin(ba) * R0)
        g.lineTo(kx + Math.cos(ba) * (R0 + len), ky + Math.sin(ba) * (R0 + len))
        g.stroke()
        g.restore()
      }
    }
    if (cond > 0) {
      // the chosen direction: what this spot's description is measured from
      const a = (d.angle * Math.PI) / 180
      const length = (R0 + RL) * 0.92
      stage.line(kx, ky, kx + Math.cos(a) * length, ky + Math.sin(a) * length, stage.c.mark, 3.5, cond)
      const hx = kx + Math.cos(a) * length
      const hy = ky + Math.sin(a) * length
      g.save()
      g.globalAlpha = cond * stage.alpha
      g.fillStyle = stage.c.mark
      g.beginPath()
      g.moveTo(hx + Math.cos(a) * 8, hy + Math.sin(a) * 8)
      g.lineTo(hx + Math.cos(a + 2.5) * 12, hy + Math.sin(a + 2.5) * 12)
      g.lineTo(hx + Math.cos(a - 2.5) * 12, hy + Math.sin(a - 2.5) * 12)
      g.closePath()
      g.fill()
      g.restore()
    }
    const frame = beat(t, FRAME[0], FRAME[1])
    const turn = easeInOut(beat(t, TURN[0], TURN[1]))
    const hw = d.descriptor.hist_width * o
    const [fx, fy] = cam.to(F[0], F[1])
    if (frame > 0) stage.grid(fx, fy, hw * Z, (turn * d.angle * Math.PI) / 180, frame)
    g.restore()
    // the followed spot: as the spots scene drew it, then bolder as the others go
    const big = d.size > 12
    stage.ring(kx, ky, Math.max(1.1, (d.size / 2) * Z), stage.c.mark, lerp(big ? 1.7 : 1, 2.2, letGo),
      lerp(big ? 0.95 : (stage.dark ? 0.72 : 0.62) * 0.8, 1, letGo), letGo)
    stage.dot(kx, ky, 3.5, stage.c.mark, letGo)
    if (turn >= 1) {
      const ca = (d.angle * Math.PI) / 180
      const cx = fx + Math.cos(ca + Math.PI / 4) * 2 * hw * Z * Math.SQRT2
      const cy = fy + Math.sin(ca + Math.PI / 4) * 2 * hw * Z * Math.SQRT2
      stage.text(`${d.descriptor.window_mm.toFixed(1)} ${c.labels.mm}`, cx + 12, cy + 4, 13, 600, stage.c.ink, easeOut(beat(t, TURN[1], TURN[1] + 400)))
    }
    if (cond > 0) {
      // beside the view: the direction as a dial and its angle
      const gx = V.x + V.w + 64
      const gy = c.H / 2
      const a = (d.angle * Math.PI) / 180
      stage.text(c.labels.direction, gx, gy - 66, 12, 600, stage.c.ink2, cond)
      stage.ring(gx + 40, gy, 36, stage.c.mist, 2, cond, false)
      stage.line(gx + 40, gy, gx + 40 + Math.cos(a) * 32, gy + Math.sin(a) * 32, stage.c.mark, 3, cond)
      const w = stage.figure(Math.round(d.angle), gx + 96, gy + 14, 34, stage.c.ink, cond)
      stage.text('°', gx + 98 + w, gy - 6, 22, 300, stage.c.ink, cond)
    }
    return {}
  },
}

// ---- scene 4: 128 numbers ----

/** How quiet the print stays under the two descriptions at the scene's end: the next scene pulls back from it. */
export const NUMBERS_VEIL = 0.4
const UPRIGHT = [400, 1600] as const
const SHOW = [1600, 2600] as const
const GATHER = [2600, 4600] as const
const UNROLL = [5200, 7000] as const
const TRIM = [7000, 8200] as const
const SCALE = [8400, 9400] as const
const CELLS = [9400, 10200] as const
const TWIN = [10400, 11400] as const

export const numbers: Scene = {
  id: 'numbers',
  duration: 13000,
  beats: [UPRIGHT[1], GATHER[1], UNROLL[1], TRIM[1], SCALE[1], CELLS[1], TWIN[1], 13000],
  keys: [[0, SHOW[1]], [GATHER[0], GATHER[1] + 300], [UNROLL[0], TRIM[1] + 100], [SCALE[0], CELLS[1]], [TWIN[0], 13000]],
  draw: (stage, t, c) => {
    const g = stage.g
    if (g === null) return {}
    const d = c.data.dive.reference
    const o = d.crop.to_original
    const F = focusOf(d)
    const D = d.descriptor
    const hw = D.hist_width * o
    const V3 = diveView(c.W, c.H)
    const V = { x: 0, y: 0, w: Math.round(c.W * 0.6), h: Math.round(c.H * 0.62) }
    const turn = easeInOut(beat(t, UPRIGHT[0], UPRIGHT[1]))
    const view = { x: lerp(V3.x, V.x, turn), y: lerp(V3.y, V.y, turn), w: lerp(V3.w, V.w, turn), h: lerp(V3.h, V.h, turn) }
    const Z3 = V3.h / 104
    const Zd = (V.h * 0.84) / (4 * hw)
    const Z = Math.exp(lerp(Math.log(Z3), Math.log(Zd), turn))
    const a = (d.angle * Math.PI) / 180
    const rot = -a * turn
    // the camera turns with the window, so the spot's direction points to the right: the description is measured in the
    // spot's own frame
    const cam = camera([view.x + view.w / 2, view.y + view.h / 2], Z, rot, F)
    diveImage(stage, cam, view, 1, 'reference', d)
    const [fx, fy] = cam.to(F[0], F[1])
    const cell = hw * Z
    const fr = a + rot
    const toFrame = (cr: number, rr: number): [number, number] =>
      [fx + (Math.cos(fr) * cr - Math.sin(fr) * rr) * cell, fy + (Math.sin(fr) * cr + Math.cos(fr) * rr) * cell]
    g.save()
    g.beginPath()
    g.roundRect(view.x, view.y, view.w, view.h, 12)
    g.clip()
    // the print stays as quiet as the direction scene left it, quietens further for the gradients, and comes back a
    // little for the two descriptions
    g.globalAlpha = lerp(lerp(DIRECTION_VEIL, 0.74, easeInOut(beat(t, SHOW[0], SHOW[1] - 200))), NUMBERS_VEIL, easeInOut(beat(t, TWIN[0], TWIN[1]))) * stage.alpha
    g.fillStyle = stage.c.surface
    g.fillRect(view.x, view.y, view.w, view.h)
    g.globalAlpha = 1
    stage.grid(fx, fy, cell, fr, 1)
    // the spot's direction, as the scene before chose it, turns with the window until it points right: the description
    // is measured in the spot's own frame; then it gives way to the gradients
    const pointer = 1 - easeOut(beat(t, UPRIGHT[1], UPRIGHT[1] + 500))
    if (pointer > 0) {
      const [kx, ky] = cam.to(d.x, d.y)
      const da = a + rot
      const length = 44 * Z * 0.92
      stage.line(kx, ky, kx + Math.cos(da) * length, ky + Math.sin(da) * length, stage.c.mark, 3.5, pointer)
      const hx = kx + Math.cos(da) * length
      const hy = ky + Math.sin(da) * length
      g.save()
      g.globalAlpha = pointer * stage.alpha
      g.fillStyle = stage.c.mark
      g.beginPath()
      g.moveTo(hx + Math.cos(da) * 8, hy + Math.sin(da) * 8)
      g.lineTo(hx + Math.cos(da + 2.5) * 12, hy + Math.sin(da + 2.5) * 12)
      g.lineTo(hx + Math.cos(da - 2.5) * 12, hy + Math.sin(da - 2.5) * 12)
      g.closePath()
      g.fill()
      g.restore()
    }
    const show = beat(t, SHOW[0], SHOW[1])
    const gather = easeInOut(beat(t, GATHER[0], GATHER[1]))
    const unroll = easeInOut(beat(t, UNROLL[0], UNROLL[1]))
    const maxwm = Math.max(...D.samples.map((r) => r[2] * r[4]))
    const raw = D.raw
    const rmax = Math.max(...raw)
    if (show > 0 && gather < 1) {
      // each weighted gradient as an arrow; it flies to its square and turns to the nearest of eight directions
      const arrows: Array<[number, number, number, number, number]> = []
      for (const [cr, rr, w, angle, mag] of D.samples) {
        const wm = (w * mag) / maxwm
        if (wm < 0.02) continue
        const col = clamp(Math.round(cr + 1.5), 0, 3)
        const row = clamp(Math.round(rr + 1.5), 0, 3)
        const rel = (((angle - (360 - d.angle)) % 360) + 360) % 360
        const bin = Math.round(rel / 45) % 8
        const [sx, sy] = toFrame(cr, rr)
        const [tx, ty] = toFrame(col - 1.5, row - 1.5)
        const screen = angle - (rot * 180) / Math.PI
        const target = bin * 45 + (360 - d.angle) - (rot * 180) / Math.PI
        let da = target - screen
        da = ((da + 540) % 360) - 180
        arrows.push([lerp(sx, tx, gather), lerp(sy, ty, gather), screen + da * gather, (4 + 16 * Math.sqrt(wm)) * lerp(1, 0.4, gather),
          show * (0.22 + 0.78 * Math.sqrt(wm)) * (1 - gather)])
      }
      stage.arrows(arrows, stage.c.ink, 1.5)
    }
    if (gather > 0 && unroll < 1) {
      // the 16 roses: each square's histogram (OpenCV's, before its cap), bin b around -45 x b in the spot's frame
      for (let r = 0; r < 4; r += 1) {
        for (let col = 0; col < 4; col += 1) {
          const [cx, cy] = toFrame(col - 1.5, r - 1.5)
          for (let b = 0; b < 8; b += 1) {
            const v = raw[(r * 4 + col) * 8 + b]! / rmax
            const mid = (-b * Math.PI) / 4 + fr
            stage.sector(cx, cy, v * cell * 0.48 * gather, mid - Math.PI / 8 + 0.03, mid + Math.PI / 8 - 0.03, stage.c.ink, 0.88 * (1 - unroll))
          }
        }
      }
    }
    g.restore()
    // the spot's size, as the direction scene drew it, goes as the window turns upright
    stage.ring(...cam.to(d.x, d.y), (d.size / 2) * Z, stage.c.mark, 2.2, 1 - easeOut(beat(t, UPRIGHT[0], UPRIGHT[1])))
    stage.dot(...cam.to(d.x, d.y), 3.5, stage.c.mark, 1)
    // one row of 128 bars in OpenCV's order (square by square, eight directions each); the cap at 0.2 of the vector's
    // length trims the tallest; then the numbers are scaled to whole numbers up to 255: the stored description
    const BX = 24
    const BW = c.W - 48
    const BY = Math.round(c.H * 0.72)
    const BH = Math.round(c.H * 0.16)
    const gp = 3
    const cw = (BW - gp * 15) / 128
    const barX = (i: number) => BX + i * cw + Math.floor(i / 8) * gp
    const trim = easeInOut(beat(t, TRIM[0], TRIM[1]))
    const scaled = easeInOut(beat(t, SCALE[0], SCALE[1]))
    const cells = easeInOut(beat(t, CELLS[0], CELLS[1]))
    const thr = D.threshold / rmax
    const fmax = Math.max(...D.final)
    const unit = BH / thr
    if (unroll > 0 && cells < 1) {
      for (let r = 0; r < 4; r += 1) {
        for (let col = 0; col < 4; col += 1) {
          for (let b = 0; b < 8; b += 1) {
            const i = (r * 4 + col) * 8 + b
            const v = raw[i]! / rmax
            const [cx, cy] = toFrame(col - 1.5, r - 1.5)
            const capped = Math.min(v, lerp(Math.max(v, thr), thr, trim))
            const h = lerp(capped * unit, (D.final[i]! / fmax) * BH, scaled) * unroll
            const x = lerp(cx, barX(i), unroll)
            const y = lerp(cy, BY + BH, unroll)
            const shown = Math.min(h, BH * 1.35)
            g.save()
            g.globalAlpha = 0.92 * (1 - cells) * stage.alpha
            g.fillStyle = stage.c.ink
            g.fillRect(x, y - shown, Math.max(1, cw - 1), shown)
            g.restore()
            if (trim > 0 && v > thr && scaled < 1) {
              // the part above the cap breaks off the bar it was part of, falls away and fades
              const extra = Math.min((v - thr) * unit, BH * 0.35)
              g.save()
              g.globalAlpha = 0.92 * (1 - trim) * stage.alpha
              g.fillStyle = stage.c.ink
              g.fillRect(barX(i), BY - extra - trim * 26, Math.max(1, cw - 1), extra)
              g.restore()
            }
          }
        }
      }
      // the cap: a quiet dashed line as the bars land, firm as it trims them, gone once they are scaled
      const cap = easeOut(beat(t, UNROLL[1] - 300, UNROLL[1])) * lerp(0.35, 1, easeOut(beat(t, TRIM[0], TRIM[0] + 300))) * (1 - scaled)
      if (cap > 0) stage.line(BX - 6, BY, BX + BW + 6, BY, stage.c.ink, 1.3, cap, [5, 4])
    }
    const twin = beat(t, TWIN[0], TWIN[1])
    if (cells > 0) {
      // the stored description, and the new capture's description of the same spot
      const rowH = 22
      stage.text(c.labels.stored, BX, BY + BH - rowH - 10, 12, 600, stage.c.ink2, cells)
      stage.strip(D.final, BX, BY + BH - rowH, BW, rowH, cells)
      if (twin > 0) {
        stage.text(c.labels.newCapture, BX, BY + BH + 28, 12, 600, stage.c.ink2, twin)
        stage.strip(c.data.dive.probe.descriptor.final, BX, lerp(BY + BH + 56, BY + BH + 36, easeOut(twin)), BW, rowH, twin)
      }
    }
    // the same spot in the new capture, upright in its own frame: it looks alike although the finger lay differently
    if (twin > 0) {
      const dp = c.data.dive.probe
      const Fp = focusOf(dp)
      const Vp = { x: V.x + V.w + 30, y: V.y + 30, w: c.W - (V.x + V.w + 30), h: V.h - 60 }
      const hwp = dp.descriptor.hist_width * dp.crop.to_original
      const Zp = (Vp.h * 0.84) / (4 * hwp)
      const camp = camera([Vp.x + Vp.w / 2, Vp.y + Vp.h / 2], Zp, (-dp.angle * Math.PI) / 180, Fp)
      diveImage(stage, camp, Vp, 1, 'probe', dp, twin)
      g.save()
      g.globalAlpha = 0.4 * twin * stage.alpha
      g.fillStyle = stage.c.surface
      g.beginPath()
      g.roundRect(Vp.x, Vp.y, Vp.w, Vp.h, 12)
      g.fill()
      g.restore()
      const [px, py] = camp.to(Fp[0], Fp[1])
      stage.grid(px, py, hwp * Zp, 0, twin)
      stage.dot(...camp.to(dp.x, dp.y), 3.5, stage.c.mark, twin)
      stage.text(c.labels.newCapture, Vp.x, Vp.y - 10, 12, 600, stage.c.ink2, twin)
    }
    return {}
  },
}
