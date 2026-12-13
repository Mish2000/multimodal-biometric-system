// H78, Pore CNN's training record (the research's own log of the run that made the system's model: an aggregate, not a
// sample). Two charts on one axis of rounds, never two scales on one chart (dataviz): the training loss every 100 rounds,
// and the error on the 20 validation people's whole prints (EER) every 1,000 rounds, where the round kept (7,000, 0.50 %)
// takes the mark and the stop after five checks without a gain is said. The repeat run whose states the story showed is
// the lighter line of the second chart.
import { beat, clamp, easeInOut, easeOut } from '../motion'
import type { Scene } from '../scene'
import type { PoreStory } from '../types'
import { fading } from './shared'

/** A line's points up to round `upto`, its last segment cut where the drawing has reached (so it grows smoothly). */
function upTo(points: Array<[number, number]>, upto: number): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (let i = 0; i < points.length; i += 1) {
    const [r, v] = points[i]!
    if (r <= upto) {
      out.push([r, v])
      continue
    }
    const before = points[i - 1]
    if (before && upto > before[0]) out.push([upto, before[1] + ((v - before[1]) * (upto - before[0])) / (r - before[0])])
    break
  }
  return out
}

const DRAW = [400, 3000] as const
const POINTS = [3000, 5000] as const
const KEPT = [5000, 6000] as const

export const record: Scene<PoreStory> = {
  id: 'record',
  duration: 9000,
  beats: [DRAW[1], POINTS[1], KEPT[1], 9000],
  keys: [[0, DRAW[1]], [POINTS[1], KEPT[1] + 600]],
  draw: (stage, t, c) => fading(stage, 1 - easeInOut(beat(t, 8300, 8950)), () => {
    const d = c.data
    const g = stage.g
    if (g === null) return {}
    const x0 = Math.round(c.W * 0.1)
    const w = Math.round(c.W * 0.78)
    const h = Math.round(Math.min(c.H * 0.3, 160))
    const y1 = Math.round(c.H * 0.1)
    const y2 = y1 + h + Math.round(c.H * 0.16)
    const maxRound = 12500
    const X = (r: number) => x0 + (w * r) / maxRound
    const a = easeOut(beat(t, 0, 500))
    const lmin = 0.3
    const lmax = 0.85
    const emax = 0.035
    const Y1 = (v: number) => y1 + h - (h * (v - lmin)) / (lmax - lmin)
    const Y2 = (v: number) => y2 + h - (h * v) / emax
    // recessive rules and their values
    for (const v of [0.3, 0.5, 0.7]) {
      stage.line(x0, Y1(v), x0 + w, Y1(v), stage.c.mist, 1, a)
      stage.text(v.toFixed(1), x0 - 10, Y1(v) + 4, 11, 400, stage.c.ink2, a, 'right')
    }
    for (const v of [0, 0.01, 0.02, 0.03]) {
      stage.line(x0, Y2(v), x0 + w, Y2(v), stage.c.mist, 1, a)
      stage.text(`${Math.round(v * 100)} %`, x0 - 10, Y2(v) + 4, 11, 400, stage.c.ink2, a, 'right')
    }
    for (const r of [0, 3000, 6000, 9000, 12000]) stage.text(r.toLocaleString(stage.words.locale), X(r), y2 + h + 20, 11, 400, stage.c.ink2, a, 'center')
    stage.text(c.labels.lossTitle, x0, y1 - 14, 13, 400, stage.c.ink, a)
    stage.text(c.labels.eerTitle, x0, y2 - 14, 13, 400, stage.c.ink, a)
    // the loss, drawn left to right (2 px, ink)
    // the pen starts and stops gently, so the lines' ends never jump
    const loss = upTo(d.record.loss, 12000 * easeInOut(beat(t, DRAW[0], DRAW[1])))
    g.save()
    g.globalAlpha = stage.alpha * a
    g.strokeStyle = stage.c.ink
    g.lineWidth = 2
    g.lineJoin = 'round'
    g.beginPath()
    loss.forEach(([r, v], i) => (i ? g.lineTo(X(r), Y1(v)) : g.moveTo(X(r), Y1(v))))
    g.stroke()
    // the repeat run's validation, a lighter line under the original's
    const reach = 12000 * easeInOut(beat(t, POINTS[0], POINTS[1]))
    const repeat = upTo(d.rerun.eer, reach)
    g.strokeStyle = stage.c.ink2
    g.globalAlpha = stage.alpha * a * 0.45
    g.lineWidth = 1.5
    g.beginPath()
    repeat.forEach(([r, v], i) => (i ? g.lineTo(X(r), Y2(v)) : g.moveTo(X(r), Y2(v))))
    g.stroke()
    // the original's validation points, one per 1,000 rounds
    const points = upTo(d.record.validation, reach)
    g.globalAlpha = stage.alpha * a
    g.strokeStyle = stage.c.ink
    g.lineWidth = 2
    g.beginPath()
    points.forEach(([r, v], i) => (i ? g.lineTo(X(r), Y2(v)) : g.moveTo(X(r), Y2(v))))
    g.stroke()
    g.restore()
    // each check's point grows in as the line reaches it; the kept one takes the mark over it
    const kept = easeOut(beat(t, KEPT[0], KEPT[1]))
    for (const [r, v] of d.record.validation) {
      const grow = easeOut(clamp((reach - r) / 500))
      if (grow <= 0) continue
      stage.dot(X(r), Y2(v), 4 * grow, stage.c.ink, a)
      if (r === d.record.kept && kept > 0) stage.dot(X(r), Y2(v), 4 + 2.5 * kept, stage.c.mark, a * kept)
    }
    if (kept > 0) {
      stage.line(X(d.record.kept), y1, X(d.record.kept), y2 + h, stage.c.mark, 1.4, 0.6 * kept)
      stage.text(c.labels.kept, X(d.record.kept) + 10, Y2(d.record.best) - 14, 12, 600, stage.c.markText, kept)
      stage.text(c.labels.stopped, X(12000), y2 + h + 40, 11, 400, stage.c.ink2, kept, 'right')
      const last = d.rerun.eer.at(-1)
      if (last) stage.text(c.labels.repeatLine, X(last[0]) + 8, Y2(last[1]) + 4, 11, 400, stage.c.ink2, kept * 0.9)
      const end = d.record.validation.at(-1)
      if (end) stage.text(c.labels.originalLine, X(end[0]) + 8, Y2(end[1]) + 4, 11, 600, stage.c.ink, kept)
    }
    return { tag: 'research' as const }
  }),
}
