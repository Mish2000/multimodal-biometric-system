// H78, where Pore CNN's examples came from: no one marked the pores. The research aligned every pair of prints of a
// finger and took the window at the same place in the other (its own register(), run here on the synthetic pair): the
// plates part, and a link runs from each stored pore to its place in the new capture, a wave of 1,281 pairs. Each link
// settles into a faint trace with a dot at both ends, so the thousand stay a veil and the prints show through; the few
// that the generator says are not the same spot stay dark. The training itself used a million such windows from 80 people
// (published; no image of them appears). Then the veil clears and the eight pairs of the next scene's training round stay,
// their windows framed on both prints.
import { beat, clamp, easeInOut, easeOut } from '../motion'
import type { Scene } from '../scene'
import type { PoreStory } from '../types'
import { chosenLinks, homeWindows } from './round'
import { dots, drawMeeting, meeting, QUIET, strokes, waveOf } from './shared'

const PART = [400, 1600] as const
const LINK = [1800, 4800] as const
const RIGHT = [5000, 5600] as const
const SIZE = [6000, 6800] as const
const CHOSEN = [7600, 8600] as const
const CLEAR = [8200, 9200] as const
const NAMES = [9200, 9800] as const

export const labels: Scene<PoreStory> = {
  id: 'labels',
  duration: 10000,
  beats: [PART[1], LINK[1], RIGHT[1], SIZE[1], CLEAR[1], 10000],
  keys: [[0, PART[1]], [LINK[1], RIGHT[1]], [SIZE[1], CHOSEN[0]], [NAMES[1], 10000]],
  draw: (stage, t, c) => {
    const d = c.data
    // from the meeting of the scene before, the plates part
    const m = meeting(c, 1 - easeInOut(beat(t, PART[0], PART[1])))
    const clear = easeInOut(beat(t, CLEAR[0], CLEAR[1]))
    drawMeeting(stage, m, 1 - (1 - QUIET) * easeOut(beat(t, LINK[0], LINK[0] + 500)) * (1 - clear))
    const order = waveOf(d.labels.reference, () => d.labels.reference, d.images.reference.centre)
    const span = beat(t, LINK[0], LINK[1])
    const good: Array<[number, number, number, number, number]> = []
    const off: Array<[number, number, number, number, number]> = []
    const ends: Array<[number, number, number, number]> = []
    let shown = 0
    d.labels.reference.forEach(([rx, ry], i) => {
      // the link's own clock: it leaves at 0 and lands at 0.25, then settles into a faint trace
      const at = span * 1.4 - order[i]! * 0.4
      const k = easeOut(clamp(at / 0.25))
      if (k <= 0) return
      if (k >= 1) shown += 1
      const [px, py] = d.labels.probe[i]!
      const ax = m.R.x + rx * m.R.k
      const ay = m.R.y + ry * m.R.k
      const bx = m.P.x + px * m.P.k
      const by = m.P.y + py * m.P.k
      const head: [number, number, number, number] = [ax, ay, ax + (bx - ax) * k, ay + (by - ay) * k]
      if (d.labels.right[i]) {
        const settle = easeOut(clamp((at - 0.25) / 0.35))
        good.push([...head, 0.34 - 0.27 * settle])
        ends.push([ax, ay, 1.1, 0.5])
        if (k >= 1) ends.push([bx, by, 1.1, 0.5])
      } else off.push([...head, 0.9])
    })
    // the veil clears as one: its fade multiplies the whole batch
    strokes(stage, good, stage.c.mark, 0.8, 1 - clear)
    dots(stage, ends, stage.c.mark, 1 - clear)
    strokes(stage, off, stage.c.ink, 1.4, 1 - clear)
    // the eight pairs of the training round that comes next
    const chosen = easeOut(beat(t, CHOSEN[0], CHOSEN[1]))
    chosenLinks(stage, c, m.P, m.R, chosen)
    homeWindows(stage, c, m.P, m.R, chosen)
    const below = m.L.y + m.L.s + 44
    const a = easeOut(beat(t, LINK[0], LINK[0] + 400)) * (1 - clear)
    const w = stage.figure(shown, m.L.x1, below, 26, stage.c.ink, a)
    stage.text(c.labels.windowPairs, m.L.x1 + w + 10, below - 2, 13, 400, stage.c.ink2, a)
    const right = d.labels.right.filter(Boolean).length
    stage.text(c.labels.rightSpot(right.toLocaleString(stage.words.locale)), m.L.x1, below + 22, 12, 600, stage.c.markText,
      easeOut(beat(t, RIGHT[0], RIGHT[1])) * (1 - clear))
    const locale = stage.words.locale
    stage.text(c.labels.trainingSet(d.published.training.windows.toLocaleString(locale), d.published.training.pores.toLocaleString(locale),
      d.published.training.subjects), m.L.x2, below - 2, 13, 400, stage.c.ink, easeOut(beat(t, SIZE[0], SIZE[1])) * (1 - clear))
    // the prints' names, as the training round finds them
    const names = easeOut(beat(t, NAMES[0], NAMES[1]))
    stage.text(c.labels.newCapture, m.L.x1, m.L.y + m.L.s + 34, 13, 600, stage.c.ink2, names)
    stage.text(c.labels.stored, m.L.x2, m.L.y + m.L.s + 34, 13, 600, stage.c.ink2, names)
    return {}
  },
}
