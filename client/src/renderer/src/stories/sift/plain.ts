// H78, scenes 6 and 7 of OpenCV SIFT's story: how it counts, and what that rule does with another finger. Its look-alikes
// at the ratio 0.7 are drawn; several new spots may choose one stored spot (the funnels); the new capture is laid on the
// stored one and bent by the homography RANSAC found (cv2.warpPerspective, exact), and every pair whose ends then meet
// within 5 pixels is counted, however the print had to bend. With another finger the same rule bends the whole print
// into a point (H71's finding, computed on the fixed example, not searched for).
import { apply, beat, clamp, easeInOut, easeOut, lerp, similarity, waveOrder, type Pose } from '../motion'
import type { Scene, SceneContext, SceneOut } from '../scene'
import type { Stage } from '../stage'
import type { PlainComparison } from '../types'
import { layout, plateAt, type Layout } from './layout'

/** Where a homography carries a probe point (native pixels of the reference). */
function bend(h: number[][], x: number, y: number): [number, number] {
  const w = h[2]![0]! * x + h[2]![1]! * y + h[2]![2]!
  return [(h[0]![0]! * x + h[0]![1]! * y + h[0]![2]!) / w, (h[1]![0]! * x + h[1]![1]! * y + h[1]![2]!) / w]
}

/** The turn, scale and shift nearest to where the homography carries the probe's corners: for the motion only. */
function nearestSimilarity(corners: number[][]): Pose {
  const src = [[0, 0], [1000, 0], [1000, 1000], [0, 1000]] as const
  let sx = 0, sy = 0, tx = 0, ty = 0
  src.forEach(([x, y], i) => {
    sx += x
    sy += y
    tx += corners[i]![0]!
    ty += corners[i]![1]!
  })
  sx /= 4; sy /= 4; tx /= 4; ty /= 4
  let a = 0, b = 0, n = 0
  src.forEach(([x, y], i) => {
    const px = x - sx, py = y - sy, qx = corners[i]![0]! - tx, qy = corners[i]![1]! - ty
    a += px * qx + py * qy
    b += px * qy - py * qx
    n += px * px + py * py
  })
  const A = a / n, B = b / n
  return { a: A, b: B, c: -B, d: A, e: tx - (A * sx - B * sy), f: ty - (B * sx + A * sy) }
}

interface Beats { draw: [number, number]; funnel: [number, number] | null; meet: [number, number]; lock: [number, number]; part: [number, number] }

/** OpenCV SIFT's comparison of the new capture (or another finger) with the stored print, from its own timeline. */
function drawPlain(stage: Stage, t: number, c: SceneContext, P: PlainComparison, role: 'probe' | 'other', B: Beats, swap: number): SceneOut {
  const L: Layout = layout(c.W, c.H)
  const rows = P.pairs
  const centre = c.data.images[role].centre
  const order = waveOrder(rows.map((r) => [r[0], r[1]] as const), centre[0], centre[1])
  const draw = beat(t, B.draw[0], B.draw[1])
  const funnel = B.funnel ? easeInOut(beat(t, B.funnel[0], B.funnel[1])) : 0
  const meet = easeInOut(beat(t, B.meet[0], B.meet[1]))
  const part = easeInOut(beat(t, B.part[0], B.part[1]))
  const lock = easeInOut(beat(t, B.lock[0], B.lock[1]))
  const together = meet * (1 - part)
  const R = plateAt(L, lerp(L.x2, L.xo, together))
  const Pp = plateAt(L, lerp(L.x1, L.xo, together))
  const own = similarity(1, 0, (Pp.x - R.x) / R.k, 0)
  const h = P.homography
  const near = P.corners ? nearestSimilarity(P.corners) : own
  const strength = 1 - 0.4 * easeInOut(beat(t, B.draw[0], B.draw[0] + 600)) * (1 - easeOut(beat(t, B.lock[1], B.lock[1] + 600)))
  stage.printOn('reference', R, 1, strength)
  // the new capture on its own plate; from the meeting on, glass in the second ink, bent at the lock; as the plates part
  // it comes back onto its own plate while the glass goes (as in SIFT + geometry's scene)
  const glass = easeInOut(beat(meet, 0.35, 0.9)) * (1 - part)
  const onPlate = part > 0 ? part : t < B.meet[0] ? 1 : 1 - easeInOut(beat(meet, 0.45, 1))
  if (role === 'other' && swap < 1) stage.printOn('probe', Pp, onPlate * (1 - swap), strength)
  stage.printOn(role, Pp, onPlate * (role === 'other' ? swap : 1), strength)
  const pose = part > 0 ? own : mix2(own, near, meet)
  if (glass > 0 && lock < 1) {
    stage.placed(role, pose, R, 0.7 * glass * (1 - lock), stage.c.ink2, false)
    stage.outline(pose, R, stage.c.ink2, 0.6 * glass * (1 - lock))
  }
  const warp = role === 'probe' ? 'warp-same' : 'warp-other'
  if (glass > 0 && lock > 0 && P.warp) {
    // the homography's own bend of the whole print (exact), and its outline: the corners where it carries them
    const g = stage.g
    if (g) {
      g.save()
      g.beginPath()
      g.roundRect(R.x - 10, R.y - 10, R.s + 20, R.s + 20, 12)
      g.clip()
      g.globalCompositeOperation = stage.dark ? 'screen' : 'multiply'
      stage.picture(warp, R.x, R.y, R.s, R.s, 0.7 * glass * lock, stage.c.ink2, null)
      g.restore()
    }
    if (P.corners) {
      const square = [[0, 0], [1000, 0], [1000, 1000], [0, 1000]].map(([x, y]) => apply(near, x!, y!))
      const quad = square.map(([x, y], i) => [lerp(x, P.corners![i]![0]!, lock), lerp(y, P.corners![i]![1]!, lock)])
      stage.clipped(R.x - 28, R.y - 28, R.s + 56, R.s + 56, () => {
        const gg = stage.g!
        gg.save()
        gg.globalAlpha = 0.7 * glass * stage.alpha
        gg.strokeStyle = stage.c.ink2
        gg.lineWidth = 1.25
        gg.beginPath()
        quad.forEach(([x, y], i) => (i === 0 ? gg.moveTo(R.x + x! * R.k, R.y + y! * R.k) : gg.lineTo(R.x + x! * R.k, R.y + y! * R.k)))
        gg.closePath()
        gg.stroke()
        gg.restore()
      })
    }
  }
  const groups = P.shared.filter((members) => members.length >= 3)
  const inFunnel = new Set(groups.flat())
  const faint = stage.dark ? 0.4 : 0.3
  const locked = t >= B.lock[0]
  // the counted pairs turn to the mark as the bend starts, rather than at once
  const marked = easeOut(beat(t, B.lock[0], B.lock[0] + 300))
  // when each counted pair closes into a ring, outward from the capture's centre, and the count with it
  const ringAt = (i: number) => B.lock[0] + 300 + (B.lock[1] - B.lock[0] + 600) * order[i]!
  let count = 0
  const g = stage.g
  if (g) {
    g.save()
    // lines are clipped to the stored plate only while the plates lie on each other, so none is cut while they move
    const lying = t >= B.meet[1] && part === 0
    if (lying) {
      g.beginPath()
      g.roundRect(R.x - 10, R.y - 10, R.s + 20, R.s + 20, 12)
      g.clip()
    }
    rows.forEach(([px, py, rx, ry], i) => {
      const grow = clamp(draw * 1.8 - order[i]! * 0.8)
      if (grow <= 0) return
      const [qx, qy] = [R.x + rx * R.k, R.y + ry * R.k]
      let x1: number
      let y1: number
      let bx = 0
      let by = 0
      if (together <= 0.001 && part === 0) {
        x1 = Pp.x + px * Pp.k
        y1 = Pp.y + py * Pp.k
      } else {
        ;[bx, by] = apply(part > 0 ? near : pose, px, py)
        if (h && (lock > 0 || part > 0)) {
          const [hx, hy] = bend(h, px, py)
          const k = part > 0 ? 1 : lock
          bx = lerp(bx, hx, k)
          by = lerp(by, hy, k)
        }
        x1 = R.x + bx * R.k
        y1 = R.y + by * R.k
      }
      if (part > 0) {
        if (!P.counted[i]) return
        // parting: each ring lets go and the pair stretches into a thread, from where the bend carried it to its own plate
        const ox = Pp.x + px * Pp.k
        const oy = Pp.y + py * Pp.k
        stage.line(lerp(x1, ox, part), lerp(y1, oy, part), qx, qy, stage.c.mark, 1.2, 0.85)
        stage.ring(qx, qy, 4.6, stage.c.mark, 1.8, 1 - part)
        return
      }
      if (locked) {
        if (P.counted[i]) {
          const at = ringAt(i)
          if (t >= at) {
            stage.ring(qx, qy, lerp(2.6, 4.6, easeOut(beat(t, at, at + 260))), stage.c.mark, 1.8, 1)
            const pulse = beat(t, at, at + 420)
            if (pulse > 0 && pulse < 1) stage.ring(qx, qy, 4.6 + 8 * pulse, stage.c.mark, 1.2, (1 - pulse) * 0.5, false)
            count += 1
            return
          }
          if (marked < 1) stage.line(x1, y1, qx, qy, stage.c.ink2, 0.9, faint * (1 - marked))
          stage.line(x1, y1, qx, qy, stage.c.mark, lerp(0.9, 1.1, marked), 0.8 * marked)
          return
        }
        // a pair the bend does not carry within 5 pixels stays a stub and fades
        const a = faint * (1 - easeOut(beat(t, B.lock[1], B.lock[1] + 800)))
        stage.line(x1, y1, qx, qy, stage.c.ink2, 0.9, a)
        return
      }
      const end = together > 0.001 ? 1 : grow
      const ex = lerp(x1, qx, end)
      const ey = lerp(y1, qy, end)
      // a pair in a funnel darkens and thickens as the funnels are shown, and is one of the others again by the lock
      const shownFunnel = inFunnel.has(i) ? funnel * (1 - easeInOut(beat(meet, 0.4, 1))) : 0
      if (shownFunnel > 0) {
        if (shownFunnel < 1) stage.line(x1, y1, ex, ey, stage.c.ink2, 0.9, faint * (1 - shownFunnel))
        stage.line(x1, y1, ex, ey, stage.c.ink, lerp(0.9, 1.6, shownFunnel), 0.9 * shownFunnel)
      } else stage.line(x1, y1, ex, ey, stage.c.ink2, 0.9, faint)
    })
    g.restore()
  }
  if (funnel > 0 && meet < 1) {
    // the funnels: three or more new spots that chose one stored spot
    for (const members of groups) {
      const r = rows[members[0]!]!
      stage.ring(R.x + r[2] * R.k, R.y + r[3] * R.k, 9, stage.c.ink, 1.8, funnel * (1 - easeOut(clamp(meet / 0.4))))
    }
  }
  if (role === 'probe' && locked) {
    stage.text(c.labels.within('0.13'), R.x + R.s + 36, R.y + 22, 13, 600, stage.c.ink2, easeOut(beat(t, B.lock[0], B.lock[0] + 400)) * (1 - part))
  }
  const after = t >= B.lock[1] + 901
  return { count: { value: after || part > 0 ? P.score : count, score: P.score, method: 'opencv-sift', label: 'counted',
    alpha: easeOut(beat(t, B.lock[0] - 100, B.lock[0] + 250)), decided: after || part > 0 } }
}

/** Between two poses by their turn, scale and shift (motion only). */
function mix2(a: Pose, b: Pose, k: number): Pose {
  if (k <= 0) return a
  if (k >= 1) return b
  const pa = { s: Math.hypot(a.a, a.b), r: Math.atan2(a.b, a.a), x: a.e, y: a.f }
  const pb = { s: Math.hypot(b.a, b.b), r: Math.atan2(b.b, b.a), x: b.e, y: b.f }
  let dr = pb.r - pa.r
  dr = Math.atan2(Math.sin(dr), Math.cos(dr))
  const s = Math.exp(lerp(Math.log(pa.s), Math.log(pb.s), k))
  return similarity(s, ((pa.r + dr * k) * 180) / Math.PI, lerp(pa.x, pb.x, k), lerp(pa.y, pb.y, k))
}

const SAME: Beats = { draw: [400, 1500], funnel: [1700, 2500], meet: [2700, 3800], lock: [3900, 5100], part: [7000, 8200] }

export const countPlain: Scene = {
  id: 'count-plain',
  duration: 9600,
  beats: [SAME.draw[1], SAME.funnel![1], SAME.meet[1], SAME.lock[1] + 1800, SAME.part[1], 9600],
  keys: [[0, SAME.funnel![1]], [SAME.meet[0], SAME.lock[1] + 2600], [SAME.part[0], 9600]],
  draw: (stage, t, c) => drawPlain(stage, t, c, c.data.plain.same, 'probe', SAME, 1),
}

const OTHER: Beats = { draw: [1400, 2400], funnel: null, meet: [2600, 3400], lock: [3500, 4800], part: [6700, 7700] }

export const otherPlain: Scene = {
  id: 'other-plain',
  duration: 9000,
  beats: [1400, OTHER.draw[1], OTHER.meet[1], OTHER.lock[1] + 900, OTHER.part[1], 9000],
  keys: [[0, 1600], [OTHER.draw[0], OTHER.draw[1] + 100], [OTHER.meet[0], OTHER.lock[1] + 1500], [OTHER.part[0], 9000]],
  draw: (stage, t, c) => drawPlain(stage, t, c, c.data.plain.other, 'other', OTHER, easeInOut(beat(t, 400, 1300))),
}
