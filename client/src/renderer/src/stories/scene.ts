// H78: what a scene of a method's story is. A scene is a function of its own time: from (time, data, stage size) it draws
// its frame on the stage and says what the chrome around the stage shows at that moment (the count's block, the tag,
// the control to the sibling story). One clock runs the whole story; a scene never keeps state between frames.
import type { Stage } from './stage'
import type { PoreStory, SiftStory } from './types'

export type MethodCode = 'opencv-sift' | 'sift-geometry' | 'pore-sift' | 'learned-pore'
export type SiftMethod = 'opencv-sift' | 'sift-geometry'
/** Which data file a method's story draws from (stage 1: the SIFT methods; stage 2: the pore methods). */
export type StoryFamily = 'sift' | 'pores'
export const familyOf = (method: MethodCode): StoryFamily => (method === 'pore-sift' || method === 'learned-pore' ? 'pores' : 'sift')

/** The count's block under the stage, as on the 1:1 result: the figure, its rail, the method's threshold and the verdict
 * the moment the count decides it (H22). */
export interface CountState {
  value: number
  /** The engine's score for this pair, which the count ends on; it sizes the rail. */
  score: number
  method: MethodCode
  label: 'kept' | 'counted'
  alpha: number
  /** The count is final: a count at or below the threshold is said ("No match") from here on. */
  decided: boolean
}

export interface SceneOut {
  count?: CountState | null
  tag?: 'synthetic' | 'real' | 'research'
  /** How much the control that opens the sibling story shows (the closing scene). */
  sibling?: number
}

/** The stage's own words in the current language (texts.story.stage). */
export interface StageLabels {
  newCapture: string
  stored: string
  sitting: [string, string]
  spots: string
  blur: string
  direction: string
  mm: string
  nearest: string
  next: string
  difference: string
  trial: (n: number) => string
  agree: string
  best: (n: number) => string
  within: (mm: string) => string
  alike: string
  chosen: string
  bestPose: string
  tooSmall: string
  realCaption: string
  of: (n: number) => string
  // stage 2, the pore stories
  ppi: (n: string) => string
  spotsMarked: string
  across: (mm: string) => string
  pore: string
  notTurned: (mm: string) => string
  mostAlike: string
  twin: string
  rival: string
  nearestNext: string
  fromStored: string
  letGo: string
  window: (mm: string) => string
  numbers128: string
  untrained: string
  start: string
  round: (n: string) => string
  kept: string
  foundTwin: (n: string) => string
  ringLegend: string
  poreLegend: string
  threadLegend: string
  sameSpot: (n: string, pores: string) => string
  chance: (n: string) => string
  windowPairs: string
  rightSpot: (n: string) => string
  trainingSet: (windows: string, pores: string, people: number) => string
  storedWindows: string
  newWindows: string
  likeness: string
  stranger: string
  identical: string
  different: string
  pull: string
  push: string
  oneRound: string
  manyRounds: string
  lossRound: string
  twinsNearest: (n: number) => string
  lossTitle: string
  eerTitle: string
  stopped: string
  sd302: string
  otherFinger: string
  counted: string
  repeatLine: string
  filters: (n: number) => string
  originalLine: string
}

export interface SceneContext<D = SiftStory> {
  data: D
  W: number
  H: number
  method: MethodCode
  labels: StageLabels
}

export interface Scene<D = SiftStory> {
  id: SceneId
  duration: number
  /** Where a press on the stage completes the current beat, within the scene (H22: a press plays out what is left). */
  beats: number[]
  /** Reduced motion: from this time within the scene, show the frame at that time; changed by fades. */
  keys: Array<[number, number]>
  /** How long the scene before's last frame fades over this one's first (story.ts's CHANGE when not set). */
  enter?: number
  draw(stage: Stage, t: number, c: SceneContext<D>): SceneOut
}

/** A scene of either family; a story's scenes all draw from its family's data. */
export type AnyScene = Scene<SiftStory> | Scene<PoreStory>

export type SceneId = 'sittings' | 'scales' | 'direction' | 'numbers' | 'alike-plain' | 'alike-mutual' | 'count-plain' | 'lock'
  | 'other-plain' | 'other-geometry' | 'real'
  | 'levels' | 'detector' | 'sift-pore' | 'rival' | 'count-sift' | 'other-sift' | 'network' | 'before' | 'labels' | 'round'
  | 'record' | 'learning' | 'count-cnn' | 'compare'
