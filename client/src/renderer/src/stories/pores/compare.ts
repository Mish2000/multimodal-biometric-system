// H78, the closing scene of both pore stories: the same pores and the same counting rule, two descriptions. Each method's
// pairs on the example as units (one a pair): the same spot of skin in the mark (a real pore found twice drawn deeper),
// chance look-alikes in the mist, each against its own threshold; then the research's published result on SD302, and the
// control that opens the sibling's story. The story's own method comes first.
import { beat, easeOut } from '../motion'
import type { Scene } from '../scene'
import type { PoreStory } from '../types'
import { NAMES } from './shared'

export const compare: Scene<PoreStory> = {
  id: 'compare',
  duration: 9000,
  beats: [3200, 4600, 9000],
  keys: [[0, 3200], [4600, 9000]],
  draw: (stage, t, c) => {
    const d = c.data
    const order: Array<'pore-sift' | 'learned-pore'> = c.method === 'pore-sift' ? ['pore-sift', 'learned-pore'] : ['learned-pore', 'pore-sift']
    const g = stage.g
    const x0 = Math.round(c.W * 0.08)
    const unit = Math.max(2.5, Math.min(4.2, (c.W * 0.62) / 190))
    const y0 = Math.round(c.H * 0.2)
    const rowH = Math.round(c.H * 0.3)
    const tarX = Math.round(c.W * 0.9)
    order.forEach((method, r) => {
      const counted = d.counted[`${method}/same`]
      const y = y0 + r * rowH
      const appear = easeOut(beat(t, 300 + r * 300, 900 + r * 300))
      const fill = easeOut(beat(t, 900 + r * 400, 2700 + r * 400))
      const own = r === 0
      stage.text(NAMES[method], x0, y - 16, 16, 600, own ? stage.c.ink : stage.c.ink2, appear)
      const same = counted.same.filter(Boolean).length
      const pores = counted.pore.filter(Boolean).length
      const units = [
        ...Array.from({ length: pores }, () => 'pore' as const),
        ...Array.from({ length: same - pores }, () => 'same' as const),
        ...Array.from({ length: counted.score - same }, () => 'chance' as const),
      ]
      if (g) {
        g.save()
        units.forEach((kind, i) => {
          const at = (i + 1) / units.length
          const v = fill >= at ? 1 : Math.max(0, (fill - at + 0.05) / 0.05)
          if (v <= 0) return
          g.globalAlpha = stage.alpha * appear * v * (kind === 'chance' ? 1 : kind === 'pore' ? 1 : 0.7)
          g.fillStyle = kind === 'chance' ? stage.c.mist : stage.c.mark
          g.fillRect(x0 + i * unit, y, Math.max(1, unit - 0.8), 26)
        })
        g.restore()
      }
      const end = x0 + units.length * unit
      stage.figure(Math.round(counted.score * fill), end + 14, y + 22, 26, own ? stage.c.ink : stage.c.ink2, appear)
      const words = easeOut(beat(t, 2800 + r * 300, 3300 + r * 300))
      stage.text(c.labels.sameSpot(same.toLocaleString(stage.words.locale), pores.toLocaleString(stage.words.locale)), x0, y + 48, 12, 600,
        stage.c.markText, words)
      stage.text(c.labels.chance((counted.score - same).toLocaleString(stage.words.locale)), x0, y + 66, 12, 400, stage.c.ink2, words)
      stage.text(`${d.published.rxj[method]} %`, tarX, y + 22, 26, 300, own ? stage.c.ink : stage.c.ink2, easeOut(beat(t, 3600, 4200)), 'right')
    })
    stage.text(c.labels.sd302, tarX, y0 - 40, 11, 400, stage.c.ink2, easeOut(beat(t, 3600, 4200)), 'right')
    return { sibling: easeOut(beat(t, 4600, 5000)) }
  },
}
