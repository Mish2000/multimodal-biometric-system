// H78, the closing scene of both SIFT stories: on real captures from different days (one person's, H71's published
// counts, not samples), each method accepted how many of 180 pairs of one finger, each at its own threshold. The story's
// own method comes first; the other follows, and a control opens its story.
import { beat, clamp, easeOut } from '../motion'
import type { MethodCode, Scene } from '../scene'

const NAMES: Record<MethodCode, string> = { 'opencv-sift': 'OpenCV SIFT', 'sift-geometry': 'SIFT + geometry' }
const FILL = [1200, 3400] as const
const SECOND = 500

export const real: Scene = {
  id: 'real',
  duration: 9000,
  beats: [FILL[1], FILL[1] + SECOND, 9000],
  keys: [[0, 9000]],
  draw: (stage, t, c) => {
    const order: MethodCode[] = c.method === 'opencv-sift' ? ['opencv-sift', 'sift-geometry'] : ['sift-geometry', 'opencv-sift']
    const cols = 30
    const gap = 3
    const sq = Math.max(6, Math.min(14, Math.floor((c.W * 0.58) / cols) - gap))
    const rowsH = 6 * (sq + gap)
    const block = rowsH + 82
    const bw = cols * (sq + gap)
    const x = Math.round((c.W - bw) / 2 - 70)
    const y0 = Math.round((c.H - 2 * block + 30) / 2)
    const g = stage.g
    order.forEach((method, r) => {
      const tally = c.data.aggregates.same[method]
      const y = y0 + r * block
      const appear = easeOut(beat(t, 300 + r * 200, 1100 + r * 200))
      const fill = easeOut(beat(t, FILL[0] + r * SECOND, FILL[1] + r * SECOND))
      const own = r === 0
      stage.text(NAMES[method], x, y - 16, 15, 600, own ? stage.c.ink : stage.c.ink2, appear)
      if (g) {
        // each accepted pair's square takes the mark as the fill reaches it, over the time of a few squares, so the fill
        // runs as one front rather than square by square
        const front = (tally.accepted + 3) * fill
        g.save()
        for (let i = 0; i < tally.of; i += 1) {
          const col = i % cols
          const row = Math.floor(i / cols)
          const sx = x + col * (sq + gap)
          const sy = y + row * (sq + gap)
          const taken = i < tally.accepted ? clamp((front - i) / 3) : 0
          const base = appear * stage.alpha * (own ? 1 : 0.8)
          if (taken < 1) {
            g.globalAlpha = base
            g.fillStyle = stage.c.mist
            g.beginPath()
            g.roundRect(sx, sy, sq, sq, 3)
            g.fill()
          }
          if (taken > 0) {
            g.globalAlpha = base * taken
            g.fillStyle = stage.c.mark
            g.beginPath()
            g.roundRect(sx, sy, sq, sq, 3)
            g.fill()
          }
        }
        g.restore()
      }
      const fx = x + bw + 32
      stage.figure(Math.round(tally.accepted * fill), fx, y + rowsH / 2 + 12, 44, own ? stage.c.ink : stage.c.ink2, appear)
      stage.text(c.labels.of(tally.of), fx, y + rowsH / 2 + 34, 13, 600, stage.c.ink2, appear)
    })
    stage.text(c.labels.realCaption, x, y0 + 2 * block - 34, 13, 400, stage.c.ink2, easeOut(beat(t, FILL[1], FILL[1] + 600)))
    return { tag: 'real', sibling: easeOut(beat(t, FILL[1] + SECOND, FILL[1] + SECOND + 400)) }
  },
}
