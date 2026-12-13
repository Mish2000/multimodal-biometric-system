// H78, Pore SIFT's own scene: what SIFT sees around a pore. The camera dives into the pore the story follows in the new
// capture; the view turns into the image Dahia and Pamplona Segundo's code describes (median blur and CLAHE); SIFT's
// 4 x 4 squares settle around the pore without turning (the code gives a pore no direction). Every gradient OpenCV weighs
// grows as an arrow, and they lie along the ridge's two edges: the pore's own dot barely moves them. The arrows fly into
// their squares' roses of eight directions, the roses unroll into 128 bars in OpenCV's order, the tallest are capped, and
// the bars become the 128 numbers the template stores (replayed by the builder and asserted equal).
import { beat, clamp, easeInOut, easeOut, lerp } from '../motion'
import type { Scene } from '../scene'
import type { PoreStory } from '../types'
import { layout, plateAt } from '../sift/layout'
import { followTile, tile } from './shared'

const DIVE = [400, 1800] as const
const CLAHE = [1600, 2400] as const
const GRID = [1900, 2600] as const
const GROW = [2600, 5000] as const
const FLY = [5200, 7600] as const
const UNROLL = [7800, 9800] as const
const CAP = [9800, 10800] as const
const FINAL = [10800, 11800] as const
const HAND = [11900, 12900] as const

function view(W: number, H: number) {
  const D = Math.round(Math.min(H - 70, W * 0.44, 470))
  return { x: Math.round(W * 0.04), y: Math.round((H - D) / 2 - 14), s: D }
}

export const siftPore: Scene<PoreStory> = {
  id: 'sift-pore',
  duration: 13000,
  beats: [DIVE[1], GRID[1], GROW[1], FLY[1], UNROLL[1], CAP[1], 13000],
  keys: [[0, DIVE[1] + 200], [GROW[1], GROW[1]], [FLY[1], FLY[1]], [FINAL[1], FINAL[1] + 100]],
  draw: (stage, t, c) => {
    const d = c.data
    const L = layout(c.W, c.H)
    const P = plateAt(L, L.x1)
    const R = plateAt(L, L.x2)
    const V0 = view(c.W, c.H)
    // the hand-over to the rival: the view's middle 32 px land on the rival's tile of the pore's window
    const hand = easeInOut(beat(t, HAND[0], HAND[1]))
    const T = followTile(c.W, c.H)
    const wide = (T.s * 49) / 32
    const V = { x: lerp(V0.x, T.x - (wide - T.s) / 2, hand), y: lerp(V0.y, T.y - (wide - T.s) / 2, hand), s: lerp(V0.s, wide, hand) }
    const cut = { x: lerp(V0.x, T.x, hand), y: lerp(V0.y, T.y, hand), s: lerp(V0.s, T.s, hand) }
    const z = easeInOut(beat(t, DIVE[0], DIVE[1]))
    const [fx, fy] = d.follow.xy
    // the stored print steps back; the camera dives from the new capture's plate into the 49 px around the pore
    stage.printOn('reference', R, 1 - z)
    const box = { x: lerp(P.x + (fx - 24.5) * P.k, V.x, z), y: lerp(P.y + (fy - 24.5) * P.k, V.y, z), s: lerp(49 * P.k, V.s, z) }
    stage.printOn('probe', P, 1 - easeOut(beat(z, 0.2, 0.7)))
    const g = stage.g
    if (g && z > 0) {
      const plain = stage.tint('probe', stage.c.ink, stage.c.surface)
      const read = stage.tint('dive', stage.c.ink, stage.c.surface)
      const k = d.display_side / d.native_side
      const swap = easeInOut(beat(t, CLAHE[0], CLAHE[1]))
      g.save()
      g.beginPath()
      if (hand > 0) g.rect(cut.x, cut.y, cut.s, cut.s)
      else g.roundRect(box.x, box.y, box.s, box.s, 10 * z)
      g.clip()
      g.globalAlpha = stage.alpha * easeOut(beat(z, 0.15, 0.6))
      g.fillStyle = stage.c.surface
      g.fillRect(box.x, box.y, box.s, box.s)
      if (plain && swap < 1) {
        g.globalAlpha = stage.alpha * easeOut(beat(z, 0.15, 0.6)) * (1 - swap)
        g.imageSmoothingQuality = 'high'
        g.drawImage(plain, (fx - 24.5) * k, (fy - 24.5) * k, 49 * k, 49 * k, box.x, box.y, box.s, box.s)
      }
      const raw = easeInOut(beat(t, HAND[0] + 500, HAND[1]))
      if (read && swap > 0 && raw < 1) {
        g.globalAlpha = stage.alpha * swap * 0.62 * (1 - raw)
        g.imageSmoothingEnabled = false
        g.drawImage(read, box.x, box.y, box.s, box.s)
      }
      g.restore()
      // the raw window the rival shows takes over from the view CLAHE made
      if (raw > 0) tile(stage, 'follow-probe', T.x, T.y, T.s, raw, stage.c.ink2)
    }
    const Z = V.s / 49
    const cx = V.x + 24.5 * Z
    const cy = V.y + 24.5 * Z
    const hw = d.dive.hist_width * Z
    const ga = easeOut(beat(t, GRID[0], GRID[1])) * (1 - easeOut(beat(t, FINAL[0], FINAL[1])) * 0.6) * (1 - easeOut(beat(t, HAND[0], HAND[0] + 400)))
    stage.grid(cx, cy, hw, 0, ga, stage.c.ink2)
    stage.ring(cx, cy, 9, stage.c.ink, 1.4, ga, false)
    stage.text(c.labels.pore, cx + 14, cy - 12, 12, 600, stage.c.ink, ga * (1 - beat(t, FLY[0], FLY[0] + 400)))
    stage.text(c.labels.notTurned((d.dive.hist_width / 39.37).toFixed(2)), V.x, V.y + V.s + 24, 12, 400, stage.c.ink2, ga)
    // the arrows: OpenCV's weighted gradients, a wave from the pore, then flying into their squares' roses
    const samples = d.dive.samples
    const top = Math.max(...samples.map((s) => s[3]))
    const rs = Math.round(Math.min(64, (c.W - V.x - V.s - 80) / 4.6))
    const RX = V.x + V.s + 52
    const RY = Math.round(c.H / 2 - 2 * rs - 30)
    const fly = easeInOut(beat(t, FLY[0], FLY[1]))
    const list: Array<[number, number, number, number, number]> = []
    samples.forEach(([sx, sy, angle, m]) => {
      const v = m / top
      if (v < 0.05) return
      const r = Math.hypot(sx, sy) / d.dive.radius
      const grow = easeOut(beat(t, GROW[0] + 1400 * r, GROW[0] + 1400 * r + 700))
      if (grow <= 0) return
      const col = Math.floor(clamp(sx / d.dive.hist_width + 2, 0, 3.999))
      const row = Math.floor(clamp(sy / d.dive.hist_width + 2, 0, 3.999))
      const tx = RX + col * rs + rs / 2
      const ty = RY + row * rs + rs / 2
      const x = lerp(cx + sx * Z, tx, fly)
      const y = lerp(cy + sy * Z, ty, fly)
      const gone = 1 - easeOut(beat(fly, 0.7, 1))
      list.push([x, y, angle, (4 + 18 * v) * grow * (1 - 0.65 * fly), (0.35 + 0.65 * v) * gone])
    })
    stage.arrows(list, stage.c.mark, 1.3)
    // the roses (SIFT's own tallies) and their unrolling into the 128 numbers, capped, then the stored strip
    const rose = easeOut(beat(t, FLY[0] + 900, FLY[1] + 200))
    const unroll = beat(t, UNROLL[0], UNROLL[1])
    const cap = easeInOut(beat(t, CAP[0], CAP[1]))
    const raw = d.dive.raw
    const rawTop = Math.max(...raw)
    const BX = RX
    const BW = Math.min(c.W - RX - 24, 4 * rs + 160)
    const BY = RY + 4 * rs + 110
    const barH = 86
    const final = easeOut(beat(t, FINAL[0], FINAL[1]))
    if (rose > 0 && g) {
      for (let cell = 0; cell < 16; cell += 1) {
        const row = Math.floor(cell / 4)
        const col = cell % 4
        const ccx = RX + col * rs + rs / 2
        const ccy = RY + row * rs + rs / 2
        const own = clamp(unroll * 1.6 - (cell / 16) * 0.6)
        const shrink = easeOut(clamp(own / 0.5))
        const riseUp = easeOut(clamp((own - 0.35) / 0.65))
        g.save()
        g.globalAlpha = stage.alpha * rose * (1 - unroll) * 0.6
        g.strokeStyle = stage.c.mist
        g.strokeRect(ccx - rs / 2, ccy - rs / 2, rs, rs)
        g.restore()
        for (let o = 0; o < 8; o += 1) {
          const index = cell * 8 + o
          const v = raw[index]! / rawTop
          const slotX = BX + (index * BW) / 128
          if (shrink < 1) {
            const kx = lerp(ccx, slotX, shrink)
            const ky = lerp(ccy, BY - 8, shrink)
            const a0 = -((o * 45 + 22.5) * Math.PI) / 180
            const a1 = -((o * 45 - 22.5) * Math.PI) / 180
            stage.sector(kx, ky, (4 + 0.44 * rs * v) * rose * (1 - 0.6 * shrink), a0, a1, stage.c.ink, (0.25 + 0.6 * v) * (1 - shrink))
          }
          if (riseUp > 0) {
            const capped = Math.min(raw[index]!, d.dive.threshold) / rawTop
            const h = barH * lerp(v, capped, cap) * riseUp * (1 - final)
            g.save()
            g.globalAlpha = stage.alpha * (0.3 + 0.6 * v) * (1 - final)
            g.fillStyle = stage.c.ink
            g.fillRect(slotX, BY - h, BW / 128 - 0.8, h)
            g.restore()
          }
        }
      }
      if (cap > 0 && cap < 1) {
        const capY = BY - (barH * d.dive.threshold) / rawTop
        stage.line(BX, capY, BX + BW, capY, stage.c.mark, 1.5, Math.sin(Math.PI * cap))
      }
    }
    if (final > 0) {
      // the 128 numbers move under the pore's window, where the rival shows them
      stage.strip(d.dive.final, lerp(BX, T.x, hand), lerp(BY - 30, T.y + T.s + 34, hand), lerp(BW, T.s, hand), lerp(26, 20, hand), final)
      stage.text(c.labels.numbers128, BX, BY + 16, 12, 400, stage.c.ink2, final * (1 - easeOut(beat(t, HAND[0], HAND[0] + 400))))
    }
    return {}
  },
}
