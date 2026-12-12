// H78: what every story's scenes share to draw themselves from their time: H22's curves as CSS computes them, a beat's
// progress, and the poses that carry one placement onto another (a turn, one scale and a shift, as SIFT + geometry and
// Dense CNN fit them). A move between two computed poses is an illustration; the poses themselves are computed.
export { easeInOut, easeOut } from '../fingerprint/match-timeline'

export const clamp = (value: number, low = 0, high = 1): number => Math.min(high, Math.max(low, value))
/** How far a beat from `start` to `end` has come at `time`, from 0 to 1. */
export const beat = (time: number, start: number, end: number): number => clamp((time - start) / (end - start))
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k

/** x' = a x + c y + e, y' = b x + d y + f: probe pixels to reference pixels. */
export interface Pose { a: number; b: number; c: number; d: number; e: number; f: number }

export const IDENTITY: Pose = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

export function similarity(scale: number, degrees: number, x: number, y: number): Pose {
  const r = (degrees * Math.PI) / 180
  return { a: scale * Math.cos(r), b: scale * Math.sin(r), c: -scale * Math.sin(r), d: scale * Math.cos(r), e: x, f: y }
}

/** A 2 x 3 matrix as OpenCV returns it. */
export function fromMatrix(m: number[][]): Pose {
  return { a: m[0]![0]!, c: m[0]![1]!, e: m[0]![2]!, b: m[1]![0]!, d: m[1]![1]!, f: m[1]![2]! }
}

export function apply(pose: Pose, x: number, y: number): [number, number] {
  return [pose.a * x + pose.c * y + pose.e, pose.b * x + pose.d * y + pose.f]
}

const parts = (pose: Pose) => ({ s: Math.hypot(pose.a, pose.b), r: (Math.atan2(pose.b, pose.a) * 180) / Math.PI, x: pose.e, y: pose.f })

/** Between two poses by their turn (the short way), their scale (in log) and their shift. */
export function mix(from: Pose, to: Pose, k: number): Pose {
  if (k <= 0) return from
  if (k >= 1) return to
  const p = parts(from)
  const q = parts(to)
  const turn = ((q.r - p.r + 540) % 360) - 180
  return similarity(Math.exp(lerp(Math.log(p.s), Math.log(q.s), k)), p.r + turn * k, lerp(p.x, q.x, k), lerp(p.y, q.y, k))
}

/** The order of a wave outward from a point: each item's distance from it, scaled to 0..1. */
export function waveOrder(points: Array<readonly [number, number]>, cx: number, cy: number): Float32Array {
  const order = new Float32Array(points.length)
  let far = 1
  points.forEach(([x, y], index) => {
    order[index] = Math.hypot(x - cx, y - cy)
    far = Math.max(far, order[index]!)
  })
  for (let index = 0; index < order.length; index += 1) order[index] = order[index]! / far
  return order
}
