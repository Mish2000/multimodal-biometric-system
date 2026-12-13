// H78, Pore CNN's first scene of its own: a window becomes 128 numbers. The camera dives into the pore the story follows
// in the new capture; its 32 px window (0.81 mm) lifts off the print and passes through the network's layers, each drawn
// as the trained network's own responses to this window (16 of its maps), halving in size at the two strided layers, and
// the last layer folds into the 128 numbers the template keeps. The layers' outlines are an illustration.
import { beat, easeInOut, easeOut, lerp } from '../motion'
import type { Scene } from '../scene'
import type { PoreStory } from '../types'
import { layout, plateAt } from '../sift/layout'
import { tile } from './shared'

const DIVE = [400, 1600] as const
const LAYERS = [2200, 6800] as const
const FOLD = [7000, 8400] as const
const LEAVE = [8600, 9200] as const
const RETURN = [8800, 9800] as const

export const network: Scene<PoreStory> = {
  id: 'network',
  duration: 10000,
  beats: [DIVE[1], LAYERS[1], FOLD[1], 10000],
  keys: [[0, DIVE[1] + 200], [LAYERS[1], LAYERS[1]], [FOLD[1], FOLD[1] + 200]],
  draw: (stage, t, c) => {
    const d = c.data
    const L = layout(c.W, c.H)
    const P = plateAt(L, L.x1)
    const R = plateAt(L, L.x2)
    const z = easeInOut(beat(t, DIVE[0], DIVE[1])) * (1 - easeInOut(beat(t, RETURN[0], RETURN[1])))
    const leave = 1 - easeOut(beat(t, LEAVE[0], LEAVE[1]))
    const [fx, fy] = d.follow.xy
    const big = Math.round(Math.min(c.H * 0.34, 170))
    const wx = Math.round(c.W * 0.04)
    const wy = Math.round(c.H / 2 - big / 2 - 30)
    // the plates step back while the window rises from its place on the new capture
    stage.printOn('reference', R, 1 - z)
    stage.printOn('probe', P, 1 - easeOut(beat(z, 0.3, 0.8)))
    const hs = 32 * P.k
    const x = lerp(P.x + fx * P.k - hs / 2, wx, z)
    const y = lerp(P.y + fy * P.k - hs / 2, wy, z)
    // the window lands back in its print and melts into it
    tile(stage, 'follow-probe', x, y, lerp(hs, big, z), easeOut(beat(t, 200, 700)) * (1 - easeOut(beat(t, RETURN[1] - 200, RETURN[1] + 150))), stage.c.ink2)
    stage.text(c.labels.window('0.81'), wx, wy + big + 22, 12, 400, stage.c.ink2, easeOut(beat(z, 0.8, 1)))
    // the layers, each a stack of the trained network's maps for this window
    const sizes = d.layers.map((shape) => shape[1]!)
    const unit = Math.round(Math.min(c.H * 0.28, 132) / 32)
    let lx = wx + big + 44
    const count = d.layers.length
    for (let i = 0; i < count; i += 1) {
      const side = Math.max(40, Math.round((unit * 32 * sizes[i]!) / 32) * 1)
      const delay = LAYERS[0] + ((LAYERS[1] - LAYERS[0] - 700) * i) / (count - 1)
      // each layer fades in where it stands, gently (crisp maps that slide would flicker)
      const v = easeInOut(beat(t, delay, delay + 700))
      const fold = easeInOut(beat(t, FOLD[0], FOLD[1]))
      const sx = lx
      const sy = Math.round(c.H / 2 - side / 2 - 30)
      const g = stage.g
      if (g && v > 0) {
        for (let depth = 3; depth >= 1; depth -= 1) {
          g.save()
          g.globalAlpha = stage.alpha * v * (1 - 0.7 * fold) * 0.9 * leave
          g.fillStyle = stage.c.surface
          g.strokeStyle = stage.c.mist
          g.lineWidth = 1
          g.beginPath()
          g.roundRect(sx + depth * 5, sy - depth * 5, side, side, 6)
          g.fill()
          g.stroke()
          g.restore()
        }
      }
      tile(stage, `layer-${i}`, sx, sy, side, v * (1 - 0.7 * fold) * leave)
      stage.text(c.labels.filters(d.layers[i]![0]!), sx, sy + side + 22, 11, 400, stage.c.ink2, v * (1 - fold))
      lx += side + 26
    }
    // the last layer folds into the 128 numbers (their strength: the numbers are signed)
    const fa = easeOut(beat(t, FOLD[0] + 400, FOLD[1])) * leave
    if (fa > 0) {
      const values = d.follow_numbers.map((v) => Math.abs(v))
      const bx = wx + big + 44
      const bw = Math.min(c.W - bx - 30, 640)
      const by = Math.round(c.H / 2 + c.H * 0.2)
      stage.strip(values, bx, by, bw, 26, fa)
      stage.text(c.labels.numbers128, bx, by + 46, 12, 400, stage.c.ink2, fa)
    }
    return {}
  },
}
