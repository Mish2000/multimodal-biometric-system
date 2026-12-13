// H78, Pore SIFT's rule, told on its own numbers: a pair counts only when no rival comes close, from both sides. The
// followed pore's window asks the stored print; its eight most alike stored windows line up, its twin first and a rival
// next, each with its distance (squared, as the research's code compares them). From the new capture's side the twin is
// 0.713 of the rival's distance, past the bar of 0.7; from the stored side the twin picks the pore back at 0.665. One side
// fails, so the pair is let go: the rule both pore methods count with is strict.
import { beat, clamp, easeInOut, easeOut } from '../motion'
import type { Scene } from '../scene'
import type { PoreStory } from '../types'
import { fading, followTile, tile } from './shared'

const ARRIVE = [400, 1600] as const
const BARS = [1600, 3000] as const
const FORWARD = [3200, 4800] as const
const BACK = [5000, 6400] as const
const LET_GO = [6600, 7800] as const
const CLEAR = [9700, 10400] as const

export const rival: Scene<PoreStory> = {
  id: 'rival',
  duration: 10500,
  beats: [ARRIVE[1], BARS[1], FORWARD[1], BACK[1], LET_GO[1], 10500],
  keys: [[0, BARS[1] + 100], [FORWARD[1], FORWARD[1] + 200], [BACK[1], BACK[1] + 200], [LET_GO[1], LET_GO[1] + 400]],
  draw: (stage, t, c) => fading(stage, 1 - easeInOut(beat(t, CLEAR[0], CLEAR[1])), () => {
    const d = c.data
    const W = c.W
    const { x: x0, y: y0, s: big } = followTile(W, c.H)
    // the pore's window and its 128 numbers, handed over by the dive
    tile(stage, 'follow-probe', x0, y0, big, 1, stage.c.ink2)
    stage.text(c.labels.pore, x0, y0 + big + 22, 12, 600, stage.c.ink2, easeOut(beat(t, 0, ARRIVE[0] + 400)))
    stage.strip(d.dive.final, x0, y0 + big + 34, big, 20, 1)
    // the eight most alike stored windows, in order, with their distances
    const n = 8
    const gap = 12
    const tx = x0 + big + 48
    const ts = Math.round(Math.min(92, (W - tx - 30 - gap * (n - 1)) / n))
    const ty = y0 + 14
    stage.text(c.labels.mostAlike, tx, ty - 16, 14, 400, stage.c.ink, easeOut(beat(t, ARRIVE[0], ARRIVE[1])))
    const far = d.rival.nearest[n - 1]![1] * 1.05
    const fall = easeInOut(beat(t, LET_GO[0], LET_GO[1]))
    for (let k = 0; k < n; k += 1) {
      const delay = ARRIVE[0] + 600 * easeOut(k / (n - 1))
      const v = easeOut(beat(t, delay, delay + 600))
      if (v <= 0) continue
      // the windows fade in where they stand: crisp pixels that slide would flicker
      const x = tx + k * (ts + gap)
      tile(stage, `near-${k}`, x, ty, ts, v, k === 0 ? stage.c.mark : null)
      const bar = easeOut(beat(t, BARS[0] + 80 * k, BARS[0] + 80 * k + 700))
      const w = (ts * d.rival.nearest[k]![1]) / far
      const g = stage.g
      if (g && bar > 0) {
        g.save()
        g.globalAlpha = stage.alpha * v
        g.fillStyle = k === 0 ? stage.c.mark : stage.c.mist
        g.beginPath()
        g.roundRect(x, ty + ts + 12, Math.max(2, w * bar), 8, 4)
        g.fill()
        g.restore()
      }
      if (k === 0) stage.text(c.labels.twin, x, ty + ts + 40, 12, 600, stage.c.markText, v * bar)
      if (k === 1) stage.text(c.labels.rival, x, ty + ts + 40, 12, 600, stage.c.ink2, v * bar)
    }
    // the link from the pore to its twin: it holds while the rule is asked, and falls when the pair is let go
    const link = easeOut(beat(t, BARS[1], BARS[1] + 500))
    if (link > 0) {
      const ax = x0 + big
      const ay = y0 + big / 2
      const bx = tx + 4
      const by = ty + ts / 2
      const g = stage.g
      if (g) {
        g.save()
        g.globalAlpha = stage.alpha * link * (1 - 0.75 * fall)
        g.strokeStyle = fall > 0.35 ? stage.c.ink2 : stage.c.mark
        g.lineWidth = 1.6
        g.beginPath()
        g.moveTo(ax, ay)
        g.quadraticCurveTo((ax + bx) / 2, ay + 70 * fall, bx, by + 36 * fall)
        g.stroke()
        g.restore()
      }
    }
    // the two checks: nearest against next, from the new side and from the stored side, against the bar of 0.7
    const rx = tx
    const rw = n * (ts + gap) - gap
    const bar = (y: number, value: number, k: number, label: string, a: number) => {
      if (a <= 0) return
      stage.text(label, rx, y - 12, 13, 400, stage.c.ink, a)
      const g = stage.g
      if (g === null) return
      g.save()
      g.globalAlpha = stage.alpha * a
      g.fillStyle = stage.c.mist
      g.beginPath()
      g.roundRect(rx, y, rw, 12, 6)
      g.fill()
      g.fillStyle = value < 0.7 ? stage.c.mark : stage.c.ink
      g.beginPath()
      g.roundRect(rx, y, Math.max(12, rw * value * k), 12, 6)
      g.fill()
      g.restore()
      stage.line(rx + rw * 0.7, y - 6, rx + rw * 0.7, y + 18, stage.c.mark, 2.2, a)
      stage.text('0.7', rx + rw * 0.7, y + 32, 12, 600, stage.c.markText, a, 'center')
      // the value fades in as the bar reaches it
      const shown = easeOut(clamp((k - 0.85) / 0.15))
      if (shown > 0) stage.text(value.toFixed(3), rx + rw * value + (value < 0.7 ? -8 : 8), y + 10, 12, 600, value < 0.7 ? stage.c.surface : stage.c.ink,
        a * shown, value < 0.7 ? 'right' : 'left')
    }
    const y1 = ty + ts + 96
    bar(y1, d.rival.ratio, easeInOut(beat(t, FORWARD[0] + 300, FORWARD[1])), c.labels.nearestNext, easeOut(beat(t, FORWARD[0], FORWARD[0] + 400)))
    bar(y1 + 70, d.rival.back_ratio, easeInOut(beat(t, BACK[0] + 300, BACK[1])), c.labels.fromStored, easeOut(beat(t, BACK[0], BACK[0] + 400)))
    const la = easeOut(beat(t, LET_GO[0] + 300, LET_GO[1]))
    stage.text(c.labels.letGo, rx, y1 + 150, 16, 400, stage.c.ink, la)
    return {}
  }),
}
