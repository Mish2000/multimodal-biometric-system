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

// ---- H78 stage 2: the stories of Pore SIFT and Pore CNN (tools/method-stories/pores.py) ----

export type XY = [number, number]

/** A method's counted pairs on one comparison: probe x, y, reference x, y, and whether each joins the same spot of skin
 * (the generator's truth; always false for another finger). */
export interface PoreCounted { score: number; pairs: Pair[]; same: boolean[]; /** Both ends on the same real pore of the generator. */ pore: boolean[] }

/** One network state on the example: the look-alike question's answers (reference rows of the CNN template) and how many
 * are right, the method's count with its same-spot pairs, another finger's count, and the training round's grid. */
export interface PoreProgress {
  state: string
  right: number
  answers: number[]
  score: number
  same_spot: number
  pore_pairs: number
  other: number
  loss: number
  cross: number[][]
  /** The pairs the method counts on the example in this state: probe row, reference row (the CNN template's rows), same
   * spot (1 or 0), a real pore (1 or 0). */
  counted: Array<[number, number, number, number]>
}

export interface PoreSampleScores { across_median: number; different_median: number; different_max: number; example_percentile: number; other_percentile: number }

export interface PoreStory {
  schema: 1
  story: 'pores'
  display_side: number
  native_side: number
  images: Record<'reference' | 'probe' | 'other', { file: string; sha256: string; stem: string; centre: XY }>
  /** Every display image by name: reference, probe, other, heat, ppi1000, ppi500, dive, follow-probe, near-0..7,
   * round-raw-0..15, round-aug-0..15, layer-0..5. */
  files: Record<string, string>
  thresholds: Record<'pore-sift' | 'learned-pore', StoryThreshold>
  example: {
    rule: string | null
    stems: Record<'reference' | 'probe' | 'other', string>
    sample: { pairs: Record<'across' | 'different', number>; scores: Record<'pore-sift' | 'learned-pore', PoreSampleScores>;
      accepted: Record<'pore-sift' | 'learned-pore', Record<'across' | 'different', number>> } | null
  }
  /** The detector's spots on each print (native pixels). */
  spots: Record<'reference' | 'probe' | 'other', XY[]>
  detector: Record<string, { spots: number; on_pore: number; chance_on_pore: number; visible_pores: number; visible_found: number }>
  spot_px: number
  on_pore_px: number
  /** SIFT + geometry's similarity for the example pair (2 x 3, probe to reference): how the new capture is laid on the stored one. */
  pose: number[][]
  follow: { probe: number; twin: number; xy: XY; twin_xy: XY; rule: string }
  /** The followed pore's eight most alike stored descriptions by Pore SIFT: [spot index, squared distance]. */
  rival: { probe: number; twin: number; nearest: Array<[number, number]>; ratio: number; median: number; back_nearest_is_probe: boolean; back_ratio: number }
  /** SIFT's descriptor at the followed pore, replayed: x, y (px from the pore), direction (degrees), weighted magnitude. */
  dive: {
    hist_width: number
    radius: number
    samples: Array<[number, number, number, number]>
    raw: number[]
    threshold: number
    final: number[]
    centre_share: { pores: number; replica_equal: number; median: number; q1: number; q3: number; weight_alone: number }
  }
  question: {
    sift: { rows: number[]; partner: number[]; answer: number[]; right: number }
    /** The CNN template's rows are the spots whose window fits: rows of `probe_rows` and `reference_rows` index the spots. */
    cnn: { probe_rows: number[]; reference_rows: number[]; rows: number[]; partner: number[] }
  }
  counted: Record<'pore-sift/same' | 'pore-sift/other' | 'learned-pore/same' | 'learned-pore/other', PoreCounted>
  labels: { reference: XY[]; probe: XY[]; right: boolean[]; stats: Record<string, number | boolean> }
  round: { chosen: number[]; augmentation: Array<{ contrast: number; brightness: number; dx: number; dy: number; theta: number }>; seed: number }
  /** 'untrained' (a fresh initialisation), then the rerun's states by round: 0 is its start, the last the state it kept. */
  progression: PoreProgress[]
  states: number[]
  layers: number[][]
  follow_numbers: number[]
  record: { loss: Array<[number, number]>; validation: Array<[number, number]>; best: number; kept: number }
  /** The approved repeat of the training: how it compares with the original run (validation EERs by round, the loss at
   * round 100, the determinism probe: two runs of 100 rounds from the same start). */
  rerun: {
    probe: { loss_100: { run1: number; run2: number; rerun: number; original: number }; runs_agree: boolean; same_start_in_all_three: boolean } | null
    loss_100: [number, number]
    loss_max_abs_diff: number | null
    eer_identical: boolean
    eer: Array<[number, number]>
    best: number
    kept: number | null
    state_7000_vs_model_max_abs_diff: number
    loss: Array<[number, number]>
  }
  published: { source: string; rxj: Record<'pore-sift' | 'learned-pore', number>; qxj: Record<'pore-sift' | 'learned-pore', number>;
    rxj_pairs: [number, number]; training: { windows: number; pores: number; subjects: number; validation_subjects: number } }
  sources: Record<string, string>
  provenance: { research_commit: string; learned_model_sha256: string; opencv: string; numpy: string; builder: string; commit: string | null; built: string }
}
