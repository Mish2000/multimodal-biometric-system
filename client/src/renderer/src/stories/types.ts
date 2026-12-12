// H78: the data file of a method's story (tools/method-stories), as the client reads it. Every element is computed by the
// system's engine code or the pinned research on synthetic prints; `sources` names where each part comes from, and
// `provenance` the research commit, the libraries and the build. Aggregates are published results, not samples.

/** Probe x, y and reference x, y, in native pixels (1000 ppi, H7). */
export type Pair = [number, number, number, number]
/** A look-alike pair and its fate: 0 mutual, 1 one-sided, 2 a place already taken. */
export type Candidate = [number, number, number, number, 0 | 1 | 2]

export interface Trial {
  /** The two mutual pairs that set the pose, by their index in `mutual`. */
  pairs: [number, number]
  scale: number
  rotation: number
  shift: [number, number]
  /** How many mutual pairs lie within the tolerance under this pose. */
  agree: number
}

export interface GeometryComparison {
  forward: Candidate[]
  mutual: Pair[]
  kept: boolean[]
  score: number
  rotation: number | null
  scale: number | null
  /** The engine's similarity (2 x 3), probe to reference. */
  model: number[][] | null
  plausible: boolean
  inliers: number
  residual?: number[]
  trials?: Trial[]
}

export interface PlainComparison {
  pairs: Pair[]
  counted: boolean[]
  score: number
  homography: number[][] | null
  residual?: number[]
  determinant?: number
  /** Where the homography carries the probe's corners (native pixels of the reference). */
  corners?: number[][]
  /** The probe carried by the homography into the reference's frame, at display size (white outside). */
  warp?: string | null
  /** Pairs that share one reference point (several new spots chose the same stored one), by index in `pairs`. */
  shared: number[][]
}

export interface StoryImage {
  file: string
  sha256: string
  set: string
  seed: number
  finger: number
  sitting: number
  placement: number
  pattern: string
  generator: string
  keypoints: number
  /** The print area's centre, native pixels. */
  centre: [number, number]
}

export interface StoryThreshold {
  value: number
  provisional: boolean
  origin: string
}

export interface SampleRow {
  pairs: number
  median: number
  accepted: number
  example: number
  percentile: number
}

/** One keypoint described by SIFT, replayed step by step (tools/method-stories/sift_replica.py). */
export interface Described {
  x: number
  y: number
  size: number
  angle: number
  octave: number
  layer: number
  index: number
  orientation: {
    centre: [number, number]
    radius: number
    /** i, j (octave pixels from the centre), weight, gradient direction (degrees), magnitude, bin. */
    samples: Array<[number, number, number, number, number, number]>
    hist: number[]
    peaks: number[]
    replica_error_deg: number
  }
  descriptor: {
    centre: [number, number]
    hist_width: number
    window_mm: number
    /** Column and row in the spot's own frame (cells), weight, gradient direction, magnitude. */
    samples: Array<[number, number, number, number, number]>
    raw: number[]
    threshold: number
    factor: number
    final: number[]
    replica_differences: number
  }
  /** The octave image the descriptor reads, around its centre (octave pixels). */
  crop: { x0: number; y0: number; side: [number, number]; to_original: number; file: string }
  /** The native print around the spot, for the deepest views. */
  native: { file: string; x0: number; y0: number; side: number }
}

export interface RatioMethod {
  nearest: number
  nearest_xy: [number, number]
  d1: number
  second: number
  second_xy: [number, number]
  d2: number
  ratio: number
  nearest_descriptor: number[]
  second_descriptor: number[]
}

export interface RatioExample {
  kind: 'clear' | 'tie'
  probe: number
  probe_xy: [number, number]
  probe_descriptor: number[]
  methods: Record<'opencv-sift' | 'sift-geometry', RatioMethod>
}

export interface Tally { accepted: number; of: number }

export interface SiftStory {
  schema: 2
  story: 'sift'
  display_side: number
  native_side: number
  images: Record<'reference' | 'probe' | 'other', StoryImage>
  thresholds: Record<'opencv-sift' | 'sift-geometry', StoryThreshold>
  example: {
    rule: string | null
    stems: Record<'reference' | 'probe' | 'other', string>
    sample?: { rule: string; accepted: string; across: Record<string, SampleRow>; different: Record<string, SampleRow> }
  }
  plain: { same: PlainComparison; other: PlainComparison; ratio: number; tolerance: number }
  geometry: { same: GeometryComparison; other: GeometryComparison; ratio: number; tolerance: number; scales: [number, number]; iterations: number; trial_seed: number }
  /** The stored print's keypoints: x, y, size, octave (from -1). */
  keypoints: Array<[number, number, number, number]>
  per_octave: Record<string, number>
  detection: Array<{ octave: number; sigma: number; file: string; side: number }>
  dive: { pair: number; rule: string; reference: Described; probe: Described; distance: number }
  ratio: { rule: string; examples: [RatioExample, RatioExample] }
  aggregates: { source: string; same: Record<'opencv-sift' | 'sift-geometry', Tally>; different: Record<'opencv-sift' | 'sift-geometry', Tally> }
  sources: Record<string, string>
  provenance: { research_commit: string; opencv: string; numpy: string; builder: string; commit: string | null; built: string }
}

/** The story's images by name (reference, probe, other, blur0..7, octave-*, native-*, warp-*), decoded before the first
 * frame. */
export type StoryImages = Record<string, HTMLImageElement>
