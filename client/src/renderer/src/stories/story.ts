// H78: each method's story as a list of scenes (approved on 2026-12-12: one story per method, the shared scenes reused,
// each ending on the comparison of real sittings with a way into the sibling's story), and the one clock over them.
import { type AnyScene, familyOf, type MethodCode, type StoryFamily } from './scene'
import { PORE_STORIES, poreFacts } from './pores/stories'
import { alikeMutual, alikePlain } from './sift/alike'
import { direction, numbers } from './sift/dive'
import { lock } from './sift/lock'
import { otherGeometry } from './sift/other'
import { countPlain, otherPlain } from './sift/plain'
import { real } from './sift/real'
import { scales } from './sift/scales'
import { sittings } from './sift/sittings'
import type { SiftStory } from './types'

export { poreFacts }
export type { PoreFacts } from './pores/stories'

export const STORIES: Record<MethodCode, AnyScene[]> = {
  'opencv-sift': [sittings, scales, direction, numbers, alikePlain, countPlain, otherPlain, real],
  'sift-geometry': [sittings, scales, direction, numbers, alikeMutual, lock, otherGeometry, real],
  'pore-sift': PORE_STORIES['pore-sift'],
  'learned-pore': PORE_STORIES['learned-pore'],
}

/** The first scene of a story that its sibling does not share: where the sibling's control opens it. */
export const OWN_FROM = 4
const OWN: Record<StoryFamily, number> = { sift: OWN_FROM, pores: 2 }
export const ownFrom = (method: MethodCode): number => OWN[familyOf(method)]
/** The sibling of a method's story (the closing scene's control opens it). */
export const SIBLING: Record<MethodCode, MethodCode> = { 'opencv-sift': 'sift-geometry', 'sift-geometry': 'opencv-sift',
  'pore-sift': 'learned-pore', 'learned-pore': 'pore-sift' }

/** A scene's change is drawn over this time: the last frame of the scene before fades over the new one's first. */
export const CHANGE = 360

export interface Timeline { starts: number[]; total: number }

export function timeline(scenes: Array<{ duration: number }>): Timeline {
  const starts: number[] = []
  let at = 0
  for (const scene of scenes) {
    starts.push(at)
    at += scene.duration
  }
  return { starts, total: at }
}

/** The scene at story time `t` and the time within it. */
export function sceneAt(scenes: Array<{ duration: number }>, line: Timeline, t: number): { index: number; local: number } {
  let index = 0
  while (index + 1 < scenes.length && t >= line.starts[index + 1]!) index += 1
  return { index, local: Math.min(scenes[index]!.duration, Math.max(0, t - line.starts[index]!)) }
}

/** The numbers the scenes' info rows quote, each from the data file. */
export function facts(d: SiftStory) {
  const g = d.geometry.same
  const sample = d.example.sample
  return {
    keypoints: d.keypoints.length,
    probeKeypoints: d.images.probe.keypoints,
    octaves: d.detection.length,
    angle: d.dive.reference.angle.toFixed(1),
    peaks: d.dive.reference.orientation.peaks.map((p) => p.toFixed(1)).join(', '),
    samples: d.dive.reference.orientation.samples.length,
    gradients: d.dive.reference.descriptor.samples.length,
    windowMm: d.dive.reference.descriptor.window_mm.toFixed(1),
    distance: Math.round(d.dive.distance),
    clear: d.ratio.examples[0].methods,
    tie: d.ratio.examples[1].methods,
    plainPairs: d.plain.same.pairs.length,
    plainScore: d.plain.same.score,
    plainFunnels: d.plain.same.shared.filter((m) => m.length >= 3).length,
    otherPairs: d.plain.other.pairs.length,
    otherScore: d.plain.other.score,
    determinant: (d.plain.other.determinant ?? 0).toFixed(4),
    forward: g.forward.length,
    mutual: g.mutual.length,
    oneSided: g.forward.filter((row) => row[4] === 1).length,
    taken: g.forward.filter((row) => row[4] === 2).length,
    kept: g.score,
    rotation: (g.rotation ?? 0).toFixed(1),
    otherMutual: d.geometry.other.mutual.length,
    otherTrialsMin: Math.min(...(d.geometry.other.trials ?? []).slice(0, 5).map((trial) => trial.agree)),
    otherTrialsMax: Math.max(...(d.geometry.other.trials ?? []).slice(0, 5).map((trial) => trial.agree)),
    otherInliers: d.geometry.other.inliers,
    otherScale: (d.geometry.other.scale ?? 0).toFixed(2),
    scales: d.geometry.scales,
    percentilePlain: String(Math.round(sample?.across['opencv-sift']?.percentile ?? 0)),
    percentileGeometry: String(Math.round(sample?.across['sift-geometry']?.percentile ?? 0)),
    samplePairs: sample?.across['opencv-sift']?.pairs ?? 0,
    thresholds: { 'opencv-sift': d.thresholds['opencv-sift'].value, 'sift-geometry': d.thresholds['sift-geometry'].value },
    real: d.aggregates,
  }
}
export type StoryFacts = ReturnType<typeof facts>
