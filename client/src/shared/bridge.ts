// What the page may ask of the main process (H26): named server routes, the theme, and the links that
// opened the client (H32), nothing else.

export const ROUTES = {
  health: ['GET', '/api/health'],
  register: ['POST', '/api/register'],
  login: ['POST', '/api/login'],
  logout: ['POST', '/api/logout'],
  me: ['GET', '/api/me'],
  changePassword: ['POST', '/api/me/password'],
  changeTheme: ['POST', '/api/me/theme'],
  changeLanguage: ['POST', '/api/me/language'],
  deleteOwnAccount: ['POST', '/api/me/delete'], // H66: a user's own account, with its password
  requestReset: ['POST', '/api/password-reset'],
  // The main process adds the token of the link that opened the client to these two (H32).
  checkResetLink: ['POST', '/api/password-reset/check'],
  completeReset: ['POST', '/api/password-reset/complete'],
  accounts: ['GET', '/api/admin/accounts'],
  newAdministrator: ['POST', '/api/admin/administrators'],
  setStatus: ['POST', '/api/admin/accounts/{id}/status'],
  deleteAccount: ['POST', '/api/admin/accounts/{id}/delete'], // H66: a user account, with the administrator's password
  audit: ['GET', '/api/admin/audit'],
  attempts: ['POST', '/api/admin/attempts/search'], // H61: the filters travel in the body
  // H65: deleting from the history, with the administrator's password: one row, or every row its filters match.
  deleteAttempt: ['POST', '/api/admin/attempts/delete'],
  deleteAttempts: ['POST', '/api/admin/attempts/delete-matching'],
  reports: ['POST', '/api/admin/reports'], // H62: the filters and the PC's time zone in the body
  // H63: a method's threshold, one of THRESHOLD_METHODS in place of {method}: its preview, then the change.
  thresholdPreview: ['POST', '/api/admin/thresholds/{method}/preview'],
  changeThreshold: ['POST', '/api/admin/thresholds/{method}'],
  // H64: a new version of the combined test's policy: its preview over the stored tests, then the save.
  policyPreview: ['POST', '/api/admin/fusion/preview'],
  changePolicy: ['POST', '/api/admin/fusion/policy'],
  // H34: a finger's position, 1 to 10, in place of {finger}.
  deleteFingerprint: ['DELETE', '/api/fingerprint/fingers/{finger}'],
  fingerprintMethods: ['GET', '/api/fingerprint/methods'],
  // H48: the face. The page owns the camera; the server finds faces, checks taken images and enrols them.
  faceMethod: ['GET', '/api/face/method'],
  detectFace: ['POST', '/api/face/detect'],
  checkFace: ['POST', '/api/face/checks'],
  enrolFace: ['POST', '/api/face/enrolments'],
  deleteFace: ['DELETE', '/api/face/enrolment'],
  verifyFace: ['POST', '/api/face/verifications'], // H49
  identifyFace: ['POST', '/api/face/identifications'], // H50
  // H54: the voice. The page owns the microphone and records; the server checks recordings and enrols them.
  voiceMethod: ['GET', '/api/voice/method'],
  checkVoice: ['POST', '/api/voice/checks'],
  enrolVoice: ['POST', '/api/voice/enrolments'],
  deleteVoice: ['DELETE', '/api/voice/enrolment'],
  verifyVoice: ['POST', '/api/voice/verifications'], // H55
  identifyVoice: ['POST', '/api/voice/identifications'], // H56
  fusionMethod: ['GET', '/api/fusion/method'], // H60
} as const satisfies Record<string, readonly ['GET' | 'POST' | 'DELETE', string]>

export type RouteName = keyof typeof ROUTES

export const THEMES = ['system', 'light', 'dark'] as const
export type Theme = (typeof THEMES)[number]

// English is the default; Hebrew is the other choice (H31).
export const LANGUAGES = ['en', 'he'] as const
export type Language = (typeof LANGUAGES)[number]

// An answer of the server as the page sees it; `error` is the server's code, or one of the bridge's own:
// server_unreachable, unknown_route, invalid_request, unexpected.
export type ApiResult<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string; retryAfter?: number }

// H61: the administration area's attempt history. Outcomes only: no sample, probe or template ever comes, and the
// leader of a 1:N search is the user's own enrolment, another registered user's, or one no longer enrolled.
export type HistoryModality = 'fingerprint' | 'face' | 'voice'
export type HistoryLeader = 'own' | 'other' | 'gone'
export interface HistoryUser {
  username: string
  disabled: boolean
}
export interface HistoryAttempt {
  kind: 'attempt'
  id: string
  at: string
  user: HistoryUser | null
  modality: HistoryModality
  mode: 'verify' | 'identify'
  algorithm: string
  provisional: boolean
  score: number
  threshold: number
  accepted: boolean
  duration_ms: number
  source: 'device' | 'file'
  gallery_size: number | null
  leader: HistoryLeader | null
  capture_of: string | null
}
export interface HistoryPart {
  modality: HistoryModality
  algorithm: string
  score: number
  threshold: number
  accepted: boolean
  evidence: number
  capped: boolean
  points: number
  weight: number
}
export interface HistoryCombined {
  kind: 'combined'
  id: string
  at: string
  user: HistoryUser | null
  mode: 'verify' | 'identify'
  policy: number
  weights: Record<HistoryModality, number>
  budget: number
  score: number
  threshold: number
  accepted: boolean
  evidence: number
  duration_ms: number
  gallery_size: number | null
  leader: HistoryLeader | null
  parts: HistoryPart[]
}
export type HistoryRow = HistoryAttempt | HistoryCombined
export interface HistoryCursor {
  at: string
  id: string
}
export interface HistoryPage {
  rows: HistoryRow[]
  total: number
  next: HistoryCursor | null
}
export interface HistoryFilters {
  since?: string
  until?: string
  user?: string
  type?: HistoryModality | 'combined'
  mode?: 'verify' | 'identify'
  method?: 'opencv-sift' | 'sift-geometry' | 'dense-cnn' | 'pore-sift' | 'learned-pore' | 'sface' | 'ecapa-voxceleb'
  result?: 'accepted' | 'rejected'
  source?: 'device' | 'file'
}

// H62: the reports, one per method and one for the combined test. Sums only, counted by the server: no attempt,
// sample or name ever comes, and the leader of a 1:N search is told apart as in the history.
export type ReportMethod = NonNullable<HistoryFilters['method']>
// H63: the methods whose threshold an administrator sets, each on its scale.
export const THRESHOLD_METHODS = ['opencv-sift', 'sift-geometry', 'dense-cnn', 'pore-sift', 'learned-pore', 'sface', 'ecapa-voxceleb'] as const satisfies readonly ReportMethod[]
export interface ThresholdPreviewMode {
  n: number
  to_rejected: number // accepted (found, in 1:N) and no longer above the new value
  to_accepted: number // rejected (not found) and above it
}
export interface ThresholdPreview {
  code: ReportMethod
  threshold: number
  n: number
  verify: ThresholdPreviewMode
  identify: ThresholdPreviewMode
}
export interface ThresholdState {
  code: ReportMethod
  threshold: number
  threshold_provisional: boolean
  threshold_origin: string
  threshold_changed_at: string | null
}
export type ReportCode = ReportMethod | 'combined'
export type ReportDates = 'today' | 'week' | 'month'
export interface ReportFilters {
  dates?: ReportDates
  mode?: 'verify' | 'identify'
  source?: 'device' | 'file'
  zone: string // the PC's time zone, whose midnight starts each day
}
export interface ReportCounts {
  accepted: number // above the threshold (found, in 1:N), those led by another registered user included
  other: number // of them, searches led by another registered user's enrolment
  rejected: number
}
export interface ReportBar extends ReportCounts {
  k: number
  low: number // a bar holds the scores above `low` up to `high`; the first one also every score below it
  high: number
}
export interface ReportMode {
  n: number
  accepted: number
  rejected: number
  own: number
  other: number
  gone: number
  median_ms: number | null
  p90_ms: number | null // from 10 attempts on
  rescued?: number // the combined test's: the fingerprint alone not above its threshold, the test accepted
  stopped?: number // the fingerprint alone above it, the test not accepted
}
interface ReportBase {
  threshold: number
  n: number
  verify: ReportMode
  identify: ReportMode
  bars: ReportBar[]
  slots: ReportCounts[]
}
export interface MethodReport extends ReportBase {
  code: ReportMethod
  modality: HistoryModality
  scale: 'pairs' | 'similarity'
  provisional: boolean
  origin?: string // H63: where the threshold comes from, as stored
  changed_at?: string | null // when an administrator set it; null while it is the installed one
  earlier: Array<{ threshold: number; n: number }>
}
export interface CombinedReport extends ReportBase {
  code: 'combined'
  modality: 'combined'
  scale: 'points'
  policy: {
    id: number
    weights: Record<HistoryModality, number>
    budget: number
    threshold: number
    provisional: HistoryModality[]
    origin?: string // H64: where the version comes from, and when it was saved
    created_at?: string
  }
  earlier: Array<{ policy: number; threshold: number; n: number }>
}
// H64: a new version of the combined test's policy, and what it would have decided otherwise among the stored tests.
export interface PolicyPreviewMode extends ThresholdPreviewMode {
  unknown: number // identifications whose decision cannot be told: their finger's evidence reached its cap
}
export interface PolicyPreview {
  weights: Record<HistoryModality, number>
  threshold: number
  without_finger: number // the most a photo and a recording reach without a matching finger
  ratio: number // the combined likelihood ratio the threshold means
  n: number
  verify: PolicyPreviewMode
  identify: PolicyPreviewMode
  bars: ReportBar[] // the stored tests where the version would place them, coloured by its decisions
}
export interface PolicyState {
  id: number
  weights: Record<HistoryModality, number>
  budget: number
  threshold: number
  origin: string
  created_at: string
}
export type Report = MethodReport | CombinedReport
export interface ReportRange {
  from: string
  to: string
  unit: 'hour' | 'day' | 'week'
  slots: number
}
export interface ReportsAnswer {
  range: ReportRange
  reports: Report[]
}

export interface Account {
  id: string
  username: string
  email: string
  role: 'user' | 'admin'
  must_change_password: boolean
  theme: Theme
  language: Language
}

// A link that opened the client (H32), as the page learns of it: what it is for and the language of the
// message it came in. Its token stays in the main process, like the session's.
export interface OpenedLink {
  kind: 'reset-password'
  language: Language | null
}

// Fingerprint enrolment (H33): the server answers with one event after another while the finger is placed
// and lifted; the last is `saved` or `failed`. Images are PNG and arrays are little-endian, both in base64.
export interface Check {
  name: string
  passed: boolean
  detail: string
  score?: number | null
}

export const FINGERPRINT_ALGORITHMS = ['opencv-sift', 'sift-geometry', 'dense-cnn', 'learned-pore', 'pore-sift'] as const
export type FingerprintAlgorithm = (typeof FINGERPRINT_ALGORITHMS)[number]
// H71: the methods that count matched points (OpenCV SIFT and SIFT + geometry, on the same templates; H74: Dense CNN, on
// its grid); the others count pores.
export const countsPoints = (code: string): boolean => code === 'opencv-sift' || code === 'sift-geometry' || code === 'dense-cnn'
export interface FingerprintMethod {
  code: FingerprintAlgorithm
  threshold: number
  threshold_provisional: boolean
  threshold_origin: string
  threshold_changed_at?: string | null // H63: when an administrator set the threshold; null while it is the installed one
  available: boolean
}

export interface Pair {
  probe: number
  reference: number
  score: number | null
  accepted: boolean
}

export interface SealedLayout {
  length: number
  head: string
  tag: string
  magic: number
  version: number
  salt: number
  nonce: number
  ciphertext: number
  tag_bytes: number
}

export interface SavedTemplate {
  id: string
  sample_id: string
  placement: number
  algorithm: string
  version: string
  created_at: string
  keypoints: number
  points: string
  descriptors: string
  template_length: number
  sealed: SealedLayout
  /** H22, flow 3: where Pore SIFT found the pores of this capture, float32 x, y; null without Pore SIFT. */
  pores?: string | null
}

export interface SavedEnrolment {
  enrolment: { id: string; finger: number; created_at: string; replaced_previous: boolean }
  samples: Array<{ id: string; placement: number; captured_at: string; media_type: string; sealed_length: number; quality: number }>
  templates: SavedTemplate[]
  pairs: Pair[]
  threshold: number
  pending_methods: string[]
  prepared_methods?: Array<{ algorithm: string; templates: number }>
  referee?: string
  method_comparisons?: Array<{ algorithm: string; threshold: number; threshold_provisional: boolean; pairs: Pair[] }>
  not_kept: number[]
}

export type EnrolmentEvent =
  | { type: 'started'; finger: number; placements: number; quality_minimum: number; threshold: number; referee?: string; most_kept: number }
  | { type: 'place'; placement: number; kept: number }
  | { type: 'checking' } // H22, flow 3: the finger was captured and the capture is being checked
  // H73: a placement refused for its quality, or for its print's brightness (the press), with how to press again.
  | { type: 'rejected'; reason: 'quality' | 'press'; press?: PressAdvice; image: string; checks: Check[]; score: number | null; minimum: number }
  | { type: 'kept'; placement: number; image: string; checks: Check[]; keypoints: number; pairs: Pair[] }
  | { type: 'another_placement'; kept: number }
  | { type: 'matched'; placements: number[] } // H22, flow 3: the three that match each other
  | { type: 'lift' }
  | { type: 'templates'; algorithm: string; completed: number; total: number }
  | ({ type: 'saved' } & SavedEnrolment)
  | { type: 'failed'; error: string }

// H35, H43: the captured image and the caller's highest-scoring stored image can be shown with match coordinates.
export interface MatchViewData {
  placement: number
  reference_image: string
  count: number
  pairs: string // little-endian float32: probe x/y, reference x/y, one row per counted inlier
}

// H59: the capture an attempt compared: taken for it, or an earlier attempt's compared again (`reused`).
// `attempt_id` names the attempt that took it, and `at` when it was taken.
export interface CaptureOrigin {
  attempt_id: string
  at: string
  reused: boolean
}

export interface VerificationResult {
  attempt_id: string
  at: string
  finger: number
  algorithm: string
  score: number
  threshold: number
  threshold_origin: string
  threshold_changed_at?: string | null // H63: when an administrator set the threshold; null while it is the installed one
  threshold_provisional?: boolean
  accepted: boolean
  duration_ms: number
  comparisons: Array<{ placement: number; score: number; accepted: boolean; computed: boolean }>
  match_view?: MatchViewData
  capture: CaptureOrigin
  // H73: after a rejection, how the press differed from the enrolment's: the two prints' brightness, 0 black to 255 white.
  press?: { advice: PressAdvice; brightness: number; enrolment: number } | null
}

/** H73: how to press the finger next time, from the print's brightness. */
export type PressAdvice = 'lighter' | 'firmer'

export type VerificationEvent =
  | { type: 'started'; finger: number; threshold: number; quality_minimum: number; references: number; reused?: boolean }
  | { type: 'preparing_templates'; completed: number; total: number }
  | { type: 'place'; capture: number; maximum: number }
  | { type: 'checking' }
  | { type: 'rejected'; image: string; checks: Check[]; score: number | null; minimum: number }
  | { type: 'lift' }
  | { type: 'captured'; image: string; checks: Check[]; reused?: { attempt_id: string; at: string } }
  | { type: 'comparing'; completed: number; total: number }
  | { type: 'saving' }
  | ({ type: 'verified' } & VerificationResult)
  | { type: 'failed'; error: string }

// H41: other candidates have only a rank for this attempt, never a stable identifier or a sample.
export interface IdentificationResult {
  attempt_id: string
  at: string
  algorithm: FingerprintAlgorithm
  score: number
  threshold: number
  threshold_origin: string
  threshold_changed_at?: string | null // H63: when an administrator set the threshold; null while it is the installed one
  threshold_provisional: boolean
  accepted: boolean
  duration_ms: number
  gallery_size: number
  enrolments: number
  tied_leaders: number
  candidates: Array<{ rank: number; own: boolean; finger: number | null; score: number; accepted: boolean }>
  // H45: only for the caller's own highest-ranked print among the shown candidates.
  match_view?: MatchViewData & { rank: number; finger: number }
  capture: CaptureOrigin
}

export type IdentificationEvent =
  | { type: 'started'; algorithm: FingerprintAlgorithm; threshold: number; quality_minimum: number; gallery_size: number; enrolments: number; reused?: boolean }
  | { type: 'preparing_templates'; algorithm: FingerprintAlgorithm; completed: number; total: number }
  | { type: 'place'; capture: number; maximum: number }
  | { type: 'checking' | 'lift' | 'extracting' | 'saving' }
  | { type: 'rejected'; image: string; checks: Check[]; score: number | null; minimum: number }
  | { type: 'captured'; image: string; checks: Check[]; reused?: { attempt_id: string; at: string } }
  | { type: 'searching'; completed: number; total: number }
  | ({ type: 'identified' } & IdentificationResult)
  | { type: 'failed'; error: string }

// Flow 4 (H22, 2026-12-01): the new sample's embedding and the caller's own stored one shown beside it; the sum of
// the products of the two, made unit long, is the score. Never another user's (H18).
export interface EmbeddingValues {
  probe: number[]
  reference: number[]
}

// H48: a face as YuNet reports it, in the pixels of the image it was found in: its box (x, y, width, height),
// five landmarks (the eyes, the nose tip and the mouth's corners) and the detector's score.
export interface FaceBox {
  box: [number, number, number, number]
  landmarks: Array<[number, number]>
  score: number
}

export interface FaceDetection {
  width: number
  height: number
  faces: FaceBox[]
}

// The checks of a taken image: one_face (count), detector_score (score, minimum), inside, face_size (width, minimum).
export interface FaceCheck extends Check {
  count?: number
  minimum?: number
  width?: number
  // H51, a file's checks: file_type (kind) and image_size (width, height, minimum, maximum).
  kind?: string
  height?: number
  maximum?: number
}

// H51, H52: where the new image of a 1:1 or 1:N came from, its own size (compared on its own pixels), and the
// size of the copy that is stored (an image whose longer side is above 1920 pixels is stored scaled down to 1920).
export type FaceSource = 'device' | 'file'
export interface FaceSize {
  decoded: [number, number]
  stored: [number, number]
}

export interface FaceCheckResult extends FaceDetection {
  checks: FaceCheck[]
  passed: boolean
  aligned: string | null // SFace's 112 x 112 input, PNG in base64, when the image passed
}

export interface FaceMethod {
  code: 'sface'
  threshold: number
  threshold_provisional: boolean
  threshold_origin: string
  threshold_changed_at?: string | null // H63: when an administrator set the threshold; null while it is the installed one
  available: boolean
  images: number
  most_kept: number
  score_minimum: number
  width_minimum: number
  embedding_length: number
}

// Images are numbered in the order they were taken, from 1; probe is the later one.
export interface FacePair {
  probe: number
  reference: number
  score: number
  accepted: boolean
}

export interface FaceSaved {
  status: 'saved'
  enrolment: { id: string; created_at: string; replaced_previous: boolean }
  samples: Array<{ id: string; placement: number; captured_at: string; width: number; height: number; sealed_length: number; aligned: string }>
  templates: Array<{ id: string; sample_id: string; algorithm: string; version: string; embedding_length: number; values?: number[] }>
  pairs: FacePair[]
  threshold: number
  not_kept: number[]
}

export type FaceEnrolmentAnswer =
  | FaceSaved
  | { status: 'another'; pairs: FacePair[]; threshold: number; kept: number }
  | { status: 'failed'; error: string; pairs: FacePair[]; threshold: number; kept: number }

// H49: a face verification's answer. A rejected image made no attempt; a verified one was saved first.
export interface FaceVerificationResult {
  status: 'verified'
  attempt_id: string
  at: string
  score: number
  threshold: number
  threshold_origin: string
  threshold_changed_at?: string | null // H63: when an administrator set the threshold; null while it is the installed one
  threshold_provisional: boolean
  accepted: boolean
  duration_ms: number
  comparisons: Array<{ placement: number; score: number; accepted: boolean }>
  source: FaceSource
  size: FaceSize
  view: { placement: number; probe: string; reference: string; values?: EmbeddingValues } // aligned faces, PNG in base64
}

export type FaceVerificationAnswer = FaceVerificationResult | ({ status: 'rejected'; checks: FaceCheck[] } & FaceDetection)

// H50: a face identification's answer, saved first. Other candidates have only a rank for this attempt and no
// picture (H18); `view` is the caller's own enrolled face, when it is among the candidates shown.
export interface FaceIdentificationResult {
  status: 'identified'
  attempt_id: string
  at: string
  score: number
  threshold: number
  threshold_origin: string
  threshold_changed_at?: string | null // H63: when an administrator set the threshold; null while it is the installed one
  threshold_provisional: boolean
  accepted: boolean
  duration_ms: number
  gallery_size: number // the images (embeddings) searched
  enrolments: number
  tied_leaders: number
  candidates: Array<{ rank: number; own: boolean; score: number; accepted: boolean }>
  source: FaceSource
  size: FaceSize
  view?: { rank: number; placement: number; probe: string; reference: string; values?: EmbeddingValues } // aligned faces, PNG in base64
}

export type FaceIdentificationAnswer = FaceIdentificationResult | ({ status: 'rejected'; checks: FaceCheck[] } & FaceDetection)

// H54: the checks of a recording: length (seconds, minimum, maximum), speech (seconds, minimum, and above_noise
// in dB when speech was heard) and clipping (share, maximum).
export interface VoiceCheck extends Check {
  seconds?: number
  minimum?: number
  maximum?: number
  above_noise?: number
  share?: number
  format?: string // H57: a file's header (file_type, sample_rate, channels)
  encoding?: string
  rate?: number
  channels?: number
}

export interface VoiceCheckResult {
  checks: VoiceCheck[]
  passed: boolean
  duration: number
  speech: number
}

export interface VoiceMethod {
  code: 'ecapa-voxceleb'
  threshold: number
  threshold_provisional: boolean
  threshold_origin: string
  threshold_changed_at?: string | null // H63: when an administrator set the threshold; null while it is the installed one
  available: boolean
  recordings: number
  most_kept: number
  embedding_length: number
  sample_rate: number
  recording_seconds: number
  duration_minimum: number
  duration_maximum: number
  speech_minimum: number
  clipped_maximum: number
}

// Recordings are numbered in the order they were kept, from 1; probe is the later one.
export type VoicePair = FacePair

export interface VoiceSaved {
  status: 'saved'
  enrolment: { id: string; created_at: string; replaced_previous: boolean }
  samples: Array<{ id: string; placement: number; captured_at: string; duration_ms: number; sealed_length: number; checks: VoiceCheck[] }>
  templates: Array<{ id: string; sample_id: string; algorithm: string; version: string; embedding_length: number; values?: number[] }>
  pairs: VoicePair[]
  threshold: number
  not_kept: number[]
}

export type VoiceEnrolmentAnswer =
  | VoiceSaved
  | { status: 'another'; pairs: VoicePair[]; threshold: number; kept: number }
  | { status: 'failed'; error: string; pairs: VoicePair[]; threshold: number; kept: number }

// H57: a new recording comes from the microphone or from a file. For a file, `file` is what was read from its header,
// and the answer's `probe` is the recording compared (16 kHz, one channel, a WAV in base64), the caller's own.
export type VoiceSource = 'device' | 'file'

export interface VoiceFile {
  format: string // libsndfile's names: WAV, WAVEX, OGG or MP3
  subtype: string
  sample_rate: number
  channels: number
  seconds: number
}

interface VoiceOrigin {
  source: VoiceSource
  file?: VoiceFile
  probe?: string
}

export type VoiceRejected = { status: 'rejected'; source: VoiceSource; checks: VoiceCheck[]; file?: VoiceFile }

// H55: a voice verification's answer. A refused recording made no attempt; a verified one was saved first. `view`
// is the caller's own closest enrolled recording, a WAV in base64.
export interface VoiceVerificationResult extends VoiceOrigin {
  status: 'verified'
  attempt_id: string
  at: string
  score: number
  threshold: number
  threshold_origin: string
  threshold_changed_at?: string | null // H63: when an administrator set the threshold; null while it is the installed one
  threshold_provisional: boolean
  accepted: boolean
  duration_ms: number
  comparisons: Array<{ placement: number; score: number; accepted: boolean }>
  view: { placement: number; reference: string; values?: EmbeddingValues }
}

export type VoiceVerificationAnswer = VoiceVerificationResult | VoiceRejected

// H56: a voice identification's answer, saved first. Other candidates have only a rank for this attempt and no
// recording (H18); `view` is the caller's own closest enrolled recording, a WAV in base64, when it is among the
// candidates shown.
export interface VoiceIdentificationResult extends VoiceOrigin {
  status: 'identified'
  attempt_id: string
  at: string
  score: number
  threshold: number
  threshold_origin: string
  threshold_changed_at?: string | null // H63: when an administrator set the threshold; null while it is the installed one
  threshold_provisional: boolean
  accepted: boolean
  duration_ms: number
  gallery_size: number // the recordings (embeddings) searched
  enrolments: number
  tied_leaders: number
  candidates: Array<{ rank: number; own: boolean; score: number; accepted: boolean }>
  view?: { rank: number; placement: number; reference: string; values?: EmbeddingValues }
}

export type VoiceIdentificationAnswer = VoiceIdentificationResult | VoiceRejected

// H48: whether the laptop's own screen is in use. With the lid closed and external monitors on, Windows turns
// it off, and the built-in camera sees only the inside of the lid.
export interface DisplayState {
  internalDisplay: boolean
}

// H60: the combined test. Its policy shares the evidence of six orders of magnitude by the weights, and each
// modality's curve says where it comes from and whether it is provisional.
export const FUSION_MODALITIES = ['fingerprint', 'face', 'voice'] as const
export type FusionModality = (typeof FUSION_MODALITIES)[number]
export interface FusionMethod {
  policy: {
    id: number
    weights: Record<FusionModality, number>
    budget: number
    threshold: number
    calibration: Record<FusionModality, { provisional: boolean; origin: string }>
  }
  available: Record<FusionModality, boolean>
}
export interface FusionPart {
  modality: FusionModality
  algorithm: string
  score: number
  threshold: number
  accepted: boolean // the modality's own decision, alone
  compared: number
  evidence: number // log10 of the likelihood ratio, divided by `compared` and capped
  points: number
  weight: number
  provisional: boolean
  values?: number[] // the face's or the voice's new embedding, for the result's ring
}
// The face image and the voice recording the page took for the test, in base64, with when they were taken.
export interface FusionSamples {
  face?: { image: string; captured_at: string }
  voice?: { recording: string; captured_at: string }
}
export interface FusionResult {
  attempt_id: string
  at: string
  mode: 'verify' | 'identify'
  finger?: number
  score: number
  threshold: number
  accepted: boolean
  evidence: number
  duration_ms: number
  policy: number
  parts: FusionPart[]
  people?: number
  tied_leaders?: number
  leader?: { own: boolean; finger?: number }
  candidates?: Array<{ rank: number; own: boolean; score: number; accepted: boolean; finger?: number;
    points: Partial<Record<FusionModality, number>> }>
}
export type FusionEvent =
  | { type: 'started'; mode: 'verify' | 'identify'; modalities: FusionModality[]; weights: Record<FusionModality, number>;
    threshold: number; quality_minimum: number; finger?: number; people?: number }
  | { type: 'checking_sample'; modality: FusionModality }
  | { type: 'sample_rejected'; modality: FusionModality; checks: Check[] }
  | { type: 'place'; capture: number; maximum: number }
  | { type: 'checking' | 'lift' | 'comparing' | 'searching' | 'saving' }
  | { type: 'rejected'; image: string; checks: Check[]; score: number | null; minimum: number }
  | { type: 'captured'; image: string; checks: Check[] }
  | ({ type: 'verified' | 'identified' } & FusionResult)
  | { type: 'failed'; error: string }

// H67: the local server as the client starts it. `managed` is false while MBS_SERVER_URL names a server the client never
// starts (during development and in the offscreen check): the screens then ask the server themselves, as before.
export const SERVER_FAILURES = ['not_set_up', 'port_taken', 'exited', 'timeout', 'stopped'] as const
export type ServerFailure = (typeof SERVER_FAILURES)[number]
export interface ServerState {
  phase: 'starting' | 'ready' | 'failed'
  managed: boolean
  failure?: ServerFailure
  port?: number // where the server answers, or would
  lines?: string[] // the server's last lines when it ended or did not answer, for the failure's details
  log?: string // the file with its whole output
}

export interface MbsBridge {
  call<T = unknown>(route: RouteName, body?: unknown, id?: string): Promise<ApiResult<T>>
  // H67: the local server's state now and whenever it changes, and a new start after a failure.
  server(): Promise<ServerState>
  onServer(listener: (state: ServerState) => void): () => void
  startServer(): void
  // H48: the built-in screen's state now, and whenever it changes (the lid opened or closed).
  displays(): Promise<DisplayState>
  onDisplays(listener: (state: DisplayState) => void): () => void
  setTheme(theme: Theme): void
  // The link that opened the client since the last call, once; `onLink` tells when one arrives.
  takeLink(): Promise<OpenedLink | null>
  onLink(listener: () => void): () => void
  // A fingerprint enrolment (H33): resolves when it has ended, or at once with the server's refusal; its
  // events reach `onEnrolment` listeners. One at a time; `cancelEnrolment` stops it and the scanner.
  enrolFingerprint(finger: number): Promise<ApiResult<null>>
  cancelEnrolment(): void
  onEnrolment(listener: (event: EnrolmentEvent) => void): () => void
  // Each verification has a page-generated id, so a cancelled run cannot update a later screen (H35). With
  // `captureFrom`, an earlier attempt's capture is compared again instead of a new scan (H59).
  verifyFingerprint(finger: number, runId: string, algorithm?: FingerprintAlgorithm, captureFrom?: string): Promise<ApiResult<null>>
  cancelVerification(runId: string): void
  onVerification(runId: string, listener: (event: VerificationEvent) => void): () => void
  identifyFingerprint(runId: string, algorithm?: FingerprintAlgorithm, captureFrom?: string): Promise<ApiResult<null>>
  cancelIdentification(runId: string): void
  onIdentification(runId: string, listener: (event: IdentificationEvent) => void): () => void
  // H60: a combined test, 1:1 with the finger to place or 1:N without one; its events name their run.
  fuse(mode: 'verify' | 'identify', runId: string, finger: number | null, samples: FusionSamples): Promise<ApiResult<null>>
  cancelFusion(runId: string): void
  onFusion(runId: string, listener: (event: FusionEvent) => void): () => void
}
