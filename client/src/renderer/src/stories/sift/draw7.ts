// H78: how the stage draws a frame of SIFT + geometry's matching (sift/scene7.ts): the two plates, the new capture laid
// over the stored one in the second ink by a computed pose, the lines, rings, dots and pins, the lock's front, and the
// words beside the plates (the look-alikes' funnel, the search's readout with one bar per trial, the tolerance's note).
import type { Plate, Stage } from '../stage'
import type { StageLabels } from '../scene'
import type { Frame, FrameLine } from './scene7'

/** The readout's width beside the stored plate: one bar for each of twelve trials. */
const BAR = 6
const BAR_GAP = 5
export const READOUT_W = 12 * (BAR + BAR_GAP) - BAR_GAP
const BARS_H = 56

export function drawLines(stage: Stage, lines: FrameLine[]): void {
  const g = stage.g
  if (g === null) return
  const c = stage.c
  g.save()
  g.lineCap = 'round'
  for (const line of lines) {
    if (line.alpha <= 0.003 || line.grow <= 0) continue
    g.globalAlpha = line.alpha * stage.alpha
    g.strokeStyle = line.role === 'candidate' ? c.ink2 : line.role === 'emphasis' || line.role === 'answer' ? c.ink : c.mark
    g.lineWidth = line.width
    const x2 = line.x1 + (line.x2 - line.x1) * line.grow
    const y2 = line.y1 + (line.y2 - line.y1) * line.grow
    const from = line.from ?? 0
    g.beginPath()
    if (from > 0) {
      // a part of the line only, such as an answer running back along it
      g.moveTo(line.x1 + (line.x2 - line.x1) * from, line.y1 + (line.y2 - line.y1) * from)
      g.lineTo(x2, y2)
    } else if (line.gap > 0) {
      // a line snapping in its middle: the gap opens from the centre of the whole line, and its halves fall back
      const m0 = 0.5 - line.gap / 2
      const m1 = 0.5 + line.gap / 2
      g.moveTo(line.x1, line.y1)
      const end0 = Math.min(m0, line.grow)
      g.lineTo(line.x1 + (line.x2 - line.x1) * end0, line.y1 + (line.y2 - line.y1) * end0)
      if (line.grow > m1) {
        g.moveTo(line.x1 + (line.x2 - line.x1) * m1, line.y1 + (line.y2 - line.y1) * m1)
        g.lineTo(x2, y2)
      }
    } else {
      g.moveTo(line.x1, line.y1)
      g.lineTo(x2, y2)
    }
    g.stroke()
  }
  g.restore()
}

export function drawFrame7(stage: Stage, frame: Frame, labels: StageLabels): void {
  const g = stage.g
  if (g === null) return
  const c = stage.c
  const ref = frame.reference
  const R: Plate = { x: ref.x, y: ref.y, s: ref.s, k: ref.s / 1000 }
  const reveal = frame.reveal
  stage.plate(ref.x, ref.y, ref.s, ref.alpha)
  stage.picture('reference', ref.x, ref.y, ref.s, ref.s, ref.alpha * frame.contrast)
  if (reveal !== null) {
    // inside the lock's front the stored print is whole again (its tint is opaque, so it covers the dimmed one)
    g.save()
    g.beginPath()
    g.arc(reveal.x, reveal.y, Math.max(0.5, reveal.r), 0, Math.PI * 2)
    g.clip()
    stage.picture('reference', ref.x, ref.y, ref.s, ref.s, ref.alpha)
    g.restore()
  }
  if (frame.probe && frame.probe.alpha > 0) {
    const p = frame.probe
    stage.plate(p.x, p.y, p.s, p.alpha)
    stage.picture('probe', p.x, p.y, p.s, p.s, p.alpha * frame.contrast)
  }
  // the best pose so far, as a faint dashed outline (an illustration: the pose itself is computed)
  if (frame.best?.was) stage.outline(frame.best.was.pose, R, c.ink2, frame.best.was.alpha, [4, 5], 1, 28)
  if (frame.best && frame.best.alpha > 0) stage.outline(frame.best.pose, R, c.ink2, frame.best.alpha, [4, 5], 1, 28)
  if (frame.overlay && frame.overlay.alpha > 0) {
    const o = frame.overlay
    if (o.lift > 0.01) {
      // lifted, it floats above the stored plate on a soft shadow: the shape is drawn far off the canvas and only its
      // shadow falls here, so the stored print under the glass keeps its own contrast
      const away = 4000
      g.save()
      if (o.clip) {
        g.beginPath()
        g.roundRect(R.x - 28, R.y - 28, R.s + 56, R.s + 56, 12)
        g.clip()
      }
      g.shadowColor = stage.dark ? 'rgba(0, 0, 0, 0.6)' : 'rgba(23, 26, 74, 0.22)'
      g.shadowBlur = 24 * o.lift * stage.dpr
      g.shadowOffsetX = away * stage.dpr
      g.shadowOffsetY = 10 * o.lift * stage.dpr
      g.translate(-away, 0)
      stage.outline(o.pose, R, c.surface, o.lift, null, 6)
      g.restore()
    }
    // the new capture's ridges in the second ink: off its pose they double the stored ridges, on it they fall on them;
    // while the lock's front spreads, they are whole inside it and dimmed outside, as the stored print is
    g.save()
    if (o.clip) {
      g.beginPath()
      g.roundRect(R.x - 10 - o.span, R.y - 10, R.s + 20 + o.span, R.s + 20, 12)
      g.clip()
    }
    if (reveal !== null) {
      g.save()
      g.beginPath()
      g.rect(0, 0, stage.width, stage.height)
      g.arc(reveal.x, reveal.y, Math.max(0.5, reveal.r), 0, Math.PI * 2)
      g.clip('evenodd')
      stage.placed('probe', o.pose, R, o.alpha * frame.contrast, c.ink2, false)
      g.restore()
      g.save()
      g.beginPath()
      g.arc(reveal.x, reveal.y, Math.max(0.5, reveal.r), 0, Math.PI * 2)
      g.clip()
      stage.placed('probe', o.pose, R, o.alpha, c.ink2, false)
      g.restore()
    } else stage.placed('probe', o.pose, R, o.alpha * frame.contrast, c.ink2, false)
    g.restore()
    if (o.edge > 0) stage.outline(o.pose, R, c.ink2, 0.7 * o.edge * Math.min(1, o.alpha / 0.7), null, 1.25, o.clip ? 12 : null)
  }
  g.save()
  if (frame.clip) {
    g.beginPath()
    g.roundRect(R.x - 10, R.y - 10, R.s + 20, R.s + 20, 12)
    g.clip()
  }
  drawLines(stage, frame.lines)
  g.restore()
  if (frame.front && frame.front.alpha > 0) {
    // the lock's front (an illustration of the order in which the pairs close)
    stage.clipped(R.x - 10, R.y - 10, R.s + 20, R.s + 20, () => stage.ring(frame.front!.x, frame.front!.y, Math.max(0.5, frame.front!.r), c.ink2, 1.5, frame.front!.alpha, false))
  }
  for (const ring of frame.rings) {
    stage.ring(ring.x, ring.y, ring.r, c.mark, 1.8, ring.alpha)
    if (ring.pulse > 0 && ring.pulse < 1) stage.ring(ring.x, ring.y, 4.6 + 8 * ring.pulse, c.mark, 1.2, (1 - ring.pulse) * 0.5, false)
  }
  for (const pin of frame.pins) if (pin.alpha > 0) stage.ring(pin.x, pin.y, 5.5, c.ink, 2, pin.alpha)
  for (const dot of frame.dots) if (dot.alpha > 0) stage.dot(dot.x, dot.y, 2.6, c.mark, dot.alpha)

  // words on the stage: small labels in the second ink, figures in light display type (Light Table 3)
  const rtl = stage.words.rtl
  const label = (value: string, x: number, y: number, size: number, weight: number, a: number) =>
    stage.text(value, rtl ? x + READOUT_W : x, y, size, weight, c.ink2, a, rtl ? 'right' : 'left')
  if (frame.funnel && frame.funnel.alpha > 0) {
    // under the new capture, where the count stands later: the look-alike lines on the stage, then those that chose
    // each other; the figure and its words run left to right in both languages, as the count's block does
    const f = frame.funnel
    const width = stage.figure(f.value, f.x, f.y + 30, 36, c.ink, f.alpha)
    const out = 1 - Math.min(1, f.chosen / 0.33)
    const inn = Math.max(0, (f.chosen - 0.33) / 0.67)
    if (out > 0) stage.text(labels.alike, f.x + width + 8, f.y + 30, 14, 600, c.ink2, f.alpha * out)
    if (inn > 0) stage.text(labels.chosen, f.x + width + 8, f.y + 30, 14, 600, c.ink2, f.alpha * inn)
  }
  if (frame.readout && frame.readout.alpha > 0) {
    const r = frame.readout
    label(labels.trial(r.trial), r.x, r.y + 12, 12, 600, r.alpha)
    if (r.agree !== null) {
      stage.figure(r.agree, rtl ? r.x + READOUT_W : r.x, r.y + 56, 40, c.ink, r.alpha * r.agreeAlpha, rtl ? 'right' : 'left')
      label(labels.agree, r.x, r.y + 78, 13, 600, r.alpha * r.agreeAlpha)
    }
    // one bar per trial, left to right in both languages (a chart, H43): its height is the pairs that agreed
    const top = Math.max(1, ...r.bars.map((bar) => bar.value))
    const base = r.y + 98 + BARS_H
    g.save()
    g.globalAlpha = r.alpha * stage.alpha
    g.fillStyle = c.mist
    g.fillRect(r.x, base, READOUT_W, 1)
    r.bars.forEach((bar, n) => {
      if (bar.grow <= 0) return
      const h = Math.max(2, (BARS_H * bar.value) / top) * bar.grow
      g.globalAlpha = r.alpha * stage.alpha * (bar.state === 'past' ? 0.55 : 1)
      g.fillStyle = bar.state === 'best' ? c.mark : bar.state === 'current' ? c.ink : c.ink2
      g.beginPath()
      g.roundRect(r.x + n * (BAR + BAR_GAP), base - h, BAR, h, [2, 2, 0, 0])
      g.fill()
    })
    g.restore()
    if (r.best > 0) label(labels.best(r.best), r.x, base + 22, 13, 400, r.alpha)
  }
  if (frame.note) label(labels.within('0.5'), frame.note.x, frame.note.y + 12, 13, 600, frame.note.alpha)
}
