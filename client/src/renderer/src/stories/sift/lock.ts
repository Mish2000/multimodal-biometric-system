// H78: SIFT + geometry's matching as scenes of its story. The look-alikes chosen both ways end the fifth scene
// ('alike-mutual', after the ratio test's examples), and the sixth ('lock') goes on from that very frame: the plates
// meet, RANSAC's trials search, the plate lands on the engine's pose, the front closes the kept pairs into rings, and
// the plates part into the result screen's threads. Both draw sift/scene7.ts's frames.
import type { Scene, SceneContext, SceneOut } from '../scene'
import type { Stage } from '../stage'
import { drawFrame7 } from './draw7'
import { layout } from './layout'
import { BEATS7, frame7, KEYS7, SCENE7 } from './scene7'

/** Where the mutual check has settled: the funnel reads "chose each other" and the 534 lines wait for the meeting. */
export const SETTLED = 3150
const HOLD = 400

export function drawMatching(stage: Stage, at: number, c: SceneContext): SceneOut {
  const frame = frame7(at, c.data, layout(c.W, c.H), stage.dark)
  drawFrame7(stage, frame, c.labels)
  return { count: { value: frame.count, score: c.data.geometry.same.score, method: 'sift-geometry', label: 'kept', alpha: frame.countAlpha,
    decided: frame.count >= c.data.geometry.same.score } }
}

/** The matching frame drawn at a time of the lock scene. */
export const lockFrame = (t: number): number => SETTLED + Math.max(0, t - HOLD)

export const lock: Scene = {
  id: 'lock',
  duration: HOLD + SCENE7.total - SETTLED,
  beats: [HOLD, ...BEATS7.filter((at) => at > SETTLED).map((at) => at - SETTLED + HOLD)],
  keys: KEYS7.filter(([from]) => from >= SCENE7.meet[0]).map(([from, shown]) => [from - SETTLED + HOLD, shown - SETTLED + HOLD] as [number, number])
    .map(([from, shown], index) => [index === 0 ? 0 : from, shown]),
  draw: (stage, t, c) => drawMatching(stage, lockFrame(t), c),
}
