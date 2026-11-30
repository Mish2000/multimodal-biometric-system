/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter } from 'react-router'
import { MotionGlobalConfig } from 'motion/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Account, ApiResult, DisplayState, FaceIdentificationResult, FaceVerificationResult, EnrolmentEvent, HistoryCombined, HistoryCursor, HistoryFilters, HistoryPage, HistoryRow, Language, MbsBridge, OpenedLink, MethodReport, Report, ReportBar, ReportFilters, ReportMode, ReportsAnswer, RouteName, Theme, VerificationEvent, FingerprintAlgorithm, FusionEvent, FusionSamples, IdentificationEvent, VoiceEnrolmentAnswer, VoiceIdentificationResult, VoiceMethod, VoiceSaved, VoiceVerificationResult } from '../../shared/bridge'
import { App } from './App'
import { TEXTS } from './texts'
import { FaceIdentificationView } from './face/FaceIdentification'
import { FaceVerificationView } from './face/FaceVerification'
import { Fusion } from './pages/Fusion'
import { SessionProvider } from './session'
import type { PanelProps } from './voice/MicrophonePanel'
import { VoiceEnrolment, type KeptRecording } from './voice/VoiceEnrolment'
import { VoiceIdentification, VoiceIdentificationView } from './voice/VoiceIdentification'
import { VoiceResult } from './voice/VoiceResult'
import { VoiceVerification } from './voice/VoiceVerification'
import { base64Of, wavBytes } from './voice/wav'

// The direction of the screens is the app's container's; the page's root stays left to right (session.tsx).
const appDirection = () => document.querySelector('.app')?.getAttribute('dir')

// Light Table 3's motion completes at once in the tests; what it shows at its end is what is checked.
MotionGlobalConfig.skipAnimations = true

interface Stored extends Account {
  password: string
  status: 'active' | 'disabled'
  phone: string
}

const view = ({ password: _password, status: _status, phone: _phone, ...account }: Stored): Account => account

// The server as the page sees it through the bridge, in memory: as much of the API as the screens use. The
// reset link's token stays in the main process, so here a link simply names its account.
type HistoryAsk = HistoryFilters & { after?: HistoryCursor }

class FakeServer implements MbsBridge {
  // H61: what the attempt history was asked, and what it answers.
  historyAsked: HistoryAsk[] = []
  history: (ask: HistoryAsk) => HistoryPage = () => ({ rows: [], total: 0, next: null })
  // H62: what the reports were asked, and what they answer.
  reportsAsked: ReportFilters[] = []
  reports: (ask: ReportFilters) => ReportsAnswer = () => reportsAnswer()
  // H63: the thresholds' previews asked and the changes saved; the audit log and the face card's threshold.
  thresholdPreviews: Array<{ code: string | undefined; threshold: number }> = []
  thresholdChanges: Array<Record<string, unknown>> = []
  thresholdTaken = false // H63: another administrator changed the threshold first
  auditEntries: Array<Record<string, unknown>> = [
    { at: '2026-10-22T09:00:00+00:00', administrator: 'admin', action: 'first_administrator', target: 'admin' }]
  faceThreshold: { threshold: number; threshold_origin: string; threshold_changed_at: string | null } = {
    threshold: 0.363, threshold_origin: "OpenCV's SFace sample, cosine similarity", threshold_changed_at: null }
  accounts: Stored[] = []
  current: Stored | null = null
  up = true
  themes: Theme[] = []
  resets: Array<Record<string, string>> = []
  opened: OpenedLink | null = null
  linked: Stored | null = null
  private listeners = new Set<() => void>()
  // Fingerprint enrolment (H33): the events the next enrolment sends, the enrolled fingers, and what was asked.
  enrolment: EnrolmentEvent[] = []
  fingers: number[] = []
  enrolments: number[] = []
  cancelled = 0
  private enrolmentListeners = new Set<(event: EnrolmentEvent) => void>()
  verification: VerificationEvent[] = []
  verifications: Array<{ finger: number; runId: string; algorithm: FingerprintAlgorithm; captureFrom?: string }> = []
  verificationCancels: string[] = []
  poreAvailable = true
  learnedAvailable = true
  private verificationListeners = new Map<string, (event: VerificationEvent) => void>()
  identification: IdentificationEvent[] = []
  identifications: string[] = []
  identificationMethods: FingerprintAlgorithm[] = []
  identificationCaptures: Array<string | undefined> = [] // H59
  identificationCancels: string[] = []
  private identificationListeners = new Map<string, (event: IdentificationEvent) => void>()
  // The face (H48): its enrolment state, whether the engine is set up, and deletions asked for.
  face: { enrolled: boolean; enrolled_at?: string } = { enrolled: false }
  faceAvailable = true
  faceDeletes = 0
  faceVerifications = 0
  faceIdentifications = 0
  faceSent: Array<{ image: string; source: string }> = [] // H51
  // The voice (H54): its enrolment state, whether the engine is set up, the recordings checked, the enrolments
  // asked for with how many recordings, the answers the next enrolments give, and deletions.
  voice: { enrolled: boolean; enrolled_at?: string } = { enrolled: false }
  voiceAvailable = true
  voiceChecked: string[] = []
  voiceEnrolments: number[] = []
  voiceAnswers: VoiceEnrolmentAnswer[] = []
  voiceDeletes = 0
  voiceVerifications = 0
  voiceIdentifications = 0 // H56
  voiceIdentifyErrors: string[] = [] // the errors the next identifications answer with
  voiceSent: Array<{ recording: string; source: string }> = [] // H57

  // H60: the events the next combined test sends, and the tests asked for.
  fusion: FusionEvent[] = []
  fusions: Array<{ mode: 'verify' | 'identify'; runId: string; finger: number | null; samples: FusionSamples }> = []
  fusionCancels: string[] = []
  private fusionListeners = new Map<string, (event: FusionEvent) => void>()

  fuse = async (mode: 'verify' | 'identify', runId: string, finger: number | null, samples: FusionSamples): Promise<ApiResult<null>> => {
    this.fusions.push({ mode, runId, finger, samples })
    for (const event of this.fusion) {
      await Promise.resolve()
      this.fusionListeners.get(runId)?.(event)
    }
    return { ok: true, data: null }
  }

  cancelFusion = (runId: string): void => {
    this.fusionCancels.push(runId)
    this.fusionListeners.get(runId)?.({ type: 'failed', error: 'cancelled' })
  }

  onFusion = (runId: string, listener: (event: FusionEvent) => void): (() => void) => {
    this.fusionListeners.set(runId, listener)
    return () => { this.fusionListeners.delete(runId) }
  }

  displays = async (): Promise<DisplayState> => ({ internalDisplay: false })

  onDisplays = (_listener: (state: DisplayState) => void): (() => void) => () => undefined

  identifyFingerprint = async (runId: string, algorithm: FingerprintAlgorithm = 'opencv-sift', captureFrom?: string): Promise<ApiResult<null>> => {
    this.identifications.push(runId)
    this.identificationMethods.push(algorithm)
    this.identificationCaptures.push(captureFrom)
    for (const event of this.identification) {
      await Promise.resolve()
      this.emitIdentification(event, runId)
    }
    return { ok: true, data: null }
  }

  emitIdentification(event: IdentificationEvent, runId = this.identifications.at(-1)): void {
    if (runId) this.identificationListeners.get(runId)?.(event)
  }

  cancelIdentification = (runId: string): void => {
    this.identificationCancels.push(runId)
    this.emitIdentification({ type: 'failed', error: 'cancelled' }, runId)
  }

  onIdentification = (runId: string, listener: (event: IdentificationEvent) => void): (() => void) => {
    this.identificationListeners.set(runId, listener)
    return () => { this.identificationListeners.delete(runId) }
  }

  verifyFingerprint = async (finger: number, runId: string, algorithm: FingerprintAlgorithm = 'opencv-sift',
    captureFrom?: string): Promise<ApiResult<null>> => {
    this.verifications.push({ finger, runId, algorithm, ...(captureFrom === undefined ? {} : { captureFrom }) })
    for (const event of this.verification) {
      await Promise.resolve()
      this.emitVerification(event, runId)
    }
    return { ok: true, data: null }
  }

  emitVerification(event: VerificationEvent, runId = this.verifications.at(-1)?.runId): void {
    if (runId) this.verificationListeners.get(runId)?.(event)
  }

  cancelVerification = (runId: string): void => {
    this.verificationCancels.push(runId)
    this.emitVerification({ type: 'failed', error: 'cancelled' }, runId)
  }

  onVerification = (runId: string, listener: (event: VerificationEvent) => void): (() => void) => {
    this.verificationListeners.set(runId, listener)
    return () => { this.verificationListeners.delete(runId) }
  }

  add(username: string, role: Account['role'], extra: Partial<Stored> = {}): Stored {
    const account: Stored = {
      id: `00000000-0000-4000-8000-${String(this.accounts.length + 1).padStart(12, '0')}`,
      username,
      email: `${username}@example.com`,
      role,
      must_change_password: false,
      theme: 'system',
      language: 'en',
      password: `${username} password 1`,
      status: 'active',
      phone: '',
      ...extra,
    }
    this.accounts.push(account)
    return account
  }

  // A reset link that opened the client, for `account` (none: an unknown or expired link).
  openLink(account: Stored | null, language: Language | null): void {
    this.linked = account
    this.opened = { kind: 'reset-password', language }
    for (const listener of this.listeners) listener()
  }

  setTheme = (theme: Theme): void => {
    this.themes.push(theme)
  }

  takeLink = async (): Promise<OpenedLink | null> => {
    const opened = this.opened
    this.opened = null
    return opened
  }

  onLink = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  enrolFingerprint = async (finger: number): Promise<ApiResult<null>> => {
    this.enrolments.push(finger)
    for (const event of this.enrolment) {
      await Promise.resolve()
      this.emitEnrolment(event)
      if (event.type === 'saved' && !this.fingers.includes(finger)) this.fingers.push(finger)
    }
    return { ok: true, data: null }
  }

  emitEnrolment(event: EnrolmentEvent): void {
    for (const listener of this.enrolmentListeners) listener(event)
  }

  cancelEnrolment = (): void => {
    this.cancelled++
  }

  onEnrolment = (listener: (event: EnrolmentEvent) => void): (() => void) => {
    this.enrolmentListeners.add(listener)
    return () => {
      this.enrolmentListeners.delete(listener)
    }
  }

  call = async <T,>(route: RouteName, body?: unknown, id?: string): Promise<ApiResult<T>> =>
    this.answer(route, (body ?? {}) as Record<string, string>, id) as ApiResult<T>

  private answer(route: RouteName, body: Record<string, string>, id?: string): ApiResult {
    const ok = (data: unknown = null): ApiResult => ({ ok: true, data })
    const no = (status: number, error: string): ApiResult => ({ ok: false, status, error })
    if (!this.up) return no(0, 'server_unreachable')
    switch (route) {
      case 'fingerprintMethods':
        return ok({ methods: [
          { code: 'opencv-sift', threshold: 57, threshold_provisional: false, threshold_origin: 'SD302', available: true },
          { code: 'learned-pore', threshold: 21, threshold_provisional: true, threshold_origin: 'H10', available: this.learnedAvailable },
          { code: 'pore-sift', threshold: 37, threshold_provisional: true, threshold_origin: 'H10', available: this.poreAvailable },
        ] })
      case 'deleteFingerprint': {
        const finger = Number(id)
        if (!this.fingers.includes(finger)) return no(404, 'not_enrolled')
        this.fingers = this.fingers.filter((f) => f !== finger)
        return ok()
      }
      case 'health':
        return ok({ status: 'ok' })
      case 'register': {
        if (this.accounts.some((a) => a.username === body.username)) return no(409, 'username_taken')
        const created = this.add(body.username ?? '', 'user', {
          email: body.email ?? '',
          password: body.password ?? '',
          phone: body.phone ?? '',
          language: body.language as Language,
        })
        return ok({ account: view(created) })
      }
      case 'login': {
        const found = this.accounts.find((a) => (a.username === body.login || a.email === body.login) && a.password === body.password)
        if (found === undefined) return no(401, 'wrong_credentials')
        if (found.status === 'disabled') return no(403, 'account_disabled')
        if (body.language) found.language = body.language as Language
        this.current = found
        return ok({ account: view(found) })
      }
      case 'logout':
        this.current = null
        return ok()
      case 'requestReset':
        this.resets.push(body)
        return ok()
      case 'checkResetLink':
        return this.linked ? ok() : no(400, 'invalid_reset_link')
      case 'completeReset':
        if (this.linked === null) return no(400, 'invalid_reset_link')
        this.linked.password = body.password ?? ''
        this.linked = null
        return ok()
    }
    const me = this.current
    if (me === null) return no(401, 'not_signed_in')
    switch (route) {
      case 'me': {
        const fingerprint = { enrolled: this.fingers.length > 0, fingers: [...this.fingers].sort((a, b) => a - b) }
        const modalities = { fingerprint, face: this.face, voice: this.voice }
        return ok({ account: view(me), modalities: me.role === 'user' ? modalities : null })
      }
      case 'faceMethod':
        return ok({ code: 'sface', ...this.faceThreshold, threshold_provisional: false,
          available: this.faceAvailable, images: 3, most_kept: 6, score_minimum: 0.9, width_minimum: 112, embedding_length: 128 })
      case 'verifyFace':
      case 'identifyFace': {
        if (route === 'verifyFace') this.faceVerifications++
        else this.faceIdentifications++
        this.faceSent.push({ image: body.image ?? '', source: body.source ?? 'device' })
        if (body.source === 'file' && body.image?.startsWith('R0lG')) // a GIF (H51)
          return ok({ status: 'rejected', source: 'file', width: 0, height: 0, faces: [],
            checks: [{ name: 'file_type', passed: false, detail: 'a JPEG or PNG image is needed' }] })
        const result = route === 'verifyFace' ? FACE_VERIFIED : FACE_IDENTIFIED
        return ok(body.source === 'file' ? { ...result, source: 'file', size: { decoded: [4000, 3000], stored: [1920, 1440] } } : result)
      }
      case 'voiceMethod':
        return ok({ ...VOICE_METHOD, available: this.voiceAvailable })
      case 'fusionMethod':
        return ok(FUSION_METHOD)
      case 'checkVoice': {
        this.voiceChecked.push(body.recording ?? '')
        const quiet = body.recording === 'quiet'
        return ok({ passed: !quiet, duration: 5, speech: quiet ? 0.8 : 3.4, checks: [
          { name: 'length', passed: true, detail: '', seconds: 5, minimum: 3, maximum: 30 },
          { name: 'speech', passed: !quiet, detail: '', seconds: quiet ? 0.8 : 3.4, minimum: 2, above_noise: 31.4 },
          { name: 'clipping', passed: true, detail: '', share: 0, maximum: 0.001 },
        ] })
      }
      case 'enrolVoice': {
        const recordings = (body as unknown as { recordings: unknown[] }).recordings
        this.voiceEnrolments.push(recordings.length)
        const answer = this.voiceAnswers.shift() ?? VOICE_SAVED
        if (answer.status === 'saved') this.voice = { enrolled: true, enrolled_at: answer.enrolment.created_at }
        return ok(answer)
      }
      case 'verifyVoice':
        this.voiceVerifications++
        this.voiceSent.push({ recording: body.recording ?? '', source: body.source ?? 'device' })
        if (body.source === 'file') return ok(voiceFileAnswer(body.recording ?? '', VOICE_VERIFIED))
        if (body.recording === 'quiet')
          return ok({ status: 'rejected', source: 'device', checks: [
            { name: 'length', passed: true, detail: '', seconds: 5, minimum: 3, maximum: 30 },
            { name: 'speech', passed: false, detail: '', seconds: 0.6, minimum: 2 },
            { name: 'clipping', passed: true, detail: '', share: 0, maximum: 0.001 },
          ] })
        return ok(VOICE_VERIFIED)
      case 'identifyVoice': {
        this.voiceIdentifications++
        this.voiceSent.push({ recording: body.recording ?? '', source: body.source ?? 'device' })
        const failure = this.voiceIdentifyErrors.shift()
        if (failure) return no(409, failure)
        if (body.recording === 'quiet')
          return ok({ status: 'rejected', source: 'device', checks: [
            { name: 'length', passed: true, detail: '', seconds: 5, minimum: 3, maximum: 30 },
            { name: 'speech', passed: false, detail: '', seconds: 0.6, minimum: 2 },
            { name: 'clipping', passed: true, detail: '', share: 0, maximum: 0.001 },
          ] })
        return ok(body.source === 'file' ? voiceFileAnswer(body.recording ?? '', VOICE_IDENTIFIED) : VOICE_IDENTIFIED)
      }
      case 'deleteVoice':
        if (!this.voice.enrolled) return no(404, 'not_enrolled')
        this.voice = { enrolled: false }
        this.voiceDeletes++
        return ok()
      case 'deleteFace':
        if (!this.face.enrolled) return no(404, 'not_enrolled')
        this.face = { enrolled: false }
        this.faceDeletes++
        return ok()
      case 'changePassword':
        if (body.current !== me.password) return no(403, 'wrong_password')
        me.password = body.new ?? ''
        me.must_change_password = false
        return ok()
      case 'changeTheme':
        me.theme = body.theme as Theme
        return ok()
      case 'changeLanguage':
        me.language = body.language as Language
        return ok()
      case 'accounts':
        return ok({
          accounts: this.accounts.map(({ id, username, email, role, status }) => ({
            id,
            username,
            email,
            role,
            status,
            created_at: '2026-10-22T09:30:00+00:00',
          })),
        })
      case 'audit':
        return ok({ entries: this.auditEntries })
      case 'thresholdPreview': { // H63: OpenCV SIFT's synthetic attempts, as the key screens count them
        const value = Number((body as unknown as { threshold: number }).threshold)
        this.thresholdPreviews.push({ code: id, threshold: value })
        const above = value > 57
        return ok({ code: id, threshold: value, n: 126, verify: { n: 104, to_rejected: above ? 3 : 0, to_accepted: above ? 0 : 2 },
          identify: { n: 22, to_rejected: above ? 1 : 0, to_accepted: 0 } })
      }
      case 'changeThreshold': {
        if (body.password !== me.password) return no(403, 'wrong_password')
        if (this.thresholdTaken) return no(409, 'threshold_changed')
        const change = body as unknown as { threshold: number; origin: string; provisional: boolean }
        this.thresholdChanges.push({ code: id, ...body })
        const at = '2026-11-27T10:00:00+00:00'
        this.reports = () => reportsAnswer({ threshold: change.threshold, origin: change.origin, changed_at: at,
          provisional: change.provisional, earlier: [{ threshold: 57, n: 126 }] })
        this.auditEntries = [{ at, administrator: 'admin', action: 'change_threshold', target: id,
          detail: { from: 57, to: change.threshold, provisional: change.provisional, origin: change.origin } }, ...this.auditEntries]
        return ok({ method: { code: id, threshold: change.threshold, threshold_provisional: change.provisional,
          threshold_origin: change.origin, threshold_changed_at: at } })
      }
      case 'attempts': // H61
        this.historyAsked.push(body as unknown as HistoryAsk)
        return ok(this.history(body as unknown as HistoryAsk))
      case 'reports': // H62
        this.reportsAsked.push(body as unknown as ReportFilters)
        return ok(this.reports(body as unknown as ReportFilters))
      case 'setStatus': {
        if (body.password !== me.password) return no(403, 'wrong_password')
        const target = this.accounts.find((a) => a.id === id)
        if (target === undefined) return no(404, 'no_such_account')
        target.status = body.status as Stored['status']
        return ok()
      }
      case 'newAdministrator': {
        if (body.password !== me.password) return no(403, 'wrong_password')
        const created = this.add(body.username ?? '', 'admin', {
          email: body.email ?? '',
          password: 'one-time-Kq7xW2',
          must_change_password: true,
        })
        return ok({ account: view(created), one_time_password: created.password })
      }
    }
    return no(404, 'unknown_route')
  }
}

// H54: ECAPA-TDNN's card, and a saved voice enrolment as the server answers it.
const VOICE_METHOD: VoiceMethod = {
  code: 'ecapa-voxceleb', threshold: 0.25, threshold_provisional: false, threshold_origin: "SpeechBrain's verification threshold",
  available: true, recordings: 3, most_kept: 6, embedding_length: 192, sample_rate: 16000, recording_seconds: 5,
  duration_minimum: 3, duration_maximum: 30, speech_minimum: 2, clipped_maximum: 0.001,
}

const VOICE_CHECKS = [
  { name: 'length', passed: true, detail: '', seconds: 5, minimum: 3, maximum: 30 },
  { name: 'speech', passed: true, detail: '', seconds: 3.4, minimum: 2, above_noise: 31.4 },
  { name: 'clipping', passed: true, detail: '', share: 0, maximum: 0.001 },
]

const VOICE_SAVED: VoiceSaved = {
  status: 'saved',
  enrolment: { id: 'e-voice', created_at: '2026-11-11T12:00:00+00:00', replaced_previous: false },
  samples: [1, 2, 3].map((placement) => ({ id: `s${placement}`, placement, captured_at: '2026-11-11T11:59:00+00:00', duration_ms: 5000,
    sealed_length: 160098, checks: VOICE_CHECKS })),
  templates: [1, 2, 3].map((n) => ({ id: `t${n}`, sample_id: `s${n}`, algorithm: 'ecapa-voxceleb', version: 'pinned', embedding_length: 192 })),
  pairs: [{ probe: 2, reference: 1, score: 0.712, accepted: true }, { probe: 3, reference: 1, score: 0.655, accepted: true },
    { probe: 3, reference: 2, score: 0.689, accepted: true }],
  threshold: 0.25,
  not_kept: [],
}

// H55: a voice verification's answer, as the server sends it after saving the attempt.
const VOICE_VERIFIED: VoiceVerificationResult = {
  status: 'verified', attempt_id: 'a-voice', at: '2026-11-11T14:00:00+00:00', score: 0.712, threshold: 0.25,
  threshold_origin: "SpeechBrain's verification threshold", threshold_provisional: false, accepted: true, duration_ms: 164,
  comparisons: [{ placement: 1, score: 0.655, accepted: true }, { placement: 2, score: 0.712, accepted: true }, { placement: 3, score: 0.689, accepted: true }],
  source: 'device', view: { placement: 2, reference: base64Of(wavBytes(new Int16Array([0, 1000, -1000, 500]), 16000)) },
}

// H56: a voice identification's answer, as the server sends it after saving the attempt.
const VOICE_IDENTIFIED: VoiceIdentificationResult = {
  status: 'identified', attempt_id: 'a-voice-1n', at: '2026-11-12T15:00:00+00:00', score: 0.749, threshold: 0.25,
  threshold_origin: "SpeechBrain's verification threshold", threshold_provisional: false, accepted: true, duration_ms: 171,
  gallery_size: 9, enrolments: 3, tied_leaders: 1,
  candidates: [{ rank: 1, own: true, score: 0.749, accepted: true }, { rank: 2, own: false, score: 0.188, accepted: false },
    { rank: 3, own: false, score: 0.041, accepted: false }],
  source: 'device', view: { rank: 1, placement: 3, reference: base64Of(wavBytes(new Int16Array([0, 800, -800, 400]), 16000)) },
}

// H57: a file's answer: a FLAC (its first bytes, "fLaC", are "ZkxhQw" in base64) is refused by its kind; any other
// file is compared as an MP3 of 44.1 kHz and two channels, and the answer carries the recording compared.
const VOICE_FILE = { format: 'MP3', subtype: 'MPEG_LAYER_III', sample_rate: 44100, channels: 2, seconds: 12 }
function voiceFileAnswer<T extends object>(recording: string, result: T) {
  if (recording.startsWith('ZkxhQw'))
    return { status: 'rejected', source: 'file', checks: [{ name: 'file_type', passed: false, detail: '' }] }
  if (recording.startsWith('UklGR')) // "RIFF": a WAV of 8 kHz, refused by its header
    return { status: 'rejected', source: 'file', file: { ...VOICE_FILE, format: 'WAV', subtype: 'PCM_16', sample_rate: 8000, channels: 1 },
      checks: [{ name: 'file_type', passed: true, detail: '', format: 'WAV', encoding: 'PCM_16' },
        { name: 'sample_rate', passed: false, detail: '', rate: 8000, minimum: 16000, maximum: 192000 },
        { name: 'channels', passed: true, detail: '', channels: 1, maximum: 2 },
        { name: 'length', passed: true, detail: '', seconds: 12, minimum: 3, maximum: 30 }] }
  return { ...result, source: 'file', file: VOICE_FILE, probe: base64Of(wavBytes(new Int16Array([0, 600, -600, 300]), 16000)) }
}

// H49: a face verification's answer, as the server sends it after saving the attempt.
const FACE_VERIFIED: FaceVerificationResult = {
  status: 'verified', attempt_id: '7c1d7c2e-0000-4000-8000-000000000001', at: '2026-11-09T16:00:00+00:00', score: 0.712,
  threshold: 0.363, threshold_origin: "OpenCV's SFace sample, cosine similarity", threshold_provisional: false, accepted: true,
  duration_ms: 118, comparisons: [{ placement: 1, score: 0.655, accepted: true }, { placement: 2, score: 0.712, accepted: true },
    { placement: 3, score: 0.301, accepted: false }],
  source: 'device', size: { decoded: [1280, 720], stored: [1280, 720] },
  view: { placement: 2, probe: 'AAAA', reference: 'AAAA' },
}

const FACE_IDENTIFIED: FaceIdentificationResult = {
  status: 'identified', attempt_id: '7c1d7c2e-0000-4000-8000-000000000002', at: '2026-11-09T19:00:00+00:00', score: 0.712,
  threshold: 0.363, threshold_origin: "OpenCV's SFace sample, cosine similarity", threshold_provisional: false, accepted: true,
  duration_ms: 84, gallery_size: 9, enrolments: 3, tied_leaders: 1,
  candidates: [{ rank: 1, own: true, score: 0.712, accepted: true }, { rank: 2, own: false, score: 0.201, accepted: false },
    { rank: 3, own: false, score: 0.034, accepted: false }],
  source: 'device', size: { decoded: [1280, 720], stored: [1280, 720] },
  view: { rank: 1, placement: 2, probe: 'AAAA', reference: 'AAAA' },
}

// H60: the first policy, as the server's card gives it.
const FUSION_METHOD = {
  policy: { id: 1, weights: { fingerprint: 55, face: 25, voice: 20 }, budget: 6, threshold: 75,
    calibration: { fingerprint: { provisional: false, origin: 'SD302' }, face: { provisional: true, origin: 'LFW' },
      voice: { provisional: true, origin: 'VoxCeleb1' } } },
  available: { fingerprint: true, face: true, voice: true },
}

// A test of finger 7 and the voice whose fingerprint gave 30 pairs, below its own threshold: the voice carried it.
const FUSED: FusionEvent = {
  type: 'verified', attempt_id: '7c9e6679-7425-40de-944b-e07fc1f90ae7', at: '2026-11-23T12:00:00+00:00', mode: 'verify',
  finger: 7, score: 76.4, threshold: 75, accepted: true, evidence: 3.17, duration_ms: 920, policy: 1,
  parts: [
    { modality: 'fingerprint', algorithm: 'opencv-sift', score: 30, threshold: 57, accepted: false, compared: 3,
      evidence: 0.343, points: 30.4, weight: 55, provisional: false },
    { modality: 'voice', algorithm: 'ecapa-voxceleb', score: 0.75, threshold: 0.25, accepted: true, compared: 3,
      evidence: 1.2, points: 20, weight: 20, provisional: true, values: [0.1, -0.2, 0.3, 0.05] },
  ],
}

let server: FakeServer

beforeEach(() => {
  server = new FakeServer()
  window.mbs = server
})

afterEach(cleanup)

function open(path: string, strict = false) {
  const page = (
    <MemoryRouter initialEntries={[path]}>
      <SessionProvider>
        <App />
      </SessionProvider>
    </MemoryRouter>
  )
  render(strict ? <StrictMode>{page}</StrictMode> : page)
}

function type(label: string, value: string, scope: HTMLElement = document.body) {
  fireEvent.change(within(scope).getByLabelText(label), { target: { value } })
}

async function signIn(login: string, password: string, texts = { button: 'Sign in', login: 'Username or email', password: 'Password' }) {
  const button = await screen.findByRole('button', { name: texts.button })
  type(texts.login, login)
  type(texts.password, password)
  fireEvent.click(button)
}

describe('the navigation', () => {
  it('signs a user in to the home screen and out again', async () => {
    server.add('dana', 'user', { theme: 'light' })
    open('/')
    await signIn('dana', 'dana password 1')
    expect(await screen.findByRole('heading', { name: 'Hello, dana' })).toBeTruthy()
    expect(await screen.findAllByText('Not enrolled yet')).toHaveLength(3)
    for (const name of ['Fingerprint', 'Face', 'Voice']) expect(screen.getByRole('link', { name: new RegExp(`^${name}`) })).toBeTruthy()
    await waitFor(() => expect(server.themes).toEqual(['system', 'light']))
    // Light Table 3 (2026-11-29): the sign-out is in the account's menu, which names the account and its role.
    fireEvent.click(screen.getByRole('button', { name: 'Account: dana' }))
    const menu = await screen.findByRole('menu', { name: 'Account' })
    expect(menu.textContent).toContain('User')
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Sign out' }))
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy()
    expect(server.current).toBeNull()
    await waitFor(() => expect(server.themes.at(-1)).toBe('system'))
  })

  // Light Table 3 (2026-11-29): the bar's thumb stands on the screen's own place (the home holds the modality screens),
  // every change of screen is given its direction, and the account's menu works from the keyboard.
  it('keeps the bar in place, with its thumb, a direction for every change and the account in its menu', async () => {
    server.current = server.add('dana', 'user')
    open('/')
    await screen.findByRole('heading', { name: 'Hello, dana' })
    const places = screen.getByRole('navigation', { name: 'Main' })
    const home = within(places).getByRole('link', { name: 'Home' })
    const settings = within(places).getByRole('link', { name: 'Settings' })
    expect(home.getAttribute('aria-current')).toBe('page')
    fireEvent.click(await screen.findByRole('link', { name: /^Fingerprint/ }))
    expect(await screen.findByRole('heading', { name: 'Choose a finger', level: 1 })).toBeTruthy()
    expect(document.documentElement.dataset.route).toBe('forward')
    expect(home.getAttribute('aria-current')).toBe('page')
    fireEvent.click(settings)
    expect(await screen.findByRole('heading', { name: 'Settings', level: 1 })).toBeTruthy()
    expect(document.documentElement.dataset.route).toBe('forward')
    expect(settings.getAttribute('aria-current')).toBe('page')
    expect(home.getAttribute('aria-current')).toBeNull()
    fireEvent.click(home)
    expect(await screen.findByRole('heading', { name: 'Hello, dana' })).toBeTruthy()
    expect(document.documentElement.dataset.route).toBe('back')
    const pill = screen.getByRole('button', { name: 'Account: dana' })
    pill.focus()
    fireEvent.keyDown(pill, { key: 'ArrowDown' })
    const item = await screen.findByRole('menuitem', { name: 'Sign out' })
    await waitFor(() => expect(document.activeElement).toBe(item))
    fireEvent.keyDown(item, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(document.activeElement).toBe(pill)
    expect(server.current).not.toBeNull()
  })

  it('words wrong credentials and a disabled account', async () => {
    server.add('dana', 'user', { status: 'disabled' })
    open('/sign-in')
    await signIn('dana', 'not her password')
    expect(await screen.findByText('The username or password is wrong.')).toBeTruthy()
    await signIn('dana', 'dana password 1')
    expect(await screen.findByText('This account is disabled. You can contact the system administrator.')).toBeTruthy()
  })

  it('says when the server is down, and checks again', async () => {
    server.up = false
    open('/sign-in')
    expect(await screen.findByText(/The server is not running/)).toBeTruthy()
    server.up = true
    fireEvent.click(screen.getByRole('button', { name: 'check again' }))
    await waitFor(() => expect(screen.queryByText(/The server is not running/)).toBeNull())
  })

  it('signs a new account in after registration, with its mobile phone (H29)', async () => {
    open('/register')
    await screen.findByRole('heading', { name: 'New account' })
    type('Username', 'noa')
    type('Email', 'noa@example.com')
    type('Mobile phone', '050-123-4567')
    type('Password', 'A long password 1')
    type('National ID', '000000018')
    fireEvent.click(screen.getByRole('button', { name: 'Create the account' }))
    expect(await screen.findByRole('heading', { name: 'Hello, noa' })).toBeTruthy()
    expect(server.accounts[0]).toMatchObject({ phone: '050-123-4567', language: 'en' })
  })

  it('keeps an administrator with a one-time password on the password screen until it is replaced', async () => {
    server.add('admin', 'admin', { must_change_password: true, password: 'one-time-1' })
    server.add('dana', 'user')
    open('/admin')
    await signIn('admin', 'one-time-1')
    expect(await screen.findByRole('heading', { name: 'Choose a new password' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Administration' })).toBeNull()
    type('One-time password', 'one-time-1')
    type('New password', 'A new password 1')
    type('New password again', 'Another password 1')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('The two new passwords are not the same.')).toBeTruthy()
    type('New password again', 'A new password 1')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('heading', { name: 'Accounts', level: 1 })).toBeTruthy()
    expect(await screen.findByRole('row', { name: /dana/ })).toBeTruthy()
  })

  it('sends a user who opens the administration area home, with the session the main process kept', async () => {
    server.current = server.add('dana', 'user')
    open('/admin')
    expect(await screen.findByRole('heading', { name: 'Hello, dana' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Administration' })).toBeNull()
  })

  it('returns to sign-in with a notice when the server has ended the session', async () => {
    server.current = server.add('dana', 'user')
    open('/settings')
    const dark = await screen.findByLabelText('Dark')
    server.current = null
    fireEvent.click(dark)
    expect(await screen.findByText('Your sign-in has ended. Please sign in again.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy()
  })
})

describe('the language (H31)', () => {
  const hebrew = { button: 'כניסה', login: 'שם משתמש או אימייל', password: 'סיסמה' }

  it('is English by default; Hebrew chosen at sign-in turns the screens right to left and enters the account', async () => {
    server.add('dana', 'user')
    open('/sign-in')
    await screen.findByRole('heading', { name: 'Identification System' })
    expect(appDirection()).toBe('ltr')
    fireEvent.click(screen.getByRole('button', { name: 'עברית' }))
    expect(await screen.findByRole('heading', { name: 'מערכת הזיהוי' })).toBeTruthy()
    expect(appDirection()).toBe('rtl')
    expect(document.documentElement.lang).toBe('he')
    // Electron 45.2.1 draws no view transition under a right-to-left root, so the root never turns.
    expect(document.documentElement.dir).not.toBe('rtl')
    await signIn('dana', 'dana password 1', hebrew)
    expect(await screen.findByRole('heading', { name: 'שלום, dana' })).toBeTruthy()
    expect(server.accounts[0]?.language).toBe('he')
  })

  it("keeps the account's own language when none was chosen at sign-in, and keeps it after sign-out", async () => {
    server.add('dana', 'user', { language: 'he' })
    open('/sign-in')
    await signIn('dana', 'dana password 1')
    expect(await screen.findByRole('heading', { name: 'שלום, dana' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'חשבון: dana' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'יציאה' }))
    expect(await screen.findByRole('button', { name: 'כניסה' })).toBeTruthy()
    expect(server.accounts[0]?.language).toBe('he')
  })

  it('registers the language of the registration screen', async () => {
    open('/register')
    fireEvent.click(await screen.findByRole('button', { name: 'עברית' }))
    await screen.findByRole('heading', { name: 'חשבון חדש' })
    type('שם משתמש', 'noa')
    type('אימייל', 'noa@example.com')
    type('טלפון נייד', '050-123-4567')
    type('סיסמה', 'A long password 1')
    type('מספר זהות', '000000018')
    fireEvent.click(screen.getByRole('button', { name: 'יצירת החשבון' }))
    expect(await screen.findByRole('heading', { name: 'שלום, noa' })).toBeTruthy()
    expect(server.accounts[0]?.language).toBe('he')
  })

  it('is changed in the settings and saved in the account', async () => {
    const dana = server.add('dana', 'user')
    server.current = dana
    open('/settings')
    fireEvent.click(await screen.findByLabelText('עברית'))
    expect(await screen.findByRole('heading', { name: 'הגדרות', level: 1 })).toBeTruthy()
    expect(dana.language).toBe('he')
    fireEvent.click(screen.getByLabelText('English'))
    expect(await screen.findByRole('heading', { name: 'Settings', level: 1 })).toBeTruthy()
    expect(dana.language).toBe('en')
  })
})

describe('passwords (H30)', () => {
  it('show their strength while they are typed: invalid, weak, medium, strong', async () => {
    open('/register')
    await screen.findByRole('heading', { name: 'New account' })
    expect(screen.queryByText(/Password strength/)).toBeNull()
    for (const [password, level] of [
      ['abc', 'Invalid'],
      ['ABCDEFG1', 'Weak'],
      ['Abcdefg1', 'Medium'],
      ['Abcdefg1!', 'Strong'],
    ] as const) {
      type('Password', password)
      expect(screen.getByRole('status').textContent).toBe(`Password strength: ${level}`)
    }
  })

  it('can be shown and hidden with the eye', async () => {
    open('/sign-in')
    const input = (await screen.findByLabelText('Password')) as HTMLInputElement
    expect(input.type).toBe('password')
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(input.type).toBe('text')
    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(input.type).toBe('password')
  })
})

describe('password recovery (H32)', () => {
  it('sends a link by SMS or by email, and gives the same answer either way', async () => {
    open('/sign-in')
    fireEvent.click(await screen.findByRole('link', { name: 'Forgot your password?' }))
    expect(await screen.findByRole('heading', { name: 'Reset your password' })).toBeTruthy()
    type('Mobile phone', '050-123-4567')
    fireEvent.click(screen.getByRole('button', { name: 'Send the link' }))
    expect(await screen.findByText(/If this number belongs to an account, an SMS with a link is on its way/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText('By email'))
    type('Email', 'dana@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Send the link' }))
    expect(await screen.findByText(/If this address belongs to an account, an email with a link is on its way/)).toBeTruthy()
    expect(server.resets).toEqual([
      { channel: 'sms', destination: '050-123-4567', language: 'en' },
      { channel: 'email', destination: 'dana@example.com', language: 'en' },
    ])
  })

  it('opens the new-password screen from a link, in its language, and the link works once', async () => {
    const dana = server.add('dana', 'user')
    server.openLink(dana, 'he')
    open('/sign-in')
    expect(await screen.findByRole('heading', { name: 'בחירת סיסמה חדשה' })).toBeTruthy()
    await screen.findByLabelText('סיסמה חדשה') // the link check finishes after the heading appears
    type('סיסמה חדשה', 'Better one 2027!')
    expect(screen.getByRole('status').textContent).toBe('חוזק הסיסמה: חזקה')
    type('הסיסמה החדשה שוב', 'Better one 2027!')
    fireEvent.click(screen.getByRole('button', { name: 'שמירת הסיסמה החדשה' }))
    expect(await screen.findByText(/הסיסמה הוחלפה, וכל הכניסות לחשבון נותקו/)).toBeTruthy()
    expect(dana.password).toBe('Better one 2027!')
    fireEvent.click(screen.getByRole('link', { name: 'לכניסה' }))
    await signIn('dana', 'Better one 2027!', { button: 'כניסה', login: 'שם משתמש או אימייל', password: 'סיסמה' })
    // A link's language only shows the screens in it: the account keeps its own, English.
    expect(await screen.findByRole('heading', { name: 'Hello, dana' })).toBeTruthy()
    expect(dana.language).toBe('en')
  })

  it('says when a link no longer works, and offers a new one', async () => {
    open('/sign-in')
    await screen.findByRole('button', { name: 'Sign in' })
    act(() => server.openLink(null, null)) // a link that arrives while the client runs
    expect(await screen.findByText('This link no longer works. A link works once, for 30 minutes.')).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: 'Ask for a new link' }))
    expect(await screen.findByRole('heading', { name: 'Reset your password' })).toBeTruthy()
  })
})

describe('the settings', () => {
  it("save the account's theme and apply it to the window", async () => {
    const dana = server.add('dana', 'user')
    server.current = dana
    open('/settings')
    fireEvent.click(await screen.findByLabelText('Dark'))
    await waitFor(() => expect(server.themes.at(-1)).toBe('dark'))
    expect(dana.theme).toBe('dark')
    expect((screen.getByLabelText('Dark') as HTMLInputElement).checked).toBe(true)
  })

  it('change the password in the security area, only with the current one (H28)', async () => {
    const dana = server.add('dana', 'user')
    server.current = dana
    open('/settings')
    expect(await screen.findByRole('heading', { name: 'Security' })).toBeTruthy()
    type('Current password', 'not her password')
    type('New password', 'A new password 1')
    expect(screen.getByRole('status').textContent).toBe('Password strength: Strong')
    type('New password again', 'A new password 1')
    fireEvent.click(screen.getByRole('button', { name: 'Change the password' }))
    expect(await screen.findByText('The password is wrong.')).toBeTruthy()
    expect(dana.password).toBe('dana password 1')
    type('Current password', 'dana password 1')
    fireEvent.click(screen.getByRole('button', { name: 'Change the password' }))
    expect(await screen.findByText('The password was changed. Your other sign-ins were signed out.')).toBeTruthy()
    expect(dana.password).toBe('A new password 1')
    expect((screen.getByLabelText('Current password') as HTMLInputElement).value).toBe('')
  })

  it('have no password screen of their own: the bar has no link, and its old address leads home', async () => {
    server.current = server.add('dana', 'user')
    open('/password')
    expect(await screen.findByRole('heading', { name: 'Hello, dana' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Change the password' })).toBeNull()
    const bar = screen.getByRole('navigation')
    expect(within(bar).getAllByRole('link').map((link) => link.textContent)).toEqual(['Home', 'Settings'])
  })
})

describe('the administration area', () => {
  // Light Table 3 (2026-11-29): an account's status is the control that changes it, in a popover that asks for the
  // administrator's own password; a refusal stays in the popover.
  it('disables an account only after the administrator gives the password again', async () => {
    server.current = server.add('admin', 'admin')
    const dana = server.add('dana', 'user')
    open('/admin')
    const row = await screen.findByRole('row', { name: /dana/ })
    const own = screen.getByRole('row', { name: /admin@example\.com/ })
    expect(within(own).getByText('Your account')).toBeTruthy()
    expect(within(own).queryByRole('button', { name: /change the status/ })).toBeNull()
    fireEvent.click(within(row).getByRole('button', { name: 'Active: change the status of dana' }))
    const ask = await screen.findByRole('dialog', { name: 'Disable dana?' })
    expect(ask.textContent).toContain('Their sessions end, and 1:N searches leave them out.')
    type('Your password, to confirm', 'not the password', ask)
    fireEvent.click(within(ask).getByRole('button', { name: 'Disable' }))
    expect(await within(ask).findByText('The password is wrong.')).toBeTruthy()
    expect(dana.status).toBe('active')
    type('Your password, to confirm', 'admin password 1', ask)
    fireEvent.click(within(ask).getByRole('button', { name: 'Disable' }))
    expect(await within(row).findByRole('button', { name: 'Disabled: change the status of dana' })).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Disable dana?' })).toBeNull())
    expect(dana.status).toBe('disabled')
    expect(row.getAttribute('data-status')).toBe('disabled')
    // The head counts the accounts; the disabled one joins its line.
    expect(document.querySelector('.counts')?.textContent).toContain('disabled')
    // Enabling asks again, and Escape leaves the status as it is.
    fireEvent.click(within(row).getByRole('button', { name: 'Disabled: change the status of dana' }))
    expect(await screen.findByRole('dialog', { name: 'Enable dana?' })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Enable dana?' })).toBeNull())
    expect(dana.status).toBe('disabled')
  })

  it("shows a new administrator's one-time password once, until Done", async () => {
    server.current = server.add('admin', 'admin')
    open('/admin')
    fireEvent.click(await screen.findByRole('button', { name: 'New administrator' }))
    const dialog = await screen.findByRole('dialog', { name: 'New administrator' })
    type('Username', 'rotem', dialog)
    type('Email', 'rotem@example.com', dialog)
    type('Your password, to confirm', 'admin password 1', dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
    const made = await within(dialog).findByRole('status')
    expect(made.textContent).toContain('Administrator rotem was created')
    expect(made.textContent).toContain('one-time-Kq7xW2')
    expect(await screen.findByRole('row', { name: /rotem/ })).toBeTruthy()
    // A press outside or Escape cannot lose it; only Done puts it away.
    fireEvent.pointerDown(document.body)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: 'New administrator' })).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New administrator' })).toBeNull())
  })

  it('keeps a new administrator’s form open when the server refuses it, with the reason inside', async () => {
    server.current = server.add('admin', 'admin')
    open('/admin')
    fireEvent.click(await screen.findByRole('button', { name: 'New administrator' }))
    const dialog = await screen.findByRole('dialog', { name: 'New administrator' })
    type('Username', 'rotem', dialog)
    type('Email', 'rotem@example.com', dialog)
    type('Your password, to confirm', 'not the password', dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
    expect(await within(dialog).findByText('The password is wrong.')).toBeTruthy()
    expect((within(dialog).getByLabelText('Username') as HTMLInputElement).value).toBe('rotem')
    expect((within(dialog).getByLabelText('Your password, to confirm') as HTMLInputElement).value).toBe('')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New administrator' })).toBeNull())
    expect(screen.queryByRole('row', { name: /rotem/ })).toBeNull()
  })

  // H61: the attempt history, as the server answers it.
  const REFUSED: HistoryCombined = {
    kind: 'combined', id: '11111111-1111-4111-8111-111111111111', at: '2026-11-21T10:05:00Z',
    user: { username: 'noa.b', disabled: false }, mode: 'verify', policy: 1,
    weights: { fingerprint: 55, face: 25, voice: 20 }, budget: 6, score: 65.64, threshold: 75, accepted: false,
    evidence: 1.8765, duration_ms: 940, gallery_size: null, leader: null,
    parts: [
      { modality: 'fingerprint', algorithm: 'opencv-sift', score: 8, threshold: 57, accepted: false, evidence: -0.8235, capped: false, points: 20.64, weight: 55 },
      { modality: 'face', algorithm: 'sface', score: 0.73, threshold: 0.363, accepted: true, evidence: 1.5, capped: true, points: 25, weight: 25 },
      { modality: 'voice', algorithm: 'ecapa-voxceleb', score: 0.75, threshold: 0.25, accepted: true, evidence: 1.2, capped: true, points: 20, weight: 20 },
    ],
  }
  const OTHER_FOUND: HistoryRow = {
    kind: 'attempt', id: '22222222-2222-4222-8222-222222222222', at: '2026-11-21T10:00:00Z',
    user: { username: 'amir_s', disabled: true }, modality: 'face', mode: 'identify', algorithm: 'sface',
    provisional: false, score: 0.402, threshold: 0.363, accepted: true, duration_ms: 60, source: 'device',
    gallery_size: 12, leader: 'other', capture_of: null,
  }
  const AGAIN: HistoryRow = {
    kind: 'attempt', id: '33333333-3333-4333-8333-333333333333', at: '2026-11-21T09:55:00Z',
    user: { username: 'dana', disabled: false }, modality: 'fingerprint', mode: 'verify', algorithm: 'learned-pore',
    provisional: true, score: 58, threshold: 21, accepted: true, duration_ms: 3080, source: 'device',
    gallery_size: null, leader: null, capture_of: '2026-11-21T09:54:00Z',
  }

  it('shows the attempt history, where a combined test opens to its comparisons', async () => {
    server.current = server.add('admin', 'admin')
    server.history = () => ({ rows: [REFUSED, OTHER_FOUND, AGAIN], total: 3, next: null })
    open('/admin/history')
    expect(await screen.findByRole('heading', { name: 'Attempt history', level: 1 })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Attempt history' }).getAttribute('aria-current')).toBe('page')
    const combined = await screen.findByRole('row', { name: /noa\.b/ })
    expect(within(combined).getByText('Rejected')).toBeTruthy()
    expect(within(combined).getByText('65.6')).toBeTruthy()
    // Light Table 3 (2026-11-29): one line per attempt; only another registered user found stays in words on it.
    const found = screen.getByRole('row', { name: /amir_s/ })
    expect(within(found).getByText('Disabled')).toBeTruthy()
    expect(within(found).getByText('another registered user')).toBeTruthy()
    expect(within(found).queryByText('12 templates searched')).toBeNull()
    fireEvent.click(within(found).getByRole('button', { name: 'About this attempt' }))
    const searched = (await screen.findByRole('dialog', { name: 'About this attempt' })).textContent
    expect(searched).toContain('Searched12 templates')
    expect(searched).toContain('Led byanother registered user')
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'About this attempt' })).toBeNull())
    const again = screen.getByRole('row', { name: /dana/ })
    expect(within(again).queryByText('provisional')).toBeNull()
    fireEvent.click(within(again).getByRole('button', { name: 'About this attempt' }))
    const details = (await screen.findByRole('dialog', { name: 'About this attempt' })).textContent
    expect(details).toContain('Threshold21, provisional')
    expect(details).toMatch(/Capturethe one of \d\d:\d\d, compared again/)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(within(combined).queryByRole('button', { name: 'About this attempt' })).toBeNull()
    expect(screen.getByRole('rowheader', { name: /21 November 2026/ })).toBeTruthy()
    expect(document.querySelector<HTMLElement>('.history__foot')?.dataset).toMatchObject({ total: '3', shown: '3' })
    expect(screen.getByText('results')).toBeTruthy()
    // A combined test opens as its own result: the points, the rail, a line per modality; the policy behind its info.
    expect(screen.queryByRole('list', { name: 'Comparisons' })).toBeNull()
    fireEvent.click(within(combined).getByRole('button', { name: 'Show its comparisons' }))
    const parts = await screen.findByRole('list', { name: 'Comparisons' })
    expect(within(parts).getAllByRole('listitem').map((item) => item.getAttribute('data-modality'))).toEqual(['fingerprint', 'face', 'voice'])
    expect(within(parts).getByText('8 pairs')).toBeTruthy()
    expect(within(parts).getByText('not above 57')).toBeTruthy()
    expect(within(parts).getByText('×32, its cap')).toBeTruthy()
    expect(screen.getByText('Together ×75')).toBeTruthy()
    const test = await about('About this test')
    expect(test).toContain('Policy 1: weights 55, 25 and 20; accepted above 75, a combined ratio above ×1,000.')
    expect(test).toContain('without the fingerprint’s support')
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(within(combined).getByRole('button', { name: 'Hide its comparisons' }))
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Comparisons' })).toBeNull())
  })

  it('asks the history again with every filter and reads on after its last row', async () => {
    server.current = server.add('admin', 'admin')
    server.history = (ask) =>
      ask.after ? { rows: [OTHER_FOUND], total: 2, next: null } : { rows: [AGAIN], total: 2, next: { at: AGAIN.at, id: AGAIN.id } }
    open('/admin/history')
    // The foot's numbers roll, so their figures are read from the foot itself.
    const foot = () => document.querySelector<HTMLElement>('.history__foot')?.dataset
    await waitFor(() => expect(foot()).toMatchObject({ total: '2', shown: '1' }))
    expect(screen.getByText('Showing', { exact: false })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(foot()).toMatchObject({ total: '2', shown: '2' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull())
    expect(server.historyAsked.at(-1)).toEqual({ after: { at: AGAIN.at, id: AGAIN.id } })
    fireEvent.click(screen.getByRole('button', { name: 'Type' }))
    fireEvent.click(screen.getByRole('option', { name: 'Combined' }))
    await waitFor(() => expect(server.historyAsked.at(-1)).toEqual({ type: 'combined' }))
    await waitFor(() => expect(document.querySelector('.history__list')?.getAttribute('aria-busy')).toBe('false'))
    expect(screen.getByRole('button', { name: 'Type: Combined' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '1:1 or 1:N' }))
    fireEvent.click(screen.getByRole('option', { name: 'Identify (1:N)' }))
    await waitFor(() => expect(server.historyAsked.at(-1)).toEqual({ type: 'combined', mode: 'identify' }))
    fireEvent.change(screen.getByLabelText('User'), { target: { value: ' noa ' } })
    await waitFor(() => expect(server.historyAsked.at(-1)).toEqual({ type: 'combined', mode: 'identify', user: 'noa' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove this filter: Type' }))
    await waitFor(() => expect(server.historyAsked.at(-1)).toEqual({ mode: 'identify', user: 'noa' }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(server.historyAsked.at(-1)).toEqual({}))
  })

  it('says when nothing matches, in Hebrew too, and keeps the audit log in a section of its own', async () => {
    server.current = server.add('admin', 'admin', { language: 'he' })
    open('/admin/history')
    expect(await screen.findByRole('heading', { name: 'היסטוריית הניסיונות', level: 1 })).toBeTruthy()
    expect(await screen.findByText('עוד אין ניסיונות.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'סוג' }))
    fireEvent.click(screen.getByRole('option', { name: 'קול' }))
    expect(await screen.findByText('אין תוצאות שמתאימות למסננים.')).toBeTruthy()
    expect(server.historyAsked.at(-1)).toEqual({ type: 'voice' })
    fireEvent.click(screen.getByRole('link', { name: 'יומן הביקורת' }))
    expect(await screen.findByRole('heading', { name: 'יומן הביקורת', level: 1 })).toBeTruthy()
    expect(await screen.findByText('נוצר המנהל הראשון')).toBeTruthy()
  })

  // H62: the reports, as the server answers them (synthetic sums near the key screens' figures), in Light Table 3:
  // names and numbers on the screen, the rest behind each info control.
  const readout = () => {
    const plot = screen.getByRole('group', { name: /Scores against the threshold|הציונים מול הסף/ })
    return document.getElementById(plot.getAttribute('aria-describedby') ?? '')?.textContent
  }

  it('shows the chosen report with its figures, reads a bar out from the keys, and lists every report', async () => {
    server.current = server.add('admin', 'admin')
    open('/admin/reports')
    expect(await screen.findByRole('heading', { name: 'OpenCV SIFT', level: 1 })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Reports' }).getAttribute('aria-current')).toBe('page')
    expect(server.reportsAsked.at(-1)).toEqual({ zone: Intl.DateTimeFormat().resolvedOptions().timeZone })
    // Without dates the pill says since when the reports count.
    expect(screen.getByRole('button', { name: 'Since 6 November' })).toBeTruthy()
    expect(screen.getByText('110')).toBeTruthy()
    expect(screen.getByText('above the threshold')).toBeTruthy()
    expect(screen.getByText('Per day')).toBeTruthy()
    expect([...document.querySelectorAll('.rfig__label')].map((label) => label.textContent)).toEqual(['accepted in 1:1', 'found in 1:N'])
    expect(screen.getByText('another user 1')).toBeTruthy()
    const report = await about('About this report')
    expect(report).toContain('Match above 57 pairs')
    expect(report).toContain('From SD302: plain against plain, 0.1% false accepts.')
    expect(report).toContain('another registered user led')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    const details = await about('Details')
    expect(details).toContain('Rejected12')
    expect(details).toContain('9 of 10 within0.80 s')
    expect(within(screen.getByRole('navigation', { name: 'Reports' })).getAllByRole('button').map((b) => b.textContent)).toEqual(
      ['OpenCV SIFT126', 'Pore SIFT31', 'Pore CNN44', 'SFace58', 'ECAPA-TDNN37', 'Combined test24'])
    expect(readout()).toBe('')
    const plot = screen.getByRole('group', { name: 'Scores against the threshold, in pairs' })
    fireEvent.keyDown(plot, { key: 'ArrowRight' })
    expect(readout()).toBe('7 to 13 pairs: 7 not above it')
    fireEvent.keyDown(plot, { key: 'End' })
    expect(readout()).toBe('464 to 927 pairs: 39 above the threshold')
    fireEvent.keyDown(plot, { key: 'ArrowLeft' })
    expect(readout()).toBe('232 to 463 pairs: 47 above the threshold, 1 of them led by another registered user')
    fireEvent.keyDown(plot, { key: 'Escape' })
    expect(readout()).toBe('')
    // The list moves with the arrow keys too, at once.
    fireEvent.keyDown(screen.getByRole('button', { name: 'OpenCV SIFT, 126 attempts' }), { key: 'ArrowDown' })
    expect(await screen.findByRole('heading', { name: 'Pore SIFT', level: 1 })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Pore CNN, 44 attempts' }))
    expect(await screen.findByRole('heading', { name: 'Pore CNN', level: 1 })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Pore CNN, 44 attempts' }).getAttribute('aria-current')).toBe('true')
    expect(await about('About this report')).toContain('ProvisionalNot from a measured false-accept rate.')
  })

  it('asks the reports again with each filter, and shows a report’s own attempts in the history', async () => {
    server.current = server.add('admin', 'admin')
    open('/admin/reports')
    await screen.findByRole('heading', { name: 'OpenCV SIFT', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Since 6 November' }))
    fireEvent.click(screen.getByRole('option', { name: 'Last 7 days' }))
    await waitFor(() => expect(server.reportsAsked.at(-1)).toMatchObject({ dates: 'week' }))
    fireEvent.click(screen.getByRole('button', { name: '1:1 and 1:N' }))
    fireEvent.click(screen.getByRole('option', { name: 'Identify (1:N)' }))
    await waitFor(() => expect(server.reportsAsked.at(-1)).toMatchObject({ dates: 'week', mode: 'identify' }))
    await waitFor(() => expect(document.querySelector('.reports')?.getAttribute('aria-busy')).toBe('false'))
    const labels = () => [...document.querySelectorAll('.rfig__label')].map((label) => label.textContent)
    expect(labels()).toEqual(['found in 1:N'])
    // Two filters set offer to clear them both.
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show in the history (126)' }))
    expect(await screen.findByRole('heading', { name: 'Attempt history', level: 1 })).toBeTruthy()
    await waitFor(() => expect(server.historyAsked.at(-1)).toMatchObject({ type: 'fingerprint', method: 'opencv-sift', mode: 'identify' }))
    expect(server.historyAsked.at(-1)?.since).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Method: OpenCV SIFT' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Last 7 days' })).toBeTruthy()
  })

  it('reads the combined test’s report in Hebrew, with rescued and stopped', async () => {
    server.current = server.add('admin', 'admin', { language: 'he' })
    open('/admin/reports')
    expect(await screen.findByRole('heading', { name: 'OpenCV SIFT', level: 1 })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'מאז 6 בנובמבר' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'הבדיקה המשולבת, 24 בדיקות' }))
    expect(await screen.findByRole('heading', { name: 'הבדיקה המשולבת', level: 1 })).toBeTruthy()
    const report = await about('על הדוח הזה')
    expect(report).toContain('מאושר מעל 75 נקודות')
    expect(report).toContain('מדיניות 1: משקלות 55, 25 ו־20; יחס משולב גבוה מפי 1,000.')
    expect(report).toContain('סולם זמני לפנים ולקול')
    expect(report).toContain('נספרות רק בדיקות שהסתיימו, וההשוואות שלהן נספרות כאן ולא בדוחות של השיטות.')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.getByText('הציל')).toBeTruthy()
    expect(screen.getByText('עצר')).toBeTruthy()
    expect(screen.getByText('ליום')).toBeTruthy()
    const rescued = screen.getByText('הציל').closest('.rfig') as HTMLElement
    fireEvent.click(within(rescued).getByRole('button', { name: 'פרטים' }))
    expect((await screen.findByRole('dialog', { name: 'פרטים' })).textContent).toBe('טביעת האצבע לבדה לא עברה את 57, והבדיקה עברה.')
    fireEvent.keyDown(screen.getByRole('group', { name: 'הציונים מול הסף, בנקודות' }), { key: 'Home' })
    expect(readout()).toBe('עד 75: 5 לא מעל הסף')
  })

  it('says how many attempts an earlier threshold decided, and when no attempt matches', async () => {
    server.current = server.add('admin', 'admin')
    server.reports = (ask) => (ask.dates === 'today'
      ? reportsAnswer({ n: 0, verify: reportMode(0, 0), identify: reportMode(0, 0) }, { from: '2026-11-24', to: '2026-11-24', unit: 'hour', slots: 24 })
      : reportsAnswer({ earlier: [{ threshold: 50, n: 3 }] }))
    open('/admin/reports')
    expect(await screen.findByText('3 decided by an earlier threshold')).toBeTruthy()
    expect(await about('About this report')).toContain(
      'Earlier thresholds3 of these attempts were decided by an earlier threshold (50) and each keeps its own decision.')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Since 6 November' }))
    fireEvent.click(screen.getByRole('option', { name: 'Today' }))
    expect(await screen.findByRole('heading', { name: 'No attempts match these filters.' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'OpenCV SIFT', level: 1 })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Today' })).toBeTruthy()
    fireEvent.click(within(document.querySelector('.chart__empty') as HTMLElement).getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(server.reportsAsked.at(-1)).toEqual({ zone: Intl.DateTimeFormat().resolvedOptions().timeZone }))
  })
})

// H62: the reports' synthetic answer. OpenCV SIFT's bars double from (6.25, 13.5] on, aligned on 57; its 126 attempts
// are 104 in 1:1 and 22 in 1:N, one of them led by another registered user.
function reportMode(n: number, accepted: number, extra: Partial<ReportMode> = {}): ReportMode {
  return { n, accepted, rejected: n - accepted, own: 0, other: 0, gone: 0, median_ms: n > 0 ? 710 : null, p90_ms: n >= 10 ? 800 : null, ...extra }
}

function siftBars(): ReportBar[] {
  const edge = (k: number) => 58 * 2 ** k - 1
  const counts: Record<number, [number, number, number]> = { [-2]: [0, 0, 7], [-1]: [0, 0, 4], 0: [0, 0, 5], 1: [4, 0, 0], 2: [20, 0, 0], 3: [47, 1, 0], 4: [39, 0, 0] }
  return [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4].map((k) => {
    const [accepted, other, rejected] = counts[k] ?? [0, 0, 0]
    return { k, low: edge(k - 1), high: edge(k), accepted, other, rejected }
  })
}

function twoBars(threshold: number, step: number, accepted: number, rejected: number): ReportBar[] {
  return [
    { k: 0, low: threshold - step, high: threshold, accepted: 0, other: 0, rejected },
    { k: 1, low: threshold, high: threshold + step, accepted, other: 0, rejected: 0 },
  ]
}

// H63: a chart's box as the window lays it out (jsdom has no layout), so the rail and its knob are drawn.
function withBoxes(width = 800, height = 260): () => void {
  const before = globalThis.ResizeObserver
  globalThis.ResizeObserver = class {
    constructor(private readonly report: ResizeObserverCallback) {}
    observe() {
      this.report([{ contentRect: { width, height } } as ResizeObserverEntry], this as unknown as ResizeObserver)
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  return () => {
    globalThis.ResizeObserver = before
  }
}

describe('a method’s threshold (H63)', () => {
  let restore: () => void = () => {}
  beforeEach(() => {
    restore = withBoxes()
  })
  afterEach(() => restore())
  const origin = 'Calibrated on HiScan PRO captures of 24 people'
  const preview = () => document.querySelector('.tedit__preview p')?.textContent ?? ''

  it('is changed on its rail: the knob and the field move together, the preview counts, and the password confirms', async () => {
    server.current = server.add('admin', 'admin')
    open('/admin/reports')
    await screen.findByRole('heading', { name: 'OpenCV SIFT', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Since 6 November' }))
    fireEvent.click(screen.getByRole('option', { name: 'Last 7 days' }))
    await waitFor(() => expect(server.reportsAsked.at(-1)).toMatchObject({ dates: 'week' }))
    // The threshold is a handle on the rail; its edit icon grows it into the editor.
    expect((await screen.findByRole('slider', { name: 'Threshold of OpenCV SIFT' })).getAttribute('aria-valuetext')).toBe('Match above 57 pairs')
    fireEvent.click(await screen.findByRole('button', { name: 'Change the threshold of OpenCV SIFT' }))
    // The filters are cleared while the threshold is changed, and wait with the list until it is done.
    await waitFor(() => expect(server.reportsAsked.at(-1)).toEqual({ zone: Intl.DateTimeFormat().resolvedOptions().timeZone }))
    expect(document.querySelector('.filters')?.hasAttribute('inert')).toBe(true)
    expect(document.querySelector('.report-list')?.hasAttribute('inert')).toBe(true)
    expect(screen.getByRole('dialog', { name: 'Threshold of OpenCV SIFT' })).toBeTruthy()
    const knob = screen.getByRole('slider', { name: 'New threshold, on the rail' })
    const field = screen.getByLabelText('New threshold') as HTMLInputElement
    expect([knob.getAttribute('aria-valuenow'), field.value]).toEqual(['57', '57'])
    fireEvent.keyDown(knob, { key: 'ArrowRight', shiftKey: true })
    expect([knob.getAttribute('aria-valuenow'), field.value]).toEqual(['67', '67'])
    await waitFor(() => expect(server.thresholdPreviews.at(-1)).toEqual({ code: 'opencv-sift', threshold: 67 }))
    fireEvent.click(screen.getByRole('button', { name: 'Raise' }))
    expect(field.value).toBe('68')
    fireEvent.change(field, { target: { value: '100' } })
    expect(knob.getAttribute('aria-valuenow')).toBe('100')
    expect(knob.getAttribute('aria-valuetext')).toBe('Match above 100 pairs')
    fireEvent.change(field, { target: { value: '10,000' } }) // a thousands separator is never taken for a decimal
    expect(field.getAttribute('aria-invalid')).toBe('true')
    expect(knob.getAttribute('aria-valuenow')).toBe('100')
    fireEvent.blur(field)
    await waitFor(() => expect(server.thresholdPreviews.at(-1)).toEqual({ code: 'opencv-sift', threshold: 100 }))
    await waitFor(() => expect(preview()).toContain('of 126 would have been decided otherwise'))
    fireEvent.click(screen.getByRole('button', { name: 'What would change' }))
    const changes = (await screen.findByRole('dialog', { name: 'What would change' })).textContent
    expect(changes).toContain('3 accepted in verification (1:1) would be rejected')
    expect(changes).toContain('1 found in identification (1:N) would not be found')
    expect(changes).toContain('Each keeps its own decision.')
    const next = screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement
    expect(next.disabled).toBe(true) // where the value comes from is still missing
    fireEvent.click(screen.getByRole('button', { name: 'Other' }))
    type('Where the new value comes from', origin)
    expect(next.disabled).toBe(false)
    fireEvent.click(next)
    // The password's step takes the editor's place, with the change in one line; the knob stays.
    await waitFor(() => expect(document.querySelector('.tedit--confirm .tedit__title')?.textContent).toBe('Confirm with your password'))
    expect(document.querySelector('.tedit__summary')?.textContent).toBe('OpenCV SIFT: from 57 to 100 pairs')
    expect(document.querySelector('.tedit__origin-line')?.textContent).toBe(origin)
    expect(knob.getAttribute('aria-disabled')).toBe('true')
    type('Your password, to confirm', 'not the right one')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('The password is wrong.')).toBeTruthy()
    type('Your password, to confirm', 'admin password 1')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect((await screen.findByText('Threshold saved: match above 100 pairs')).closest('[role=status]')).toBeTruthy()
    expect(server.thresholdChanges).toEqual([{ code: 'opencv-sift', password: 'admin password 1', expected: 57, threshold: 100,
      origin, provisional: false }])
    expect(await screen.findByText('126 decided by an earlier threshold')).toBeTruthy()
    expect(await about('About this report')).toContain(`Match above 100 pairsSet on 27 November 2026: ${origin}`)
    expect(document.querySelector('.filters')?.hasAttribute('inert')).toBe(false)
    // The audit log names the method; what changed is behind the row's info control (Light Table 3, 2026-11-29).
    fireEvent.click(screen.getByRole('link', { name: 'Audit log' }))
    expect(await screen.findByText('Threshold changed')).toBeTruthy()
    expect(screen.queryByText(`From 57 to 100 pairs, not provisional. Origin: ${origin}.`)).toBeNull()
    expect(await about('About this change')).toBe(`From 57 to 100 pairs, not provisional. Origin: ${origin}.`)
  })

  it('is dragged on the rail, and a cancelled change leaves the report as it was', async () => {
    server.current = server.add('admin', 'admin')
    open('/admin/reports')
    await screen.findByRole('heading', { name: 'OpenCV SIFT', level: 1 })
    // Dragging the handle starts the change; letting go grows the editor out of it.
    const handle = await screen.findByRole('slider', { name: 'Threshold of OpenCV SIFT' })
    fireEvent.pointerDown(handle, { clientX: 300, button: 0, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientX: 520, pointerId: 1 })
    expect(Number(handle.getAttribute('aria-valuenow'))).toBeGreaterThan(57)
    fireEvent.pointerUp(handle, { pointerId: 1 })
    const knob = await screen.findByRole('slider', { name: 'New threshold, on the rail' })
    const plot = screen.getByRole('group', { name: 'Scores against the threshold, in pairs' })
    // The rail runs over 800 pixels of ln(1 + pairs); a press at its end sets the highest value it shows.
    fireEvent.pointerDown(plot, { clientX: 798, button: 0, pointerId: 2 })
    const far = Number(knob.getAttribute('aria-valuenow'))
    expect(far).toBeGreaterThan(900)
    fireEvent.pointerMove(plot, { clientX: 400, pointerId: 2 })
    fireEvent.pointerUp(plot, { pointerId: 2 })
    expect(Number(knob.getAttribute('aria-valuenow'))).toBeLessThan(far)
    // Escape ends the change as Cancel does.
    fireEvent.keyDown(screen.getByLabelText('New threshold'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Threshold of OpenCV SIFT' })).toBeNull())
    expect(screen.getByRole('slider', { name: 'Threshold of OpenCV SIFT' }).getAttribute('aria-valuenow')).toBe('57')
    expect(server.thresholdChanges).toEqual([])
  })

  it('says so when another administrator changed the threshold first', async () => {
    server.current = server.add('admin', 'admin')
    server.thresholdTaken = true
    open('/admin/reports')
    await screen.findByRole('heading', { name: 'OpenCV SIFT', level: 1 })
    fireEvent.click(await screen.findByRole('button', { name: 'Change the threshold of OpenCV SIFT' }))
    fireEvent.change(await screen.findByLabelText('New threshold'), { target: { value: '60' } })
    fireEvent.click(screen.getByRole('button', { name: 'Measured on this system' }))
    await waitFor(() => expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    type('Your password, to confirm', 'admin password 1')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const notice = await screen.findByRole('alert')
    expect(notice.textContent).toContain(TEXTS.en.errors.threshold_changed)
    // The notice arrives as the editor starts to leave; motion removes it on the next frame.
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Threshold of OpenCV SIFT' })).toBeNull())
    fireEvent.click(within(notice).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('reads in Hebrew, with the face card naming a changed threshold’s origin and day', async () => {
    server.current = server.add('admin', 'admin', { language: 'he' })
    open('/admin/reports')
    await screen.findByRole('heading', { name: 'OpenCV SIFT', level: 1 })
    fireEvent.click(await screen.findByRole('button', { name: 'שינוי הסף של OpenCV SIFT' }))
    const field = await screen.findByLabelText('הסף החדש')
    fireEvent.change(field, { target: { value: '100' } })
    await waitFor(() => expect(preview()).toContain('מתוך 126 היו מוחלטים אחרת'))
    fireEvent.click(screen.getByRole('button', { name: 'מה היה משתנה' }))
    const changes = (await screen.findByRole('dialog', { name: 'מה היה משתנה' })).textContent
    expect(changes).toContain('3 שהתקבלו באימות (1:1) היו נדחים')
    expect(changes).toContain('אחד שנמצא בזיהוי (1:N) לא היה נמצא')
    fireEvent.click(screen.getByRole('button', { name: 'אחר' }))
    type('מאיפה הערך החדש', 'כויל על לכידות של 24 אנשים')
    fireEvent.click(screen.getByRole('button', { name: 'המשך' }))
    await waitFor(() => expect(document.querySelector('.tedit--confirm .tedit__title')?.textContent).toBe('אישור בסיסמה'))
    expect(document.querySelector('.tedit__summary')?.textContent).toBe('OpenCV SIFT: מ־57 ל־100 זוגות')
    cleanup()
    server.faceThreshold = { threshold: 0.4, threshold_origin: 'נמוך יותר למצלמה של המשרד', threshold_changed_at: '2026-11-27T10:00:00+00:00' }
    server.current = server.add('noa', 'user', { language: 'he' })
    open('/face')
    expect(await screen.findByText('מקבל מעל 0.4, נקבע ב־27 בנובמבר 2026: נמוך יותר למצלמה של המשרד.')).toBeTruthy()
  })
})

// Light Table 3: a report's details, behind its info control.
async function about(label: string | RegExp) {
  fireEvent.click(screen.getAllByRole('button', { name: label })[0]!)
  return (await screen.findByRole('dialog', { name: label })).textContent
}

function reportsAnswer(sift: Partial<MethodReport> = {}, range: ReportsAnswer['range'] = { from: '2026-11-06', to: '2026-11-24', unit: 'day', slots: 19 }): ReportsAnswer {
  const slots = Array.from({ length: range.slots }, (_, index) => ({ accepted: index === 2 ? 15 : 5, other: 0, rejected: index === 2 ? 2 : 1 }))
  const method = (code: MethodReport['code'], modality: MethodReport['modality'], scale: MethodReport['scale'], threshold: number,
    provisional: boolean, verify: ReportMode, identify: ReportMode, step: number): MethodReport => ({
    code, modality, scale, threshold, provisional, n: verify.n + identify.n, verify, identify,
    bars: twoBars(threshold, step, verify.accepted + identify.accepted, verify.rejected + identify.rejected), slots, earlier: [],
  })
  const reports: Report[] = [
    { ...method('opencv-sift', 'fingerprint', 'pairs', 57, false, reportMode(104, 92), reportMode(22, 18, { own: 16, other: 1, gone: 1 }), 58), bars: siftBars(), ...sift },
    method('pore-sift', 'fingerprint', 'pairs', 37, true, reportMode(26, 18), reportMode(5, 3, { own: 3 }), 38),
    method('learned-pore', 'fingerprint', 'pairs', 21, true, reportMode(38, 30), reportMode(6, 5, { own: 5 }), 22),
    method('sface', 'face', 'similarity', 0.363, false, reportMode(44, 36), reportMode(14, 12, { own: 11, other: 1 }), 0.05),
    method('ecapa-voxceleb', 'voice', 'similarity', 0.25, false, reportMode(25, 21), reportMode(12, 10, { own: 8, other: 2 }), 0.05),
    {
      code: 'combined', modality: 'combined', scale: 'points', threshold: 75, n: 24,
      verify: reportMode(19, 15, { rescued: 2, stopped: 1 }), identify: reportMode(5, 4, { own: 4, rescued: 0, stopped: 0 }),
      bars: twoBars(75, 5, 19, 5), slots,
      policy: { id: 1, weights: { fingerprint: 55, face: 25, voice: 20 }, budget: 6, threshold: 75, provisional: ['face', 'voice'] },
      earlier: [],
    },
  ]
  return { range, reports }
}

// Fingerprint enrolment (H33). The images are placeholders and the arrays are tiny; the canvases do not draw
// in jsdom, so these tests follow the texts and the flow.
const CHECKS = [
  { name: 'size', passed: true, detail: '1000x1000 (expected 1000x1000)' },
  { name: 'resolution', passed: true, detail: '1000x1000 ppi (expected 1000)' },
  { name: 'ridge texture', passed: true, detail: 'centre spread 61.2 gray levels (at least 20)' },
  { name: 'fine detail', passed: true, detail: 'a 500 ppi round trip keeps 0.180 (at most 0.40)' },
  { name: 'quality', passed: true, detail: 'NFIQ 2 score 64 (at least 35)', score: 64 },
]

function b64(bytes: Uint8Array): string {
  let text = ''
  for (const b of bytes) text += String.fromCharCode(b)
  return btoa(text)
}

function template(placement: number) {
  return {
    id: `10000000-0000-4000-8000-00000000000${placement}`,
    sample_id: `20000000-0000-4000-8000-00000000000${placement}`,
    placement,
    algorithm: 'opencv-sift',
    version: '606c8d33a7a27570b5bb55cca8248259b9b6ba8a',
    created_at: '2026-11-06T10:00:00+00:00',
    keypoints: 3,
    points: b64(new Uint8Array(new Float32Array([100, 200, 400, 500, 800, 900]).buffer)),
    descriptors: b64(new Uint8Array(3 * 128).map((_, i) => i % 256)),
    template_length: 4_300_000,
    sealed: { length: 4_300_066, head: b64(new Uint8Array(98)), tag: b64(new Uint8Array(16)), magic: 4, version: 2, salt: 32, nonce: 12, ciphertext: 4_300_000, tag_bytes: 16 },
  }
}

function kept(placement: number, pairs: Array<[number, number, number]>): EnrolmentEvent {
  return {
    type: 'kept', placement, image: 'AAAA', checks: CHECKS, keypoints: 3,
    pairs: pairs.map(([probe, reference, score]) => ({ probe, reference, score, accepted: score > 57 })),
  }
}

const STARTED: EnrolmentEvent = { type: 'started', finger: 7, placements: 3, quality_minimum: 35, threshold: 57, most_kept: 6 }

const SAVED: EnrolmentEvent = {
  type: 'saved',
  enrolment: { id: '30000000-0000-4000-8000-000000000001', finger: 7, created_at: '2026-11-06T10:00:00+00:00', replaced_previous: false },
  samples: [1, 2, 3].map((placement) => ({ id: `20000000-0000-4000-8000-00000000000${placement}`, placement, captured_at: '2026-11-06T10:00:00+00:00', media_type: 'image/png', sealed_length: 330_066, quality: 64 })),
  templates: [template(1), template(2), template(3)],
  pairs: [
    { probe: 2, reference: 1, score: 601, accepted: true },
    { probe: 3, reference: 1, score: 384, accepted: true },
    { probe: 3, reference: 2, score: 562, accepted: true },
  ],
  threshold: 57,
  pending_methods: ['pore-sift', 'learned-pore'],
  not_kept: [],
}

// A modality's tile on the home screen (Light Table 3): one link, named by the modality and then its state.
async function cardLink(modality: string) {
  return screen.findByRole('link', { name: new RegExp(`^${modality}`) })
}

async function openFingerprint() {
  server.add('dana', 'user')
  open('/sign-in')
  await signIn('dana', 'dana password 1')
  fireEvent.click(await cardLink('Fingerprint'))
  await screen.findByRole('heading', { name: 'Choose a finger' })
}

describe('fingerprint enrolment (H33)', () => {
  // Flow 3 (Light Table 3, 2026-11-30): the placements land in a tray under the scanner's glass, OpenCV SIFT's pair
  // scores between them; the stored template is a stack of layers, one of them chosen at a time.
  it('enrols the chosen finger on the scanner’s glass, then shows how its template is stored', async () => {
    server.enrolment = [
      STARTED,
      { type: 'place', placement: 1, kept: 0 }, { type: 'checking' }, kept(1, []), { type: 'lift' },
      { type: 'place', placement: 2, kept: 1 }, { type: 'checking' }, kept(2, [[2, 1, 601]]), { type: 'lift' },
      { type: 'place', placement: 3, kept: 2 }, { type: 'checking' }, kept(3, [[3, 1, 384], [3, 2, 562]]),
      { type: 'matched', placements: [1, 2, 3] },
      SAVED,
    ]
    await openFingerprint()
    const left = screen.getByRole('group', { name: 'Left hand' })
    fireEvent.click(within(left).getByRole('button', { name: 'Index' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enrol this finger' }))
    // The pairs are read out as their arcs are drawn, once the third capture has landed in the tray.
    expect(await screen.findByText('Placement 3 with 1: 384, a match')).toBeTruthy()
    await screen.findByRole('heading', { name: 'How it is stored' }, { timeout: 4000 })
    expect(server.enrolments).toEqual([7])
    expect(screen.getByText('Shown once, from memory, before it was sealed')).toBeTruthy()
    const layers = screen.getByRole('radiogroup', { name: 'Layers' })
    expect(within(layers).getByRole('radio', { name: /^All layers/ }).getAttribute('aria-checked')).toBe('true')
    expect(within(layers).queryByRole('radio', { name: /^Pores/ })).toBeNull() // no Pore SIFT in this enrolment
    fireEvent.click(within(layers).getByRole('radio', { name: /^Points/ }))
    await screen.findByRole('heading', { name: '3 points' })
    // A point chosen on the print opens its 128 values; the arrows step from point to point.
    const sheet = document.querySelector<HTMLElement>('.template-sheet__canvas--points')!
    sheet.getBoundingClientRect = () =>
      ({ x: 0, y: 0, left: 0, top: 0, width: 1000, height: 1000, right: 1000, bottom: 1000, toJSON: () => ({}) }) as DOMRect
    fireEvent.click(sheet, { clientX: 400, clientY: 500 })
    const values = await screen.findByRole('dialog', { name: 'The point’s 128 values' })
    expect(within(values).getByText('Point 2 at 400, 500')).toBeTruthy()
    fireEvent.click(within(values).getByRole('button', { name: 'The numbers' }))
    expect(within(values).getAllByRole('cell')).toHaveLength(128)
    fireEvent.keyDown(sheet, { key: 'ArrowRight' })
    expect(await screen.findByText('Point 3 at 800, 900', { selector: '.point-values__title' })).toBeTruthy()
    // Another placement's template is its own: nothing of it is chosen yet.
    fireEvent.click(screen.getByRole('radio', { name: 'Placement 2' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'The point’s 128 values' })).toBeNull())
    fireEvent.click(within(layers).getByRole('radio', { name: /^The template/ }))
    await screen.findByRole('heading', { name: '3 × 128' })
    fireEvent.click(within(layers).getByRole('radio', { name: /^Sealed/ }))
    await screen.findByRole('heading', { name: 'Sealed' })
    expect(screen.getByText('MBS1 header · 4 bytes')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Why it was accepted' }))
    const why = await screen.findByRole('dialog', { name: 'Why it was accepted' })
    expect(within(why).getByText('OpenCV SIFT · above 57')).toBeTruthy()
    expect(within(why).getByText('601')).toBeTruthy()
    expect(within(why).getAllByText('match')).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await screen.findByText('Enrolled')
    expect(screen.getByRole('button', { name: 'Enrol again' })).toBeTruthy()
    // What an enrolment means is behind its info control (Light Table 3).
    fireEvent.click(screen.getByRole('button', { name: 'About enrolment' }))
    expect(screen.getByText('A new enrolment replaces the earlier one; the earlier one stays stored.')).toBeTruthy()
  })

  it('asks for one more placement when no three match, and keeps the three that do', async () => {
    server.enrolment = [
      STARTED,
      { type: 'place', placement: 1, kept: 0 }, { type: 'checking' }, kept(1, []), { type: 'lift' },
      { type: 'place', placement: 2, kept: 1 }, { type: 'checking' }, kept(2, [[2, 1, 601]]), { type: 'lift' },
      { type: 'place', placement: 3, kept: 2 }, { type: 'checking' }, kept(3, [[3, 1, 8], [3, 2, 8]]),
      { type: 'another_placement', kept: 3 }, { type: 'lift' },
    ]
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Right hand' })).getByRole('button', { name: 'Middle' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enrol this finger' }))
    expect(await screen.findByText('They don’t all match yet: one more placement')).toBeTruthy()
    // The tray makes room for a fourth placement; the arcs of the third say it matches neither.
    expect(await screen.findByText('Placement 4, not taken yet')).toBeTruthy()
    expect(await screen.findByText('Placement 3 with 1: 8, no match')).toBeTruthy()
    const saved: EnrolmentEvent = {
      ...SAVED,
      samples: SAVED.samples.map((sample, index) => ({ ...sample, placement: [1, 2, 4][index]! })),
      templates: [template(1), template(2), template(4)],
      pairs: [
        { probe: 2, reference: 1, score: 601, accepted: true },
        { probe: 4, reference: 1, score: 579, accepted: true },
        { probe: 4, reference: 2, score: 558, accepted: true },
      ],
      not_kept: [3],
    }
    for (const event of [{ type: 'place', placement: 4, kept: 3 }, { type: 'checking' },
      kept(4, [[4, 1, 579], [4, 2, 558], [4, 3, 7]]), { type: 'matched', placements: [1, 2, 4] }, saved] as EnrolmentEvent[]) {
      act(() => server.emitEnrolment(event))
    }
    await screen.findByRole('heading', { name: 'How it is stored' }, { timeout: 4000 })
    const placements = screen.getByRole('radiogroup', { name: 'Placement' })
    expect(within(placements).getAllByRole('radio').map((radio) => radio.getAttribute('aria-label'))).toEqual(['Placement 1', 'Placement 2', 'Placement 4'])
    fireEvent.click(screen.getByRole('button', { name: 'Why it was accepted' }))
    const why = await screen.findByRole('dialog', { name: 'Why it was accepted' })
    expect(within(why).getByText('Placement 3 did not match the others.')).toBeTruthy()
  })

  it('says why a capture was not kept, words a failure, and tries again', async () => {
    server.enrolment = [
      STARTED,
      { type: 'place', placement: 1, kept: 0 }, { type: 'checking' },
      { type: 'rejected', reason: 'quality', image: 'AAAA', checks: [...CHECKS.slice(0, 4), { name: 'quality', passed: false, detail: 'NFIQ 2 score 20 (at least 35)', score: 20 }], score: 20, minimum: 35 },
      { type: 'lift' },
    ]
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Right hand' })).getByRole('button', { name: 'Thumb' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enrol this finger' }))
    expect(await screen.findByText('Quality 20; at least 35 is needed')).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'Lift the finger' })).toBeTruthy()
    act(() => server.emitEnrolment({ type: 'failed', error: 'no_finger' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'No finger was placed within a minute.')
    expect(await screen.findByRole('heading', { name: 'The enrolment stopped' })).toBeTruthy()
    server.enrolment = [STARTED, { type: 'place', placement: 1, kept: 0 }]
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Place your right thumb' })).toBeTruthy()
    expect(server.enrolments).toEqual([1, 1])
  })

  it('stops the scanner when the enrolment is cancelled or left', async () => {
    server.enrolment = [STARTED, { type: 'place', placement: 1, kept: 0 }]
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Left hand' })).getByRole('button', { name: 'Ring' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enrol this finger' }))
    await screen.findByRole('heading', { name: 'Place your left ring' })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(server.cancelled).toBe(1)
    act(() => server.emitEnrolment({ type: 'failed', error: 'cancelled' }))
    expect(await screen.findByRole('heading', { name: 'Enrolment cancelled' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByRole('heading', { name: 'Place your left ring' })
    fireEvent.click(screen.getByRole('link', { name: 'Home' }))
    await screen.findByRole('heading', { name: /Hello/ })
    expect(server.cancelled).toBe(2)
  })

  it('shows the screens in Hebrew too', async () => {
    server.add('noa', 'user', { language: 'he' })
    open('/sign-in')
    await signIn('noa', 'noa password 1')
    fireEvent.click(await cardLink('טביעת אצבע'))
    expect(await screen.findByRole('heading', { name: 'בחירת אצבע' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'יד שמאל' })).toBeTruthy()
  })
})

const VERIFIED: VerificationEvent = {
  type: 'verified', attempt_id: '00000000-0000-4000-8000-000000000001', at: '2026-11-06T10:00:00Z',
  finger: 7, algorithm: 'opencv-sift', score: 88, threshold: 57, threshold_origin: 'SD302 plain vs plain, FAR 0.1 % (RxJ)',
  accepted: true, duration_ms: 430,
  capture: { attempt_id: '00000000-0000-4000-8000-000000000001', at: '2026-11-06T10:00:00Z', reused: false },
  comparisons: [
    { placement: 1, score: 40, accepted: false, computed: true },
    { placement: 2, score: 57, accepted: false, computed: true },
    { placement: 4, score: 88, accepted: true, computed: true },
  ],
}
const VERIFY_STARTED: VerificationEvent = { type: 'started', finger: 7, threshold: 57, quality_minimum: 35, references: 3 }

async function startVerification() {
  await openFingerprint()
  fireEvent.click(within(screen.getByRole('group', { name: 'Left hand' })).getByRole('button', { name: /Index/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Verify (1:1)' }))
  if (server.fingers.includes(7)) fireEvent.click(await screen.findByRole('button', { name: 'Start verification' }))
}

describe('fingerprint verification (H35)', () => {
  it('chooses Pore SIFT, guides preparation and shows its saved provisional result (H38)', async () => {
    server.fingers = [7]
    server.verification = [VERIFY_STARTED, { type: 'preparing_templates', completed: 1, total: 3 }]
    await openFingerprint()
    expect(screen.queryByRole('radio')).toBeNull()
    fireEvent.click(within(screen.getByRole('group', { name: 'Left hand' })).getByRole('button', { name: /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Verify (1:1)' }))
    expect(screen.getByRole('radio', { name: 'OpenCV SIFT' })).toHaveProperty('checked', true)
    fireEvent.click(screen.getByRole('radio', { name: 'Pore SIFT' }))
    expect(server.verifications).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Start verification' }))
    expect(await screen.findByText('Preparing Pore SIFT')).toBeTruthy()
    expect(screen.getByText('Templates 1 of 3')).toBeTruthy()
    expect(server.verifications[0]?.algorithm).toBe('pore-sift')
    act(() => server.emitVerification({ ...VERIFIED, algorithm: 'pore-sift', score: 45, threshold: 37,
      threshold_provisional: true,
      comparisons: VERIFIED.comparisons.map((c) => ({ ...c, score: 45, accepted: true })) }))
    expect(await screen.findByRole('heading', { name: 'Fingerprint matches' })).toBeTruthy()
    expect(screen.getByRole('meter', { name: 'Matching pores' })).toHaveProperty('value', 45)
    expect(screen.getByText('Match above 37')).toBeTruthy()
    // Light Table 3 (flow 2): where the threshold comes from is behind the result's info control.
    expect(await about('About this result')).toMatch(/This threshold is provisional on the HiScan PRO/)
  })

  it('cancels preparation and retries with the selected method (H38)', async () => {
    server.fingers = [7]
    server.verification = [{ type: 'preparing_templates', completed: 0, total: 3 }]
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Left hand' })).getByRole('button', { name: /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Verify (1:1)' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Pore SIFT' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start verification' }))
    await screen.findByText('Templates 0 of 3')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await screen.findByText('Verification cancelled')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(server.verifications).toHaveLength(2))
    expect(server.verifications.map((run) => run.algorithm)).toEqual(['pore-sift', 'pore-sift'])
  })

  it('keeps an unavailable method disabled and OpenCV SIFT usable (H38)', async () => {
    server.poreAvailable = false
    server.fingers = [7]
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Left hand' })).getByRole('button', { name: /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Verify (1:1)' }))
    expect(screen.getByRole('radio', { name: 'Pore SIFT' })).toHaveProperty('disabled', true)
    expect(screen.getByRole('radio', { name: 'OpenCV SIFT' })).toHaveProperty('disabled', false)
    // Light Table 3 (flow 2): a short tag on its card, the reason behind the card's info control.
    expect(screen.getAllByText('unavailable').length).toBeGreaterThan(0)
    expect(await about('How Pore SIFT works')).toContain('This method is unavailable on this computer. Check the server configuration.')
  })

  it('starts just one verification in development StrictMode', async () => {
    server.current = server.add('dana', 'user')
    server.fingers = [7]
    server.verification = [VERIFY_STARTED, { type: 'place', capture: 1, maximum: 12 }]
    open('/fingerprint', true)
    fireEvent.click(within(await screen.findByRole('group', { name: 'Left hand' })).getByRole('button', { name: /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Verify (1:1)' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Start verification' }))
    await screen.findByText('Place your left index')
    expect(server.verifications).toHaveLength(1)
    expect(server.verificationCancels).toEqual([])
  })

  it('starts just one enrolment in development StrictMode', async () => {
    server.current = server.add('dana', 'user')
    server.enrolment = [STARTED, { type: 'place', placement: 1, kept: 0 }]
    open('/fingerprint', true)
    fireEvent.click(within(await screen.findByRole('group', { name: 'Left hand' })).getByRole('button', { name: /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Enrol this finger' }))
    await screen.findByRole('heading', { name: 'Place your left index' })
    expect(server.enrolments).toEqual([7])
    expect(server.cancelled).toBe(0)
  })

  // Light Table 3 (2026-11-30): a finger not enrolled offers its enrolment only; a finger whose enrolment went away while
  // it was chosen is still said so (H15).
  it('offers only enrolment for a finger that is not enrolled', async () => {
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Left hand' })).getByRole('button', { name: 'Index' }))
    expect(screen.queryByRole('button', { name: 'Verify (1:1)' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Enrol this finger' })).toBeTruthy()
  })

  it('offers enrolment again when a finger’s enrolment went away after it was chosen', async () => {
    server.fingers = [7]
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Left hand' })).getByRole('button', { name: /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Verify (1:1)' }))
    // The server's answer once the finger's enrolment is gone (deleted elsewhere after it was chosen).
    server.verification = [{ type: 'failed', error: 'not_enrolled' }]
    fireEvent.click(await screen.findByRole('button', { name: 'Start verification' }))
    expect(await screen.findByText('This finger is not enrolled.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Enrol this finger again' }))
    await waitFor(() => expect(server.enrolments).toEqual([7]))
  })

  it('shows the saved decision, each original placement score and processing time', async () => {
    server.fingers = [7]
    server.verification = [VERIFY_STARTED, { type: 'captured', image: 'AAAA', checks: CHECKS }, VERIFIED]
    await startVerification()
    expect(await screen.findByRole('heading', { name: 'Fingerprint matches' })).toBeTruthy()
    expect(screen.getByRole('meter')).toHaveProperty('value', 88)
    // Light Table 3 (flow 2): the three comparisons and the time are behind the result's info control, and the saving is a
    // toast that follows the result.
    const details = await about('About this result')
    expect(details).toMatch(/Placement 1s*40/)
    expect(details).toMatch(/Placement 4s*88s*Highest score/)
    expect(details).toMatch(/Processing times*0.43 s/)
    expect(await screen.findByText('The result and its encrypted capture were saved.', {}, { timeout: 3000 })).toBeTruthy()
    server.verification = [VERIFY_STARTED, { type: 'place', capture: 1, maximum: 12 }]
    fireEvent.click(screen.getByRole('button', { name: 'Verify again' }))
    expect(await screen.findByText('Place your left index')).toBeTruthy()
    expect(screen.queryByText('Fingerprint matches')).toBeNull()
    expect(server.verifications).toHaveLength(2)
    expect(server.verifications[0]?.runId).not.toBe(server.verifications[1]?.runId)
  })

  it('treats a non-match as a completed result with practical retry guidance', async () => {
    server.fingers = [7]
    server.verification = [{ ...VERIFIED, accepted: false, score: 57,
      comparisons: VERIFIED.comparisons.map((p) => ({ ...p, score: 57, accepted: false })) }]
    await startVerification()
    expect(await screen.findByRole('heading', { name: 'Fingerprint does not match' })).toBeTruthy()
    expect(screen.getByText(/Check that you selected the correct finger/)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('guides a quality retry and reports a cancelled run without a result', async () => {
    server.fingers = [7]
    server.verification = [VERIFY_STARTED, { type: 'rejected', image: 'AAAA', checks: CHECKS, score: 20, minimum: 35 }, { type: 'lift' }]
    await startVerification()
    expect(await screen.findByText(/The quality is 20, below the minimum of 35/)).toBeTruthy()
    expect(screen.getByText('Lift the finger')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Verification cancelled')).toBeTruthy()
    expect(screen.queryByText('The result and its encrypted capture were saved.')).toBeNull()
    expect(server.verificationCancels).toEqual([server.verifications[0]?.runId])
  })

  it('cancels on navigation and ignores events from the old run after returning', async () => {
    server.fingers = [7]
    server.verification = [VERIFY_STARTED, { type: 'place', capture: 1, maximum: 12 }]
    await startVerification()
    await screen.findByText('Place your left index')
    const previous = server.verifications[0]!.runId
    fireEvent.click(screen.getByRole('link', { name: 'Home' }))
    await screen.findByRole('heading', { name: /Hello/ })
    expect(server.verificationCancels).toEqual([previous])
    fireEvent.click(await cardLink('Fingerprint'))
    fireEvent.click(within(await screen.findByRole('group', { name: 'Left hand' })).getByRole('button', { name: /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Verify (1:1)' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Start verification' }))
    await screen.findByText('Place your left index')
    act(() => server.emitVerification(VERIFIED, previous))
    expect(screen.queryByText('Fingerprint matches')).toBeNull()
  })

  it('offers re-enrolment for missing templates and words a lost connection', async () => {
    server.fingers = [7]
    server.verification = [{ type: 'failed', error: 'templates_unavailable' }]
    await startVerification()
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'The three stored templates are incomplete. Enrol this finger again.')
    expect(screen.getByRole('button', { name: 'Enrol this finger again' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the fingers' }))
    server.verification = [{ type: 'failed', error: 'server_unreachable' }]
    fireEvent.click(await screen.findByRole('button', { name: 'Verify (1:1)' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Start verification' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'The connection to the server ended. A completed result may already have been saved. Check the server before starting a new verification.')
  })

  it('shows the verification result in Hebrew with the same scores', async () => {
    server.current = server.add('noa', 'user', { language: 'he' })
    server.fingers = [7]
    server.verification = [VERIFIED]
    open('/fingerprint')
    fireEvent.click(within(await screen.findByRole('group', { name: 'יד שמאל' })).getByRole('button', { name: /מורה/ }))
    fireEvent.click(screen.getByRole('button', { name: 'אימות (1:1)' }))
    fireEvent.click(await screen.findByRole('button', { name: 'התחלת האימות' }))
    expect(await screen.findByRole('heading', { name: 'נמצאה התאמה לטביעת האצבע' })).toBeTruthy()
    expect(await about('על התוצאה')).toMatch(/הנחה 4s*88/)
    expect(appDirection()).toBe('rtl')
  })
})

describe('the same capture with another method (H59)', () => {
  it.each(['en', 'he'] as const)('compares the capture of a result again with another method, without scanning, in %s', async (language) => {
    server.current = server.add('dana', 'user', { language })
    server.fingers = [7]
    const he = language === 'he'
    const takenAt = new Date().toISOString()
    const origin = { attempt_id: '00000000-0000-4000-8000-000000000001', at: takenAt }
    server.verification = [{ type: 'captured', image: 'cG5n', checks: [] },
      { ...VERIFIED, accepted: false, score: 31, capture: { ...origin, reused: false } }]
    open('/fingerprint')
    fireEvent.click(within(await screen.findByRole('group', { name: he ? 'יד שמאל' : 'Left hand' })).getByRole('button', { name: he ? /מורה/ : /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: he ? 'אימות (1:1)' : 'Verify (1:1)' }))
    fireEvent.click(await screen.findByRole('button', { name: he ? 'התחלת האימות' : 'Start verification' }))
    // A non-match offers another method too.
    fireEvent.click(await screen.findByRole('button', { name: he ? 'החלפת שיטה' : 'Change method' }))
    const card = (await screen.findByText(he ? /^הסריקה מ־/ : /^The capture from /)).closest('figure')!
    expect(card.textContent).toContain(he ? 'OpenCV SIFT: אין התאמה, ציון 31' : 'OpenCV SIFT: no match, score 31')
    // The method it was compared with is marked, and choosing it again starts a new scan.
    expect(screen.getByText(he ? 'כבר הושוותה' : 'already compared')).toBeTruthy()
    expect(screen.getByRole('button', { name: he ? 'התחלת האימות' : 'Start verification' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: he ? 'להשוות את אותה סריקה' : 'Compare the same capture' })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Pore SIFT' }))
    expect([...screen.getByRole('button', { name: he ? 'לסרוק מחדש' : 'Scan again' }).closest('.flow__actions')!.querySelectorAll('button')]
      .map((button) => button.textContent)).toEqual(he ? ['להשוות את אותה סריקה', 'לסרוק מחדש'] : ['Compare the same capture', 'Scan again'])
    server.verification = []
    fireEvent.click(screen.getByRole('button', { name: he ? 'להשוות את אותה סריקה' : 'Compare the same capture' }))
    await waitFor(() => expect(server.verifications).toHaveLength(2))
    expect(server.verifications[1]).toMatchObject({ finger: 7, algorithm: 'pore-sift', captureFrom: origin.attempt_id })
    // The capture is on the scanner's glass at once, and nothing is scanned.
    expect(await screen.findByText(he ? 'אותה סריקה' : 'The same capture')).toBeTruthy()
    expect(screen.getByText(he ? /^הסריקה מ־/ : /^The capture from /)).toBeTruthy()
    act(() => server.emitVerification({ type: 'captured', image: 'cG5n', checks: [], reused: origin }))
    act(() => server.emitVerification({ ...VERIFIED, attempt_id: '00000000-0000-4000-8000-000000000002', algorithm: 'pore-sift',
      score: 45, threshold: 37, capture: { ...origin, reused: true } }))
    await screen.findByRole('button', { name: he ? 'החלפת שיטה' : 'Change method' })
    expect(await about(he ? 'על התוצאה' : 'About this result')).toMatch(he ? /אותה סריקה כמו ב־.*\(OpenCV SIFT\)\./ : /The same capture as at .* \(OpenCV SIFT\)\./)
    // Both methods are now marked for that capture, and verifying again scans.
    fireEvent.click(screen.getByRole('button', { name: he ? 'החלפת שיטה' : 'Change method' }))
    expect(await screen.findAllByText(he ? 'כבר הושוותה' : 'already compared')).toHaveLength(2)
  })

  it('offers a capture only until ten minutes after it was taken', async () => {
    server.fingers = [7]
    const taken = { attempt_id: '00000000-0000-4000-8000-000000000001', at: new Date(Date.now() - 11 * 60 * 1000).toISOString() }
    server.verification = [{ type: 'captured', image: 'cG5n', checks: [] }, { ...VERIFIED, capture: { ...taken, reused: false } }]
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Left hand' })).getByRole('button', { name: /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Verify (1:1)' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Start verification' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Change method' }))
    fireEvent.click(await screen.findByRole('radio', { name: 'Pore SIFT' }))
    expect(screen.queryByText(/^The capture from /)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Compare the same capture' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Start verification' })).toBeTruthy()
  })

  it('searches the capture of an identification again with another method', async () => {
    server.fingers = [7]
    const origin = { attempt_id: '00000000-0000-4000-8000-000000000041', at: new Date().toISOString() }
    const identified = IDENTIFIED as Extract<IdentificationEvent, { type: 'identified' }>
    server.identification = [{ type: 'captured', image: 'cG5n', checks: [] }, { ...identified, capture: { ...origin, reused: false } }]
    await openFingerprint()
    fireEvent.click(await screen.findByRole('button', { name: 'Identify (1:N)' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Start identification' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Change method' }))
    expect((await screen.findByText(/^The capture from /)).closest('figure')!.textContent).toContain('OpenCV SIFT: found, score 90')
    fireEvent.click(screen.getByRole('radio', { name: 'Pore CNN' }))
    server.identification = []
    fireEvent.click(screen.getByRole('button', { name: 'Compare the same capture' }))
    await waitFor(() => expect(server.identifications).toHaveLength(2))
    expect(server.identificationMethods[1]).toBe('learned-pore')
    expect(server.identificationCaptures).toEqual([undefined, origin.attempt_id])
    act(() => server.emitIdentification({ ...identified, algorithm: 'learned-pore', capture: { ...origin, reused: true } }))
    await screen.findByRole('button', { name: 'Identify again' })
    expect(await about('About this result')).toMatch(/The same capture as at .* \(OpenCV SIFT\)\./)
    // Identifying again scans anew.
    server.identification = [{ type: 'place', capture: 1, maximum: 12 }]
    fireEvent.click(screen.getByRole('button', { name: 'Identify again' }))
    await waitFor(() => expect(server.identifications).toHaveLength(3))
    expect(server.identificationCaptures[2]).toBeUndefined()
  })
})

describe('learned verification and generic enrolment clarity (H39)', () => {
  it.each(['en', 'he'] as const)('selects Pore CNN before capture and explains preparation and its result in %s', async (language) => {
    server.current = server.add('dana', 'user', { language })
    server.fingers = [7]
    server.verification = [{ type: 'preparing_templates', completed: 1, total: 3 }]
    open('/fingerprint')
    const he = language === 'he'
    const hands = await screen.findByRole('group', { name: he ? 'יד שמאל' : 'Left hand' })
    expect(screen.queryByRole('radio')).toBeNull()
    fireEvent.click(within(hands).getByRole('button', { name: he ? /מורה/ : /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: he ? 'אימות (1:1)' : 'Verify (1:1)' }))
    fireEvent.click(await screen.findByRole('radio', { name: 'Pore CNN' }))
    expect(server.verifications).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: he ? 'התחלת האימות' : 'Start verification' }))
    expect(await screen.findByText(he ? 'מכינים את Pore CNN' : 'Preparing Pore CNN')).toBeTruthy()
    expect(screen.getByText(he ? 'תבניות 1 מתוך 3' : 'Templates 1 of 3')).toBeTruthy()
    expect(server.verifications[0]?.algorithm).toBe('learned-pore')
    act(() => server.emitVerification({ ...VERIFIED, algorithm: 'learned-pore', score: 30, threshold: 21, threshold_provisional: true }))
    expect(await screen.findByRole('heading', { name: he ? 'נמצאה התאמה לטביעת האצבע' : 'Fingerprint matches' })).toBeTruthy()
    expect(screen.getByRole('meter', { name: he ? 'נקבוביות תואמות' : 'Matching pores' })).toHaveProperty('value', 30)
    expect(screen.getByText(he ? 'התאמה מעל 21' : 'Match above 21')).toBeTruthy()
    // H40: changing method keeps the finger and does not start or cancel a completed scan.
    const change = screen.getByRole('button', { name: he ? 'החלפת שיטה' : 'Change method' })
    expect([...change.closest('.flow__actions')!.querySelectorAll('button')].map((button) => button.textContent).filter(Boolean)).toEqual(
      he ? ['אימות נוסף', 'החלפת שיטה'] : ['Verify again', 'Change method'],
    )
    expect(screen.getByRole('button', { name: he ? 'חזרה לבחירת האצבע' : 'Back to the fingers' })).toBeTruthy()
    const previous = server.verifications[0]!.runId
    fireEvent.click(change)
    expect(await screen.findByRole('radio', { name: 'Pore CNN' })).toHaveProperty('checked', true)
    expect(screen.getByText(he ? 'מורה שמאל' : 'left index')).toBeTruthy()
    expect(server.verifications).toHaveLength(1)
    expect(server.verificationCancels).toEqual([])
    fireEvent.click(screen.getByRole('radio', { name: 'Pore SIFT' }))
    server.verification = [{ type: 'place', capture: 1, maximum: 12 }]
    fireEvent.click(screen.getByRole('button', { name: he ? 'התחלת האימות' : 'Start verification' }))
    await waitFor(() => expect(server.verifications).toHaveLength(2))
    expect(server.verifications[1]).toMatchObject({ finger: 7, algorithm: 'pore-sift' })
    expect(server.verifications[1]!.runId).not.toBe(previous)
    act(() => server.emitVerification(VERIFIED, previous))
    expect(screen.queryByRole('heading', { name: he ? 'נמצאה התאמה לטביעת האצבע' : 'Fingerprint matches' })).toBeNull()
  })

  it('returns from method selection without starting or cancelling a scan', async () => {
    server.fingers = [7]
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Left hand' })).getByRole('button', { name: /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Verify (1:1)' }))
    fireEvent.click(await screen.findByRole('radio', { name: 'Pore CNN' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back to the fingers' }))
    expect(await screen.findByRole('button', { name: 'Enrol again' })).toBeTruthy()
    expect(server.verifications).toEqual([])
    expect(server.verificationCancels).toEqual([])
  })

  it('names the stored templates, shows the pores, and separates approval from the other methods’ pair scores', async () => {
    const pores = b64(new Uint8Array(new Float32Array([120, 220, 520, 620]).buffer))
    server.enrolment = [STARTED, kept(1, []), kept(2, []), kept(3, []), { type: 'matched', placements: [1, 2, 3] },
      { type: 'templates', algorithm: 'pore-sift', completed: 3, total: 3 }, {
        ...SAVED,
        templates: [template(1), template(2), template(3)].map((each) => ({ ...each, pores })),
        pending_methods: [],
        prepared_methods: [{ algorithm: 'pore-sift', templates: 3 }, { algorithm: 'learned-pore', templates: 3 }],
        method_comparisons: [
          { algorithm: 'opencv-sift', threshold: 57, threshold_provisional: false, pairs: SAVED.pairs },
          { algorithm: 'pore-sift', threshold: 37, threshold_provisional: true,
            pairs: SAVED.pairs.map((p) => ({ ...p, score: 0, accepted: false })) },
          { algorithm: 'learned-pore', threshold: 21, threshold_provisional: true,
            pairs: SAVED.pairs.map((p) => ({ ...p, score: 30, accepted: true })) },
        ],
      }]
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Left hand' })).getByRole('button', { name: /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Enrol this finger' }))
    await screen.findByRole('heading', { name: 'How it is stored' }, { timeout: 4000 })
    fireEvent.click(screen.getByRole('button', { name: 'About this screen' }))
    expect(screen.getByText('Templates stored for: OpenCV SIFT, Pore SIFT, Pore CNN.')).toBeTruthy()
    // The pores Pore SIFT found are a layer of their own.
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Layers' })).getByRole('radio', { name: /^Pores/ }))
    await screen.findByRole('heading', { name: '2 pores' })
    fireEvent.click(screen.getByRole('button', { name: 'Why it was accepted' }))
    const why = await screen.findByRole('dialog', { name: 'Why it was accepted' })
    expect(within(why).getByText('OpenCV SIFT · above 57')).toBeTruthy()
    // Pore SIFT's and Pore CNN's own scores, under their own thresholds with their provisional tags.
    const pore = within(why).getByText(/^Pore SIFT · above 37/, { selector: '.template__method' }).closest('div')!
    expect(within(pore).getAllByText('no match')).toHaveLength(3)
    expect(within(pore).getByText('provisional')).toBeTruthy()
    const learned = within(why).getByText(/^Pore CNN · above 21/, { selector: '.template__method' }).closest('div')!
    expect(within(learned).getAllByText('match')).toHaveLength(3)
  })
})

const IDENTIFIED: IdentificationEvent = {
  type: 'identified', attempt_id: '00000000-0000-4000-8000-000000000041', at: '2026-11-07T16:00:00Z',
  algorithm: 'opencv-sift', score: 90, threshold: 57, threshold_origin: 'SD302 plain vs plain', threshold_provisional: false,
  accepted: true, duration_ms: 710, gallery_size: 6, enrolments: 2, tied_leaders: 1,
  capture: { attempt_id: '00000000-0000-4000-8000-000000000041', at: '2026-11-07T16:00:00Z', reused: false },
  candidates: [
    { rank: 1, own: false, finger: null, score: 90, accepted: true },
    { rank: 2, own: true, finger: 7, score: 5, accepted: false },
  ],
}

describe('fingerprint identification (H41)', () => {
  it.each(['en', 'he'] as const)('identifies without a chosen finger and shows anonymous ranks in %s', async (language) => {
    const he = language === 'he'
    server.current = server.add('dana', 'user', { language })
    server.fingers = [7]
    server.identification = [IDENTIFIED]
    open('/fingerprint', true)
    fireEvent.click(await screen.findByRole('button', { name: he ? 'זיהוי (1:N)' : 'Identify (1:N)' }))
    expect(server.identifications).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: he ? 'התחלת הזיהוי' : 'Start identification' }))
    expect(await screen.findByRole('heading', { name: he ? 'נמצאה התאמה' : 'Match found' })).toBeTruthy()
    expect(server.identifications).toHaveLength(1)
    expect(server.identificationCancels).toEqual([])
    expect(screen.getAllByText(he ? 'משתמש רשום אחר' : 'Another registered user')).toHaveLength(2)
    expect(screen.getByText(he ? 'האצבע שלך: מורה שמאל' : 'Your left index')).toBeTruthy()
    expect(screen.getByRole('meter')).toHaveProperty('value', 90)
    expect(appDirection()).toBe(he ? 'rtl' : 'ltr')
    const previous = server.identifications[0]!
    server.identification = [{ type: 'searching', completed: 4, total: 6 }]
    fireEvent.click(screen.getByRole('button', { name: he ? 'זיהוי נוסף' : 'Identify again' }))
    await waitFor(() => expect(server.identifications).toHaveLength(2))
    expect(server.identifications[1]).not.toBe(previous)
    act(() => server.emitIdentification(IDENTIFIED, previous))
    expect(screen.queryByRole('meter')).toBeNull()
  })

  it.each(['en', 'he'] as const)('draws only the caller’s own highest-ranked print (H45) in %s', async (language) => {
    const he = language === 'he'
    const data = new Uint8Array(16)
    ;[10, 20, 30, 40].forEach((value, index) => new DataView(data.buffer).setFloat32(index * 4, value, true))
    server.current = server.add('dana', 'user', { language })
    server.fingers = [7]
    server.identification = [{ type: 'captured', image: 'PROBE', checks: CHECKS }, {
      ...IDENTIFIED, match_view: { rank: 2, finger: 7, placement: 3, reference_image: 'OWN', count: 1, pairs: btoa(String.fromCharCode(...data)) },
    }]
    open('/fingerprint', true)
    fireEvent.click(await screen.findByRole('button', { name: he ? 'זיהוי (1:N)' : 'Identify (1:N)' }))
    fireEvent.click(screen.getByRole('button', { name: he ? 'התחלת הזיהוי' : 'Start identification' }))
    expect(await screen.findByText(he ? 'האצבע שלך: מורה שמאל, מקום 2' : 'Your left index, rank 2')).toBeTruthy()
    const drawing = screen.getByRole('img', { name: he ? 'טביעת האצבע החדשה והשמורה עם 1 זוגות נקודות תואמות' : 'New and stored fingerprints with 1 matched point pairs' })
    expect([...drawing.querySelectorAll('image')].map((image) => image.getAttribute('href'))).toEqual([
      'data:image/png;base64,PROBE', 'data:image/png;base64,OWN',
    ])
    expect(drawing.querySelector('.match-connections')?.getAttribute('d')).toBe('M10 20L1130 40')
    expect(screen.queryByText(he ? /אף אחת מהטביעות שלך/ : /None of your prints/)).toBeNull()
  })

  it('explains the missing drawing when none of the shown candidates is the caller’s', async () => {
    server.fingers = [7]
    server.identification = [{ type: 'captured', image: 'PROBE', checks: CHECKS }, {
      ...IDENTIFIED, candidates: [{ rank: 1, own: false, finger: null, score: 90, accepted: true }],
    }]
    await openFingerprint()
    fireEvent.click(screen.getByRole('button', { name: 'Identify (1:N)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start identification' }))
    expect(await screen.findByText('None of your prints is among them')).toBeTruthy()
    expect(await about('About this result')).toContain('Other users appear anonymously.')
    expect(screen.queryByRole('img', { name: /matched point pairs/ })).toBeNull()
  })

  it('requires enrolment before starting identification', async () => {
    await openFingerprint()
    fireEvent.click(screen.getByRole('button', { name: 'Identify (1:N)' }))
    expect(screen.getByText('Enrol at least one of your fingers before using fingerprint identification.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Choose a finger to enrol' }))
    expect(await screen.findByRole('group', { name: 'Left hand' })).toBeTruthy()
    expect(server.identifications).toEqual([])
  })

  it('reports real progress, cancels on navigation and ignores the old result', async () => {
    server.fingers = [7]
    server.identification = [
      { type: 'started', algorithm: 'opencv-sift', threshold: 57, quality_minimum: 35, gallery_size: 9, enrolments: 3 },
      { type: 'searching', completed: 4, total: 9 },
    ]
    await openFingerprint()
    fireEvent.click(screen.getByRole('button', { name: 'Identify (1:N)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start identification' }))
    await screen.findByText('Searching 4 of 9')
    expect(screen.getByRole('progressbar')).toHaveProperty('value', 4)
    expect(screen.getByRole('progressbar')).toHaveProperty('max', 9)
    const previous = server.identifications[0]!
    fireEvent.click(screen.getByRole('link', { name: 'Home' }))
    expect(server.identificationCancels).toEqual([previous])
    fireEvent.click(await cardLink('Fingerprint'))
    fireEvent.click(await screen.findByRole('button', { name: 'Identify (1:N)' }))
    act(() => server.emitIdentification(IDENTIFIED, previous))
    expect(screen.queryByText('Match found')).toBeNull()
    expect(screen.getByRole('button', { name: 'Start identification' })).toBeTruthy()
  })

  it('allows cancellation and a new run after a quality retry', async () => {
    server.fingers = [7]
    server.identification = [{ type: 'rejected', image: 'AAAA', checks: CHECKS, score: 20, minimum: 35 }, { type: 'lift' }]
    await openFingerprint()
    fireEvent.click(screen.getByRole('button', { name: 'Identify (1:N)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start identification' }))
    await screen.findByText(/The quality is 20, below the minimum of 35/)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Identification cancelled')).toBeTruthy()
    expect(screen.queryByRole('meter')).toBeNull()
    server.identification = [{ ...IDENTIFIED, accepted: false, score: 57,
      candidates: IDENTIFIED.candidates.map((c) => ({ ...c, score: 57, accepted: false })) }]
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'No match found' })).toBeTruthy()
    expect(await screen.findByText('The result and its encrypted capture were saved.', {}, { timeout: 3000 })).toBeTruthy()
  })

  it('explains tied leaders and gallery changes', async () => {
    server.fingers = [7]
    server.identification = [{ ...IDENTIFIED, tied_leaders: 2 }]
    await openFingerprint()
    fireEvent.click(screen.getByRole('button', { name: 'Identify (1:N)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start identification' }))
    expect(await screen.findByText('2 candidates share the lead')).toBeTruthy()
    expect(await about('About this result')).toContain('2 candidates share the highest score. The result does not select a unique candidate.')
    server.identification = [{ type: 'failed', error: 'gallery_changed' }]
    fireEvent.click(screen.getByRole('button', { name: 'Identify again' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'A searched enrolment or account changed. Start a new search to use the current registrations.')
    expect(screen.queryByRole('meter')).toBeNull()
  })
})

describe('pore-method identification (H42)', () => {
  it.each([
    ['pore-sift', 'en'], ['learned-pore', 'en'], ['pore-sift', 'he'], ['learned-pore', 'he'],
  ] as const)('chooses %s in %s, prepares templates and changes method before a fresh scan', async (algorithm, language) => {
    const he = language === 'he'
    const name = algorithm === 'pore-sift' ? 'Pore SIFT' : 'Pore CNN'
    const threshold = algorithm === 'pore-sift' ? 37 : 21
    const score = algorithm === 'pore-sift' ? 45 : 30
    server.current = server.add('dana', 'user', { language })
    server.fingers = [7]
    server.identification = [
      { type: 'started', algorithm, threshold, quality_minimum: 35, gallery_size: 6, enrolments: 2 },
      { type: 'preparing_templates', algorithm, completed: 1, total: 3 },
    ]
    open('/fingerprint', true)
    fireEvent.click(await screen.findByRole('button', { name: he ? 'זיהוי (1:N)' : 'Identify (1:N)' }))
    expect(screen.getByRole('radio', { name: 'OpenCV SIFT' })).toHaveProperty('checked', true)
    fireEvent.click(screen.getByRole('radio', { name }))
    expect(server.identifications).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: he ? 'התחלת הזיהוי' : 'Start identification' }))
    await waitFor(() => expect(server.identificationMethods).toEqual([algorithm]))
    expect(await screen.findByText(he ? `מכינים את ${name}` : `Preparing ${name}`)).toBeTruthy()
    expect(screen.getByText(he ? 'תבניות 1 מתוך 3' : 'Templates 1 of 3')).toBeTruthy()
    expect(screen.getByRole('progressbar')).toHaveProperty('value', 1)
    expect(screen.getByRole('progressbar')).toHaveProperty('max', 3)
    const previous = server.identifications[0]!
    act(() => server.emitIdentification({ ...IDENTIFIED, algorithm, threshold, score, threshold_provisional: true }))
    expect(await screen.findByRole('meter', { name: he ? 'נקבוביות תואמות' : 'Matching pores' })).toHaveProperty('value', score)
    expect(await about(he ? 'על התוצאה' : 'About this result')).toMatch(he ? /הסף הזה זמני בסורק HiScan PRO/ : /This threshold is provisional on the HiScan PRO/)
    fireEvent.click(screen.getByRole('button', { name: he ? 'החלפת שיטה' : 'Change method' }))
    expect(screen.getByRole('radio', { name })).toHaveProperty('checked', true)
    expect(server.identifications).toHaveLength(1)
    expect(server.identificationCancels).toEqual([])
    fireEvent.click(screen.getByRole('radio', { name: 'OpenCV SIFT' }))
    server.identification = [{ type: 'place', capture: 1, maximum: 12 }]
    fireEvent.click(screen.getByRole('button', { name: he ? 'התחלת הזיהוי' : 'Start identification' }))
    await waitFor(() => expect(server.identificationMethods).toEqual([algorithm, 'opencv-sift']))
    expect(server.identifications[1]).not.toBe(previous)
    act(() => server.emitIdentification(IDENTIFIED, previous))
    expect(screen.queryByRole('meter')).toBeNull()
  })

  it('shows unavailable pore runtimes disabled while OpenCV SIFT stays selectable', async () => {
    server.fingers = [7]
    server.poreAvailable = server.learnedAvailable = false
    await openFingerprint()
    fireEvent.click(screen.getByRole('button', { name: 'Identify (1:N)' }))
    expect(screen.getByRole('radio', { name: 'Pore SIFT' })).toHaveProperty('disabled', true)
    expect(screen.getByRole('radio', { name: 'Pore CNN' })).toHaveProperty('disabled', true)
    expect(screen.getByRole('radio', { name: 'OpenCV SIFT' })).toHaveProperty('checked', true)
    expect(screen.getByRole('button', { name: 'Start identification' })).toHaveProperty('disabled', false)
    expect(server.identifications).toEqual([])
  })

  it('cancels gallery preparation and retries with the same method', async () => {
    server.fingers = [7]
    server.identification = [{ type: 'preparing_templates', algorithm: 'learned-pore', completed: 2, total: 6 }]
    await openFingerprint()
    fireEvent.click(screen.getByRole('button', { name: 'Identify (1:N)' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Pore CNN' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start identification' }))
    await screen.findByText('Templates 2 of 6')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await screen.findByText('Identification cancelled')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(server.identificationMethods).toEqual(['learned-pore', 'learned-pore']))
    expect(screen.queryByRole('meter')).toBeNull()
  })
})

describe('OpenCV SIFT match illustration (H43)', () => {
  const coordinates = [10, 20, 30, 40, 800, 900, 700, 600]
  const data = new Uint8Array(coordinates.length * 4)
  coordinates.forEach((value, index) => new DataView(data.buffer).setFloat32(index * 4, value, true))
  const encoded = btoa(String.fromCharCode(...data))

  it.each(['en', 'he'] as const)('shows the winning image and counted pairs with keyboard controls in %s', async (language) => {
    const he = language === 'he'
    server.current = server.add('dana', 'user', { language })
    server.fingers = [7]
    server.verification = [{ type: 'captured', image: 'PROBE', checks: CHECKS }, {
      ...VERIFIED, score: 2, threshold: 1,
      match_view: { placement: 2, reference_image: 'REFERENCE', count: 2, pairs: encoded },
    }]
    open('/fingerprint')
    fireEvent.click(within(await screen.findByRole('group', { name: he ? 'יד שמאל' : 'Left hand' })).getByRole('button', { name: he ? /מורה/ : /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: he ? 'אימות (1:1)' : 'Verify (1:1)' }))
    fireEvent.click(screen.getByRole('button', { name: he ? 'התחלת האימות' : 'Start verification' }))
    const drawing = await screen.findByRole('img', { name: he ? 'טביעת האצבע החדשה והשמורה עם 2 זוגות נקודות תואמות' : 'New and stored fingerprints with 2 matched point pairs' })
    expect([...drawing.querySelectorAll('image')].map((image) => image.getAttribute('href'))).toEqual([
      'data:image/png;base64,PROBE', 'data:image/png;base64,REFERENCE',
    ])
    expect(drawing.querySelector('.match-connections')?.getAttribute('d')).toBe('M10 20L1130 40 M800 900L1800 600')
    const slider = screen.getByRole('slider', { name: he ? 'בחירת הזוג המודגש' : 'Choose the highlighted pair' })
    fireEvent.change(slider, { target: { value: '2' } })
    expect(drawing.querySelector('.match-selected path:not(.match-halo)')?.getAttribute('d')).toBe('M800 900L1800 600')
    fireEvent.click(screen.getByRole('checkbox', { name: he ? 'הצגת כל זוגות הנקודות התואמות' : 'Show all matching pairs' }))
    expect(drawing.querySelector('.match-connections')).toBeNull()
    expect(drawing.querySelectorAll('.match-selected circle')).toHaveLength(2)
    server.verification = [{ type: 'place', capture: 1, maximum: 12 }]
    fireEvent.click(screen.getByRole('button', { name: he ? 'אימות נוסף' : 'Verify again' }))
    await waitFor(() => expect(screen.queryByRole('slider')).toBeNull())
    expect(document.querySelector('image[href="data:image/png;base64,REFERENCE"]')).toBeNull()
  })

  it('shows a zero-score comparison without drawing any match', async () => {
    server.fingers = [7]
    server.verification = [{ type: 'captured', image: 'PROBE', checks: CHECKS }, {
      ...VERIFIED, score: 0, accepted: false, match_view: { placement: 1, reference_image: 'REFERENCE', count: 0, pairs: '' },
    }]
    await startVerification()
    expect(await screen.findByText('No point pairs contributed to this comparison’s score.')).toBeTruthy()
    expect(screen.getByText(/as RANSAC requires/)).toBeTruthy()
    expect(screen.queryByRole('slider')).toBeNull()
    expect(document.querySelectorAll('.match-selected circle')).toHaveLength(0)
  })
})

describe('pore match illustrations (H44)', () => {
  const coordinates = [120, 700, 130, 690, 400, 300, 410, 310]
  const data = new Uint8Array(coordinates.length * 4)
  coordinates.forEach((value, index) => new DataView(data.buffer).setFloat32(index * 4, value, true))
  const encoded = btoa(String.fromCharCode(...data))

  it.each([['pore-sift', 'Pore SIFT', 'en'], ['learned-pore', 'Pore CNN', 'he']] as const)(
    'names the pores of %s and how they are counted', async (algorithm, method, language) => {
      const he = language === 'he'
      server.current = server.add('dana', 'user', { language })
      server.fingers = [7]
      server.verification = [{ type: 'captured', image: 'PROBE', checks: CHECKS }, {
        ...VERIFIED, algorithm, score: 2, threshold: 1,
        match_view: { placement: 3, reference_image: 'REFERENCE', count: 2, pairs: encoded },
      }]
      open('/fingerprint')
      fireEvent.click(within(await screen.findByRole('group', { name: he ? 'יד שמאל' : 'Left hand' })).getByRole('button', { name: he ? /מורה/ : /Index/ }))
      fireEvent.click(screen.getByRole('button', { name: he ? 'אימות (1:1)' : 'Verify (1:1)' }))
      fireEvent.click(await screen.findByRole('radio', { name: method }))
      fireEvent.click(screen.getByRole('button', { name: he ? 'התחלת האימות' : 'Start verification' }))
      expect(await screen.findByRole('heading', { name: he ? 'התאמות הנקבוביות בהשוואה הזו' : 'Pore matches in this comparison' })).toBeTruthy()
      expect(server.verifications[0]?.algorithm).toBe(algorithm)
      const drawing = screen.getByRole('img', { name: he ? 'טביעת האצבע החדשה והשמורה עם 2 זוגות נקבוביות תואמות' : 'New and stored fingerprints with 2 matched pore pairs' })
      expect(drawing.querySelector('.match-connections')?.getAttribute('d')).toBe('M120 700L1230 690 M400 300L1510 310')
      expect(screen.getByText(he ? /חלק מהקווים עשויים להצטלב/ : /so some lines may cross/)).toBeTruthy()
      expect(screen.getByText(he ? 'הנחה שמורה 3' : 'Stored placement 3')).toBeTruthy()
      fireEvent.click(screen.getByRole('checkbox', { name: he ? 'הצגת כל זוגות הנקבוביות התואמות' : 'Show all matching pore pairs' }))
      expect(drawing.querySelector('.match-connections')).toBeNull()
      expect(drawing.querySelectorAll('.match-selected circle')).toHaveLength(2)
    })
})

describe('deleting a finger’s enrolment (H34)', () => {
  it('asks first, then deletes it without a new enrolment', async () => {
    server.fingers = [2, 7]
    await openFingerprint()
    const left = screen.getByRole('group', { name: 'Left hand' })
    expect(within(left).getByRole('button', { name: 'Index, enrolled' })).toBeTruthy()
    fireEvent.click(within(left).getByRole('button', { name: /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete this finger’s enrolment' }))
    expect(screen.getByRole('alertdialog').textContent).toContain('Delete the enrolment of the left index?')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(server.fingers).toEqual([2, 7])
    fireEvent.click(screen.getByRole('button', { name: 'Delete this finger’s enrolment' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText(/The enrolment of the left index was deleted/)).toBeTruthy()
    expect(server.fingers).toEqual([2])
    await waitFor(() => expect(within(left).getByRole('button', { name: 'Index' }).textContent).toBe('Index'))
    expect(screen.getByRole('button', { name: 'Enrol this finger' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Delete this finger’s enrolment' })).toBeNull()
    expect(server.enrolments).toEqual([])
  })

  it('offers no deletion for a finger that is not enrolled', async () => {
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Right hand' })).getByRole('button', { name: 'Thumb' }))
    expect(screen.getByRole('button', { name: 'Enrol this finger' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Delete this finger’s enrolment' })).toBeNull()
  })
})

// Light Table 3, flow 1 (2026-11-30): the home's tiles, and the fingers' screen with the hands.
describe('the home and the fingers’ screen (Light Table 3)', () => {
  it('shows each modality as one tile with its state', async () => {
    server.fingers = [2, 7]
    server.face = { enrolled: true }
    server.add('dana', 'user')
    open('/sign-in')
    await signIn('dana', 'dana password 1')
    const tile = async (name: RegExp) => (await screen.findByRole('link', { name })).textContent
    expect(await tile(/^Fingerprint/)).toBe('Fingerprint2 of 10 fingers')
    expect(await tile(/^Face/)).toBe('FaceEnrolled')
    expect(await tile(/^Voice/)).toBe('VoiceNot enrolled yet')
    expect(await tile(/^Combined test/)).toBe('Combined testReady')
    // The fingerprint's tile shows the enrolled fingers on its small hands.
    const fingerprint = await screen.findByRole('link', { name: /^Fingerprint/ })
    expect(fingerprint.querySelectorAll('.hand__dot.is-on')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'About the modalities' }))
    expect(screen.getByRole('dialog', { name: 'About the modalities' }).textContent).toContain('In each modality you enrol once')
  })

  it('names the chosen finger, and moves the choice from the keyboard in the order the fingers lie', async () => {
    server.fingers = [7]
    await openFingerprint()
    expect(screen.getByText('1 of 10 fingers enrolled')).toBeTruthy()
    const index = within(screen.getByRole('group', { name: 'Left hand' })).getByRole('button', { name: 'Index, enrolled' })
    // The headline's words change in place: the old ones leave as the new arrive.
    const headline = async (text: string) => waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(text))
    fireEvent.click(index)
    await headline('left index')
    expect(screen.getByText('Enrolled')).toBeTruthy()
    expect(index.getAttribute('aria-pressed')).toBe('true')
    // One tab stop for the hands: the chosen finger's. The arrows go on to the left thumb, then the right thumb.
    expect([...document.querySelectorAll<HTMLButtonElement>('.fingertip')].filter((button) => button.tabIndex === 0)).toEqual([index])
    fireEvent.keyDown(index, { key: 'ArrowRight' })
    await headline('left thumb')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Thumb', pressed: true }))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    await headline('right thumb')
    expect(screen.getByText('Not enrolled yet')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Verify (1:1)' })).toBeNull()
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    await headline('left little')
  })

  it('moves forward into a view of the screen and back out of it', async () => {
    server.fingers = [7]
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Left hand' })).getByRole('button', { name: /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Verify (1:1)' }))
    expect(await screen.findByText('Which method should compare?')).toBeTruthy()
    expect(document.documentElement.dataset.route).toBe('forward')
    fireEvent.click(screen.getByRole('button', { name: 'Back to the fingers' }))
    expect(await screen.findByRole('heading', { name: 'left index' })).toBeTruthy()
    expect(document.documentElement.dataset.route).toBe('back')
  })
})

// Flow 2 (Light Table 3, 2026-11-30): the methods are cards on the stage, the scan is the scanner's glass, and what only
// explains is behind info controls.
describe('the fingerprint’s verification and identification (Light Table 3)', () => {
  it('chooses a method on its card, explains it behind its info control, and shows the glass waiting and a refused capture', async () => {
    server.fingers = [7]
    server.verification = [VERIFY_STARTED, { type: 'place', capture: 1, maximum: 12 }]
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Left hand' })).getByRole('button', { name: /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Verify (1:1)' }))
    expect(await screen.findByText('Which method should compare?')).toBeTruthy()
    expect(await about('How Pore CNN works')).toContain('convolutional neural network')
    expect(document.querySelectorAll('.method-frame')).toHaveLength(1)
    fireEvent.click(screen.getByRole('radio', { name: 'Pore SIFT' }))
    expect(screen.getByRole('radio', { name: 'Pore SIFT' }).closest('.method-option')!.querySelector('.method-frame')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Start verification' }))
    expect(await screen.findByText('Place your left index')).toBeTruthy()
    expect(document.querySelector('.scan-plate')!.getAttribute('data-sensing')).toBe('yes')
    expect(document.querySelector('.scan__quality')!.getAttribute('data-shown')).toBeNull()
    act(() => server.emitVerification({ type: 'rejected', image: 'AAAA', checks: CHECKS, score: 20, minimum: 35 }))
    expect(document.querySelector('.scan-plate')!.getAttribute('data-state')).toBe('rejected')
    expect(document.querySelector('.scan__quality')!.getAttribute('data-shown')).toBe('yes')
    expect(await about('Checks of this capture')).toContain('Quality (NFIQ 2)')
  })

  it('lights the gallery as the search reaches it, and reads its progress out', async () => {
    server.fingers = [7]
    server.identification = [
      { type: 'started', algorithm: 'opencv-sift', threshold: 57, quality_minimum: 35, gallery_size: 9, enrolments: 3 },
      { type: 'searching', completed: 6, total: 9 },
    ]
    await openFingerprint()
    fireEvent.click(screen.getByRole('button', { name: 'Identify (1:N)' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Start identification' }))
    await screen.findByText('Searching 6 of 9')
    expect(document.querySelectorAll('.gallery__plate')).toHaveLength(3)
    expect(document.querySelectorAll('.gallery__plate.is-done')).toHaveLength(2)
    expect(screen.getByRole('progressbar', { name: 'Gallery search progress' })).toHaveProperty('value', 6)
  })
})

describe('the face (H48)', () => {
  async function openFace(language: Language = 'en') {
    server.add('dana', 'user', { language })
    open('/sign-in')
    await signIn('dana', 'dana password 1')
    fireEvent.click(await cardLink(language === 'he' ? 'פנים' : 'Face'))
  }

  it('opens from its home card; a user who is not enrolled can enrol, and sees SFace and its threshold', async () => {
    await openFace()
    expect(await screen.findByText('Not enrolled yet.')).toBeTruthy()
    const enrol = screen.getByRole('button', { name: 'Enrol my face' }) as HTMLButtonElement
    expect(enrol.disabled).toBe(false)
    expect(screen.getByRole('heading', { name: 'SFace' })).toBeTruthy()
    expect(screen.getByText(/Accepts above 0.363/)).toBeTruthy()
    expect(screen.getByText(/The voice has its own page, from the home screen/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Delete the face enrolment' })).toBeNull()
  })

  it('shows when the face was enrolled, and deletes the enrolment only after a confirmation', async () => {
    server.face = { enrolled: true, enrolled_at: '2026-11-09T13:00:00+00:00' }
    await openFace()
    expect(await screen.findByText(/^Enrolled on .*2026/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Enrol my face again' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Delete the face enrolment' }))
    expect(screen.getByRole('alertdialog').textContent).toContain('Delete your face enrolment?')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(server.faceDeletes).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Delete the face enrolment' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText(/The face enrolment was deleted/)).toBeTruthy()
    expect(server.faceDeletes).toBe(1)
    expect(await screen.findByText('Not enrolled yet.')).toBeTruthy()
  })

  it('cannot start an enrolment when the face engine is not set up', async () => {
    server.faceAvailable = false
    await openFace()
    expect(await screen.findByText(/The face engine is not set up on this computer/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Enrol my face' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('speaks Hebrew, right to left', async () => {
    await openFace('he')
    expect(await screen.findByText('עוד לא נרשמו.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'רישום הפנים שלי' })).toBeTruthy()
    expect(appDirection()).toBe('rtl')
  })
})

describe('face verification (H49)', () => {
  async function openFaceAs(enrolled: boolean) {
    if (enrolled) server.face = { enrolled: true, enrolled_at: '2026-11-09T13:00:00+00:00' }
    server.add('dana', 'user')
    open('/sign-in')
    await signIn('dana', 'dana password 1')
    fireEvent.click(await cardLink('Face'))
    await screen.findByText(/Accepts above 0.363/)
  }

  it('offers the enrolment first when the face is not enrolled (H15)', async () => {
    await openFaceAs(false)
    fireEvent.click(screen.getByRole('button', { name: 'Verify my face (1:1)' }))
    expect(screen.getByText(/Face verification is not available yet/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Enrol my face' }))
    expect(await screen.findByRole('heading', { name: 'Enrolling your face' })).toBeTruthy()
    // jsdom has no camera interface: the panel says so instead of failing.
    expect(await screen.findByText('No camera is connected. Connect a USB camera.')).toBeTruthy()
    expect(server.faceVerifications).toBe(0)
  })

  it('shows SFace without a choice and starts the camera only on an explicit start (H40)', async () => {
    await openFaceAs(true)
    fireEvent.click(screen.getByRole('button', { name: 'Verify my face (1:1)' }))
    expect(screen.getByRole('heading', { name: 'Verify your face' })).toBeTruthy()
    expect(screen.getByText(/About a tenth of a second/)).toBeTruthy()
    expect(screen.queryByText('No camera is connected. Connect a USB camera.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Live verification' }))
    expect(await screen.findByText('No camera is connected. Connect a USB camera.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('button', { name: 'Live verification' })).toBeTruthy() // back to the choice (H53)
  })

  it('shows the new face beside the closest enrolled one, the similarity against the threshold and every comparison', async () => {
    let again = 0
    render(<MemoryRouter><SessionProvider><FaceVerificationView result={FACE_VERIFIED} onAgain={() => again++} onLeave={() => undefined} /></SessionProvider></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Your face matches' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'New image' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Enrolled image 2' })).toBeTruthy()
    expect(screen.getByText('Similarity 0.712; a match needs more than 0.363.')).toBeTruthy()
    expect(screen.getByText(/Processing took 0.12 s. The result and its encrypted image were saved./)).toBeTruthy()
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Enrolled image 1 0.655 above the threshold', 'Enrolled image 2 0.712 above the threshold',
      'Enrolled image 3 0.301 not above the threshold'])
    fireEvent.click(screen.getByRole('button', { name: 'Verify again' }))
    expect(again).toBe(1)
  })

  it('words a non-match, and the deletion says that verification attempts go with the enrolment', async () => {
    render(<MemoryRouter><SessionProvider><FaceVerificationView result={{ ...FACE_VERIFIED, score: 0.12, accepted: false }} onAgain={() => undefined} onLeave={() => undefined} /></SessionProvider></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Your face does not match' })).toBeTruthy()
    cleanup()
    await openFaceAs(true)
    fireEvent.click(screen.getByRole('button', { name: 'Delete the face enrolment' }))
    expect(screen.getByRole('alertdialog').textContent).toContain('their verification attempts with their images')
    expect(screen.getByRole('alertdialog').textContent).toContain('Identification (1:N) attempts and their images stay stored')
  })
})

describe('face identification (H50)', () => {
  const original = window.matchMedia
  afterEach(() => {
    window.matchMedia = original
  })

  function reducedMotion() {
    window.matchMedia = ((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)', media: query, onchange: null, addListener: () => undefined,
      removeListener: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined,
      dispatchEvent: () => false,
    })) as typeof window.matchMedia
  }

  function view(result: FaceIdentificationResult, onAgain: () => void = () => undefined) {
    render(<MemoryRouter><SessionProvider><FaceIdentificationView result={result} onAgain={onAgain} onLeave={() => undefined} /></SessionProvider></MemoryRouter>)
  }

  async function openFaceAs(enrolled: boolean, language: Language = 'en') {
    if (enrolled) server.face = { enrolled: true, enrolled_at: '2026-11-09T13:00:00+00:00' }
    server.add('dana', 'user', { language })
    open('/sign-in')
    await signIn('dana', 'dana password 1')
    fireEvent.click(await cardLink(language === 'he' ? 'פנים' : 'Face'))
    await screen.findByText(language === 'he' ? /מקבל מעל 0.363/ : /Accepts above 0.363/)
  }

  it('offers the enrolment first when the face is not enrolled (H15)', async () => {
    await openFaceAs(false)
    fireEvent.click(screen.getByRole('button', { name: 'Identify (1:N)' }))
    expect(screen.getByRole('heading', { name: 'Face identification (1:N)' })).toBeTruthy()
    expect(screen.getByText(/Face identification is not available yet/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Enrol my face' }))
    expect(await screen.findByRole('heading', { name: 'Enrolling your face' })).toBeTruthy()
    expect(server.faceIdentifications).toBe(0)
  })

  it('shows SFace without a choice and starts the camera only on an explicit start (H40)', async () => {
    await openFaceAs(true)
    fireEvent.click(screen.getByRole('button', { name: 'Identify (1:N)' }))
    expect(screen.getByRole('heading', { name: 'Face identification (1:N)' })).toBeTruthy()
    expect(screen.getByText(/Other users appear anonymously, without a picture or a name/)).toBeTruthy()
    expect(screen.getByText(/the search itself is one database query/)).toBeTruthy()
    expect(screen.queryByText('No camera is connected. Connect a USB camera.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Live identification' }))
    expect(await screen.findByText('No camera is connected. Connect a USB camera.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('button', { name: 'Live identification' })).toBeTruthy() // back to the choice (H53)
    expect(server.faceIdentifications).toBe(0)
  })

  it('plays the pass over the gallery once, then shows the result', async () => {
    view(FACE_IDENTIFIED)
    expect(screen.getByRole('heading', { name: 'Face identification (1:N)' })).toBeTruthy()
    expect(screen.getByText('Searching the enrolled faces…')).toBeTruthy()
    expect(document.querySelectorAll('.gallery-sweep.passing span')).toHaveLength(12)
    expect(screen.queryByRole('table')).toBeNull()
    expect(await screen.findByRole('heading', { name: 'A matching face was found' })).toBeTruthy()
    expect(document.querySelector('.gallery-sweep')).toBeNull()
  })

  it('ranks the candidates, shows the caller’s own face beside the new one and keeps other users anonymous', async () => {
    reducedMotion()
    let again = 0
    view(FACE_IDENTIFIED, () => again++)
    expect(screen.getByRole('heading', { name: 'A matching face was found' })).toBeTruthy()
    expect(document.querySelector('.gallery-sweep')).toBeNull()
    expect(screen.getByText('Highest similarity 0.712; a match needs more than 0.363.')).toBeTruthy()
    expect(screen.getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual([
      '1Your face0.712above the threshold', '2Another registered user0.201not above the threshold',
      '3Another registered user0.034not above the threshold'])
    expect(screen.getByRole('table', { name: 'Leading candidates, 3 of 3' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'New image' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Your enrolled image 2' })).toBeTruthy()
    expect(screen.getByText(/^Your enrolled face, rank 1 in the list, beside the new image/)).toBeTruthy()
    expect(screen.getByText('3 face enrolments, 9 images, in this search.')).toBeTruthy()
    expect(screen.getByText('Processing took 0.08 s. The result and its encrypted image were saved.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Identify again' }))
    expect(again).toBe(1)
  })

  it('names another user’s leading face only anonymously, and says why no face is shown', () => {
    reducedMotion()
    const { view: _shown, ...unseen } = FACE_IDENTIFIED
    view({ ...unseen, score: 0.81, enrolments: 2, gallery_size: 6,
      candidates: [{ rank: 1, own: false, score: 0.81, accepted: true }, { rank: 2, own: false, score: 0.2, accepted: false }] })
    expect(screen.getByRole('heading', { name: 'A matching face was found' })).toBeTruthy()
    expect(screen.getAllByText('Another registered user')).toHaveLength(3)
    expect(screen.queryAllByRole('img')).toHaveLength(0)
    expect(screen.getByText(/^Your own face is not among the candidates shown/)).toBeTruthy()
    expect(screen.getByText('2 face enrolments, 6 images, in this search.')).toBeTruthy()
  })

  it('reports a tie without choosing a candidate, and a leader below the threshold as not found', () => {
    reducedMotion()
    view({ ...FACE_IDENTIFIED, tied_leaders: 2 })
    expect(screen.getByText('2 candidates share the highest similarity. The result does not select a unique candidate.')).toBeTruthy()
    cleanup()
    view({ ...FACE_IDENTIFIED, score: 0.2, accepted: false, enrolments: 1, gallery_size: 3,
      candidates: [{ rank: 1, own: true, score: 0.2, accepted: false }] })
    expect(screen.getByRole('heading', { name: 'No matching face was found' })).toBeTruthy()
    expect(screen.getByText('One face enrolment, 3 images, in this search.')).toBeTruthy()
    expect(screen.getAllByText('Your face')).toHaveLength(1)
  })

  it('speaks Hebrew, right to left', async () => {
    await openFaceAs(true, 'he')
    fireEvent.click(screen.getByRole('button', { name: 'זיהוי (1:N)' }))
    expect(screen.getByRole('heading', { name: 'זיהוי פנים (1:N)' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'זיהוי חי' })).toBeTruthy()
    expect(appDirection()).toBe('rtl')
  })
})

describe('the choice of the camera or an existing image, and the outcome screens (H51, H53)', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
  const original = window.matchMedia
  afterEach(() => {
    window.matchMedia = original
  })

  async function choice(open: 'Verify my face (1:1)' | 'Identify (1:N)' | 'זיהוי (1:N)', language: Language = 'en') {
    server.face = { enrolled: true, enrolled_at: '2026-11-09T13:00:00+00:00' }
    server.add('dana', 'user', { language })
    window.matchMedia = ((query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => undefined,
      removeEventListener: () => undefined })) as unknown as typeof window.matchMedia
    goTo('/sign-in')
    await signIn('dana', 'dana password 1')
    fireEvent.click(await cardLink(language === 'he' ? 'פנים' : 'Face'))
    await screen.findByText(language === 'he' ? /מקבל מעל 0.363/ : /Accepts above 0.363/)
    fireEvent.click(screen.getByRole('button', { name: open }))
  }
  const goTo = open
  const choose = (files: File[]) => fireEvent.change(screen.getByTestId('face-file'), { target: { files } })
  const drag = (type: 'dragEnter' | 'dragLeave' | 'drop', files: File[] = []) =>
    fireEvent[type](window, { dataTransfer: { types: ['Files'], files } })

  it('asks for the camera or an existing image first; the camera screen takes no file, and enrolment offers none', async () => {
    await choice('Verify my face (1:1)')
    expect(screen.getByRole('button', { name: 'Live verification' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Upload an existing image' })).toBeTruthy()
    expect(screen.queryByText('No camera is connected. Connect a USB camera.')).toBeNull() // no camera before the choice (H40)
    fireEvent.click(screen.getByRole('button', { name: 'Live verification' }))
    expect(await screen.findByText('No camera is connected. Connect a USB camera.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Choose an image file' })).toBeNull()
    drag('dragEnter')
    expect(screen.queryByText('Drop the image to use it')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Enrol my face again' }))
    await screen.findByText('No camera is connected. Connect a USB camera.')
    expect(screen.queryByRole('button', { name: 'Upload an existing image' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Choose an image file' })).toBeNull()
  })

  it('sends a chosen file’s content alone, with its source; the result names it, and “Verify again” returns to the choice', async () => {
    await choice('Verify my face (1:1)')
    fireEvent.click(screen.getByRole('button', { name: 'Upload an existing image' }))
    expect(screen.getByText('Drag an image here, or choose a file.')).toBeTruthy()
    choose([new File([PNG], 'holiday photo.png', { type: 'image/png' })])
    expect(await screen.findByRole('heading', { name: 'Your face matches' })).toBeTruthy()
    expect(server.faceSent).toEqual([{ image: btoa(String.fromCharCode(...PNG)), source: 'file' }])
    expect(JSON.stringify(server.faceSent)).not.toContain('holiday')
    expect(screen.getByText('Source: an image file, 4000 × 3000 pixels, kept as a 1920 × 1440 copy.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Verify again' }))
    expect(await screen.findByRole('button', { name: 'Live verification' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Upload an existing image' })).toBeTruthy()
  })

  it('takes one dropped file of up to 10 MB on the file screen, and “Identify again” returns to the choice', async () => {
    await choice('Identify (1:N)')
    fireEvent.click(screen.getByRole('button', { name: 'Upload an existing image' }))
    drag('dragEnter')
    expect(screen.getByText('Drop the image to use it')).toBeTruthy()
    drag('dragLeave')
    expect(screen.queryByText('Drop the image to use it')).toBeNull()
    drag('drop', [new File([PNG], 'a.png'), new File([PNG], 'b.png')])
    expect(await screen.findByText('Use one image at a time.')).toBeTruthy()
    choose([new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.jpg')])
    expect(await screen.findByText('The file is larger than 10 MB.')).toBeTruthy()
    expect(server.faceIdentifications).toBe(0)
    drag('dragEnter')
    drag('drop', [new File([PNG], 'me.png')])
    expect(await screen.findByRole('heading', { name: 'A matching face was found' })).toBeTruthy()
    expect(server.faceSent.map((sent) => sent.source)).toEqual(['file'])
    fireEvent.click(screen.getByRole('button', { name: 'Identify again' }))
    expect(await screen.findByRole('button', { name: 'Live identification' })).toBeTruthy()
  })

  it('ends a refused image on an outcome screen with its checks, whose “Verify again” returns to the choice', async () => {
    await choice('Verify my face (1:1)')
    fireEvent.click(screen.getByRole('button', { name: 'Upload an existing image' }))
    choose([new File([new TextEncoder().encode('GIF89a')], 'animation.gif')])
    expect(await screen.findByRole('heading', { name: 'The image did not pass its checks' })).toBeTruthy()
    expect(screen.getByText('A JPEG or PNG image: only JPEG and PNG images can be used')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Choose an image file' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Verify again' }))
    expect(await screen.findByRole('button', { name: 'Upload an existing image' })).toBeTruthy()
  })

  it('names the camera as the source of a camera image, and speaks Hebrew', async () => {
    render(<MemoryRouter><SessionProvider><FaceVerificationView result={FACE_VERIFIED} onAgain={() => undefined} onLeave={() => undefined} /></SessionProvider></MemoryRouter>)
    expect(await screen.findByText('Source: the camera.')).toBeTruthy()
    cleanup()
    await choice('זיהוי (1:N)', 'he')
    expect(screen.getByRole('button', { name: 'זיהוי חי' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'העלאת תמונה קיימת' })).toBeTruthy()
  })
})

describe('the voice (H54)', () => {
  async function openVoice(language: Language = 'en') {
    server.add('dana', 'user', { language })
    open('/sign-in')
    await signIn('dana', 'dana password 1')
    fireEvent.click(await cardLink(language === 'he' ? 'קול' : 'Voice'))
  }

  it('opens from its home card; a user who is not enrolled can enrol, and sees ECAPA-TDNN and its threshold', async () => {
    await openVoice()
    expect(await screen.findByText('Not enrolled yet.')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Enrol my voice' }) as HTMLButtonElement).disabled).toBe(false)
    expect(screen.getByRole('heading', { name: 'ECAPA-TDNN' })).toBeTruthy()
    expect(screen.getByText(/Accepts above 0.25, SpeechBrain’s own verification threshold/)).toBeTruthy()
    expect(screen.getByText(/equal error rate of 0.80%/)).toBeTruthy()
    expect(screen.getByText('The face has its own page, from the home screen.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Delete the voice enrolment' })).toBeNull()
  })

  it('shows when the voice was enrolled, and deletes the enrolment only after a confirmation', async () => {
    server.voice = { enrolled: true, enrolled_at: '2026-11-11T12:00:00+00:00' }
    await openVoice()
    expect(await screen.findByText(/^Enrolled on .*2026/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Enrol my voice again' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Delete the voice enrolment' }))
    expect(screen.getByRole('alertdialog').textContent).toContain('Delete your voice enrolment?')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(server.voiceDeletes).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Delete the voice enrolment' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText(/The voice enrolment was deleted/)).toBeTruthy()
    expect(server.voiceDeletes).toBe(1)
    expect(await screen.findByText('Not enrolled yet.')).toBeTruthy()
  })

  it('cannot start an enrolment when the voice engine is not set up', async () => {
    server.voiceAvailable = false
    await openVoice()
    expect(await screen.findByText(/The voice engine is not set up on this computer/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Enrol my voice' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('opens the enrolment with its first sentence; without a microphone interface it says so', async () => {
    await openVoice()
    fireEvent.click(await screen.findByRole('button', { name: 'Enrol my voice' }))
    expect(await screen.findByRole('heading', { name: 'Enrolling your voice' })).toBeTruthy()
    expect(screen.getByText('Recording 1 of 3')).toBeTruthy()
    expect(await screen.findByText('No microphone is connected.')).toBeTruthy() // jsdom has no media interface
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Not enrolled yet.')).toBeTruthy()
  })

  it('speaks Hebrew, right to left', async () => {
    await openVoice('he')
    expect(await screen.findByText('עוד לא נרשם.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'רישום הקול שלי' })).toBeTruthy()
    expect(appDirection()).toBe('rtl')
  })
})

describe('voice enrolment (H54)', () => {
  // A stand-in for the microphone: it shows the sentence it was given, and its button hands over the next
  // recording of the queue, as the panel does after five seconds of recording.
  let queue: string[] = []
  function FakePanel({ busy, sentence, onRecorded }: PanelProps) {
    return (
      <div>
        <p data-testid="sentence">{sentence}</p>
        <button type="button" disabled={busy} onClick={() => onRecorded({ recording: queue.shift() ?? 'voice', capturedAt: new Date().toISOString(), pcm: new Int16Array(800) })}>
          Fake recording
        </button>
      </div>
    )
  }

  function enrol(language: Language = 'en') {
    server.current = server.add('dana', 'user', { language })
    const saved: Array<{ saved: VoiceSaved; kept: KeptRecording[] }> = []
    render(<MemoryRouter><SessionProvider>
      <VoiceEnrolment method={VOICE_METHOD} Panel={FakePanel} onSaved={(result, kept) => saved.push({ saved: result, kept })} onLeave={() => undefined} />
    </SessionProvider></MemoryRouter>)
    return saved
  }

  async function recordOnce() {
    const button = await screen.findByRole('button', { name: 'Fake recording' }) as HTMLButtonElement
    await waitFor(() => expect(button.disabled).toBe(false))
    fireEvent.click(button)
  }

  it('checks every recording at once, shows another sentence each time and enrols three that pass', async () => {
    queue = ['one', 'two', 'three']
    const saved = enrol()
    expect(screen.getByTestId('sentence').textContent).toBe('The sun rises over the hills, and the wind blows in from the sea.')
    await recordOnce()
    expect(await screen.findByText('Recording 1 was kept.')).toBeTruthy()
    expect(screen.getByTestId('sentence').textContent).toBe('In the morning we drink hot coffee, and then we set out on our way.')
    await recordOnce()
    await recordOnce()
    await waitFor(() => expect(saved.length).toBe(1))
    expect(server.voiceChecked).toEqual(['one', 'two', 'three'])
    expect(server.voiceEnrolments).toEqual([3])
    expect(saved[0]!.kept.map((item) => [item.number, item.recording])).toEqual([[1, 'one'], [2, 'two'], [3, 'three']])
  })

  it('shows why a recording was not kept, and counts it among the recordings made', async () => {
    queue = ['quiet']
    enrol()
    await recordOnce()
    expect(await screen.findByText('The recording was not kept:')).toBeTruthy()
    expect(screen.getByText(/Speech heard: 0.8 seconds of speech, 31 dB above the room’s noise; at least 2 needed/)).toBeTruthy()
    expect(screen.getByText(/Length: 5.0 seconds, 3 to 30 needed/)).toBeTruthy()
    expect(screen.getByText('Recording 1 of 3')).toBeTruthy() // nothing was kept
    expect(screen.getByTestId('sentence').textContent).toBe('In the morning we drink hot coffee, and then we set out on our way.')
  })

  it('records another when three do not match each other, and shows how alike they are', async () => {
    queue = ['one', 'two', 'other', 'four']
    server.voiceAnswers = [{ status: 'another', threshold: 0.25, kept: 3, pairs: [
      { probe: 2, reference: 1, score: 0.7, accepted: true }, { probe: 3, reference: 1, score: 0.08, accepted: false },
      { probe: 3, reference: 2, score: 0.11, accepted: false }] }]
    const saved = enrol()
    await recordOnce()
    await recordOnce()
    await recordOnce()
    expect(await screen.findByText(/do not all match each other well enough. Record another/)).toBeTruthy()
    expect(screen.getByText('Recordings 1 and 3')).toBeTruthy()
    expect(screen.getByText('Recording 4 of 4')).toBeTruthy()
    await recordOnce()
    await waitFor(() => expect(saved.length).toBe(1))
    expect(server.voiceEnrolments).toEqual([3, 4])
  })

  it('speaks Hebrew, with the Hebrew sentences', async () => {
    queue = ['one']
    enrol('he')
    expect(await screen.findByRole('heading', { name: 'רישום הקול' })).toBeTruthy()
    expect(screen.getByTestId('sentence').textContent).toBe('השמש זורחת מעל הגבעות, והרוח נושבת מן הים.')
  })

  it('shows the enrolled voice: each recording’s waveform and checks, the pairs against the threshold, and what was stored', () => {
    const kept: KeptRecording[] = [1, 2, 3].map((number) => ({ number, recording: '', capturedAt: '', pcm: new Int16Array(1600).fill(1000 * number) }))
    render(<MemoryRouter><SessionProvider><VoiceResult saved={VOICE_SAVED} kept={kept} rate={16000} onDone={() => undefined} /></SessionProvider></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Your voice is enrolled' })).toBeTruthy()
    expect(screen.getAllByRole('img').map((item) => item.getAttribute('aria-label'))).toEqual(
      ['The waveform of recording 1', 'The waveform of recording 2', 'The waveform of recording 3'])
    expect(screen.getAllByRole('button', { name: 'Play' }).every((button) => (button as HTMLButtonElement).disabled)).toBe(true) // no audio in jsdom
    expect(screen.getAllByText(/Speech heard: 3.4 seconds of speech/).length).toBe(3)
    expect(screen.getByText('Recordings 1 and 2')).toBeTruthy()
    expect(screen.getByText(/Stored: 3 recordings, each sealed with AES-256-GCM, and 3 embeddings of 192 numbers each/)).toBeTruthy()
  })
})

describe('voice verification (H55)', () => {
  async function openVoiceAs(enrolled: boolean, language: Language = 'en') {
    if (enrolled) server.voice = { enrolled: true, enrolled_at: '2026-11-11T12:00:00+00:00' }
    server.add('dana', 'user', { language })
    open('/sign-in')
    await signIn('dana', 'dana password 1')
    fireEvent.click(await cardLink(language === 'he' ? 'קול' : 'Voice'))
  }

  // A stand-in for the microphone, as in the enrolment's tests.
  let queue: string[] = []
  function FakePanel({ busy, sentence, onRecorded }: PanelProps) {
    return (
      <div>
        <p data-testid="sentence">{sentence}</p>
        <button type="button" disabled={busy} onClick={() => onRecorded({ recording: queue.shift() ?? 'voice', capturedAt: new Date().toISOString(), pcm: new Int16Array(800) })}>
          Fake recording
        </button>
      </div>
    )
  }

  function verifyHere() {
    server.current = server.add('dana', 'user')
    render(<MemoryRouter><SessionProvider>
      <VoiceVerification method={VOICE_METHOD} enrolled Panel={FakePanel} onEnrol={() => undefined} onLeave={() => undefined} />
    </SessionProvider></MemoryRouter>)
  }

  it('offers the enrolment first when the voice is not enrolled, or a way home (H15)', async () => {
    await openVoiceAs(false)
    fireEvent.click(await screen.findByRole('button', { name: 'Verify my voice (1:1)' }))
    expect(await screen.findByText(/Voice verification is not available yet: your voice is not enrolled/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Home' }))
    fireEvent.click(await cardLink('Voice')) // the home screen's voice card
    fireEvent.click(await screen.findByRole('button', { name: 'Verify my voice (1:1)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enrol my voice' }))
    expect(await screen.findByRole('heading', { name: 'Enrolling your voice' })).toBeTruthy()
  })

  it('opens on ECAPA-TDNN’s card with the live verification and Back, before any microphone', async () => {
    await openVoiceAs(true)
    fireEvent.click(await screen.findByRole('button', { name: 'Verify my voice (1:1)' }))
    expect(screen.getByRole('heading', { name: 'Verify your voice' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Live verification' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Upload an existing recording' })).toBeTruthy() // H57
    expect(screen.queryByRole('meter')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('button', { name: 'Enrol my voice again' })).toBeTruthy()
  })

  it('reads the last sentence and shows the new recording beside the closest enrolled one, then returns to the choice', async () => {
    queue = ['voice']
    verifyHere()
    fireEvent.click(screen.getByRole('button', { name: 'Live verification' }))
    expect(screen.getByTestId('sentence').textContent).toBe('The numbers seven, four and nine are written on the board.')
    fireEvent.click(screen.getByRole('button', { name: 'Fake recording' }))
    expect(await screen.findByRole('heading', { name: 'Your voice matches' })).toBeTruthy()
    expect(server.voiceVerifications).toBe(1)
    expect(screen.getAllByRole('img').map((item) => item.getAttribute('aria-label'))).toEqual(['New recording', 'Enrolled recording 2'])
    expect(screen.getByText('Similarity 0.712; a match needs more than 0.25.')).toBeTruthy()
    expect(screen.getByText(/Processing took 0.16 s. The result and its encrypted recording were saved./)).toBeTruthy()
    expect(screen.getAllByText(/^Enrolled recording [123]$/).length).toBe(4) // the row's label and the three comparisons
    fireEvent.click(screen.getByRole('button', { name: 'Verify again' }))
    expect(screen.getByRole('button', { name: 'Live verification' })).toBeTruthy()
  })

  it('ends a refused recording on its own outcome screen, whose Verify again returns to the choice', async () => {
    queue = ['quiet']
    verifyHere()
    fireEvent.click(screen.getByRole('button', { name: 'Live verification' }))
    fireEvent.click(screen.getByRole('button', { name: 'Fake recording' }))
    expect(await screen.findByRole('heading', { name: 'The recording did not pass its checks' })).toBeTruthy()
    expect(screen.getByText(/Speech heard: 0.6 seconds of speech; at least 2 needed/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Verify again' }))
    expect(screen.getByRole('button', { name: 'Live verification' })).toBeTruthy()
  })

  it('speaks Hebrew', async () => {
    await openVoiceAs(true, 'he')
    fireEvent.click(await screen.findByRole('button', { name: 'אימות הקול שלי (1:1)' }))
    expect(screen.getByRole('button', { name: 'אימות חי' })).toBeTruthy()
  })
})

describe('voice identification (H56)', () => {
  const original = window.matchMedia
  afterEach(() => {
    window.matchMedia = original
  })

  function reducedMotion() {
    window.matchMedia = ((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)', media: query, onchange: null, addListener: () => undefined,
      removeListener: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined,
      dispatchEvent: () => false,
    })) as typeof window.matchMedia
  }

  async function openVoiceAs(enrolled: boolean, language: Language = 'en') {
    if (enrolled) server.voice = { enrolled: true, enrolled_at: '2026-11-11T12:00:00+00:00' }
    server.add('dana', 'user', { language })
    open('/sign-in')
    await signIn('dana', 'dana password 1')
    fireEvent.click(await cardLink(language === 'he' ? 'קול' : 'Voice'))
  }

  // A stand-in for the microphone, as in the enrolment's tests.
  let queue: string[] = []
  function FakePanel({ busy, sentence, onRecorded }: PanelProps) {
    return (
      <div>
        <p data-testid="sentence">{sentence}</p>
        <button type="button" disabled={busy} onClick={() => onRecorded({ recording: queue.shift() ?? 'voice', capturedAt: new Date().toISOString(), pcm: new Int16Array(800) })}>
          Fake recording
        </button>
      </div>
    )
  }

  function identifyHere() {
    reducedMotion()
    server.current = server.add('dana', 'user')
    render(<MemoryRouter><SessionProvider>
      <VoiceIdentification method={VOICE_METHOD} enrolled Panel={FakePanel} onEnrol={() => undefined} onLeave={() => undefined} />
    </SessionProvider></MemoryRouter>)
  }

  function view(result: VoiceIdentificationResult) {
    render(<MemoryRouter><SessionProvider>
      <VoiceIdentificationView result={result} probe={new Int16Array(800)} rate={16000} onAgain={() => undefined} onLeave={() => undefined} />
    </SessionProvider></MemoryRouter>)
  }

  it('offers the enrolment first when the voice is not enrolled, or a way home (H15)', async () => {
    await openVoiceAs(false)
    fireEvent.click(await screen.findByRole('button', { name: 'Identify (1:N)' }))
    expect(screen.getByRole('heading', { name: 'Voice identification (1:N)' })).toBeTruthy()
    expect(screen.getByText(/Voice identification is not available yet: your voice is not enrolled/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Home' }))
    fireEvent.click(await cardLink('Voice'))
    fireEvent.click(await screen.findByRole('button', { name: 'Identify (1:N)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enrol my voice' }))
    expect(await screen.findByRole('heading', { name: 'Enrolling your voice' })).toBeTruthy()
    expect(server.voiceIdentifications).toBe(0)
  })

  it('opens on ECAPA-TDNN’s card with the live identification and Back, before any microphone', async () => {
    await openVoiceAs(true)
    fireEvent.click(await screen.findByRole('button', { name: 'Identify (1:N)' }))
    expect(screen.getByRole('heading', { name: 'Voice identification (1:N)' })).toBeTruthy()
    expect(screen.getByText(/Other users appear anonymously, without a recording or a name/)).toBeTruthy()
    expect(screen.getByText(/the search itself is one database query/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Live identification' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Upload an existing recording' })).toBeTruthy() // H57
    expect(screen.queryByRole('meter')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('button', { name: 'Enrol my voice again' })).toBeTruthy()
    expect(server.voiceIdentifications).toBe(0)
  })

  it('reads the last sentence, ranks the candidates and puts the caller’s own recording beside the new one', async () => {
    queue = ['voice']
    identifyHere()
    fireEvent.click(screen.getByRole('button', { name: 'Live identification' }))
    expect(screen.getByTestId('sentence').textContent).toBe('The numbers seven, four and nine are written on the board.')
    fireEvent.click(screen.getByRole('button', { name: 'Fake recording' }))
    expect(await screen.findByRole('heading', { name: 'A matching voice was found' })).toBeTruthy()
    expect(server.voiceIdentifications).toBe(1)
    expect(screen.getAllByText('Your voice')).toHaveLength(2) // the leader line and its row
    expect(screen.getByText('Highest similarity 0.749; a match needs more than 0.25.')).toBeTruthy()
    expect(screen.getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual([
      '1Your voice0.749above the threshold', '2Another registered user0.188not above the threshold',
      '3Another registered user0.041not above the threshold'])
    expect(screen.getByRole('table', { name: 'Leading candidates, 3 of 3' })).toBeTruthy()
    expect(screen.getAllByRole('img').map((item) => item.getAttribute('aria-label'))).toEqual(['New recording', 'Your enrolled recording 3'])
    expect(screen.getByText(/^Your enrolled recording, rank 1 in the list, beside the new one/)).toBeTruthy()
    expect(screen.getByText('3 voice enrolments, 9 recordings, in this search.')).toBeTruthy()
    expect(screen.getByText('Processing took 0.17 s. The result and its encrypted recording were saved.')).toBeTruthy()
    expect(screen.getByText('Source: the microphone.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Identify again' }))
    expect(screen.getByRole('button', { name: 'Live identification' })).toBeTruthy()
  })

  it('plays the pass over the gallery once, then shows the result', async () => {
    view(VOICE_IDENTIFIED)
    expect(screen.getByRole('heading', { name: 'Voice identification (1:N)' })).toBeTruthy()
    expect(screen.getByText('Searching the enrolled voices…')).toBeTruthy()
    expect(document.querySelectorAll('.gallery-sweep.passing span')).toHaveLength(12)
    expect(screen.queryByRole('table')).toBeNull()
    expect(await screen.findByRole('heading', { name: 'A matching voice was found' })).toBeTruthy()
    expect(document.querySelector('.gallery-sweep')).toBeNull()
  })

  it('names another user’s leading voice only anonymously, and says why no recording is shown', () => {
    reducedMotion()
    const { view: _shown, ...unseen } = VOICE_IDENTIFIED
    view({ ...unseen, score: 0.81, enrolments: 6, gallery_size: 18,
      candidates: [0.81, 0.4, 0.3, 0.2, 0.1].map((score, index) => ({ rank: index + 1, own: false, score, accepted: score > 0.25 })) })
    expect(screen.getByRole('heading', { name: 'A matching voice was found' })).toBeTruthy()
    expect(screen.getAllByText('Another registered user')).toHaveLength(6) // the leader line and five rows
    expect(screen.queryAllByRole('img')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull()
    expect(screen.getByText(/^Your own voice is not among the candidates shown/)).toBeTruthy()
    expect(screen.getByRole('table', { name: 'Leading candidates, 5 of 6' })).toBeTruthy()
    expect(screen.getByText('6 voice enrolments, 18 recordings, in this search.')).toBeTruthy()
  })

  it('reports a tie without choosing a candidate, and a leader below the threshold as not found', () => {
    reducedMotion()
    view({ ...VOICE_IDENTIFIED, tied_leaders: 2, candidates: [{ rank: 1, own: true, score: 0.749, accepted: true },
      { rank: 2, own: false, score: 0.749, accepted: true }, { rank: 3, own: false, score: 0.041, accepted: false }] })
    expect(screen.getByText('2 candidates share the highest similarity. The result does not select a unique candidate.')).toBeTruthy()
    cleanup()
    view({ ...VOICE_IDENTIFIED, score: 0.2, accepted: false, enrolments: 1, gallery_size: 3,
      candidates: [{ rank: 1, own: true, score: 0.2, accepted: false }] })
    expect(screen.getByRole('heading', { name: 'No matching voice was found' })).toBeTruthy()
    expect(screen.getByText('One voice enrolment, 3 recordings, in this search.')).toBeTruthy()
    expect(screen.getAllByText('Your voice')).toHaveLength(1)
  })

  it('ends a refused recording or a changed gallery on an outcome screen, whose Identify again returns to the choice', async () => {
    queue = ['quiet', 'voice']
    server.voiceIdentifyErrors = ['', 'gallery_changed']
    identifyHere()
    fireEvent.click(screen.getByRole('button', { name: 'Live identification' }))
    fireEvent.click(screen.getByRole('button', { name: 'Fake recording' }))
    expect(await screen.findByRole('heading', { name: 'The recording did not pass its checks' })).toBeTruthy()
    expect(screen.getByText(/Speech heard: 0.6 seconds of speech; at least 2 needed/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Identify again' }))
    fireEvent.click(screen.getByRole('button', { name: 'Live identification' }))
    fireEvent.click(screen.getByRole('button', { name: 'Fake recording' }))
    expect((await screen.findByRole('alert')).textContent).toBe(
      'An enrolled voice or an account changed during the search. Start a new search to use the current enrolments.')
    fireEvent.click(screen.getByRole('button', { name: 'Identify again' }))
    expect(screen.getByRole('button', { name: 'Live identification' })).toBeTruthy()
    expect(server.voiceIdentifications).toBe(2)
  })

  it('says before a deletion that identification attempts stay, without the link', async () => {
    await openVoiceAs(true)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete the voice enrolment' }))
    expect(screen.getByRole('alertdialog').textContent).toContain(
      'Identification (1:N) attempts and their recordings stay stored, with the link to this enrolment removed.')
  })

  it('speaks Hebrew, right to left', async () => {
    await openVoiceAs(true, 'he')
    fireEvent.click(await screen.findByRole('button', { name: 'זיהוי (1:N)' }))
    expect(screen.getByRole('heading', { name: 'זיהוי קול (1:N)' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'זיהוי חי' })).toBeTruthy()
    expect(appDirection()).toBe('rtl')
  })
})

describe('voice recordings from files (H57)', () => {
  const MP3 = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 1, 2, 3]) // "ID3", the start of an MP3's tag
  const FLAC = new Uint8Array([0x66, 0x4c, 0x61, 0x43, 0, 0, 0, 0x22]) // "fLaC"
  const WAV = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]) // "RIFF" and "WAVE"
  const choose = (files: File[]) => fireEvent.change(screen.getByTestId('voice-file'), { target: { files } })
  const drag = (type: 'dragEnter' | 'dragLeave' | 'drop', files: File[] = []) =>
    fireEvent[type](window, { dataTransfer: { types: ['Files'], files } })

  async function openVoiceAs(language: Language = 'en') {
    server.voice = { enrolled: true, enrolled_at: '2026-11-11T12:00:00+00:00' }
    server.add('dana', 'user', { language })
    open('/sign-in')
    await signIn('dana', 'dana password 1')
    fireEvent.click(await cardLink(language === 'he' ? 'קול' : 'Voice'))
  }

  it('offers an existing recording beside the live choice in 1:1 and 1:N, and enrolment offers none', async () => {
    await openVoiceAs()
    fireEvent.click(await screen.findByRole('button', { name: 'Verify my voice (1:1)' }))
    expect(screen.getByRole('button', { name: 'Upload an existing recording' })).toBeTruthy()
    expect(screen.getByText(/WAV, MP3 or OGG, up to 10 MB, 3 seconds to 2 minutes long, at 16 kHz or more/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Identify (1:N)' }))
    expect(screen.getByRole('button', { name: 'Upload an existing recording' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Enrol my voice again' }))
    expect(await screen.findByRole('heading', { name: 'Enrolling your voice' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Upload an existing recording' })).toBeNull()
    expect(screen.queryByTestId('voice-file')).toBeNull()
  })

  it('sends a chosen file’s content alone; the result shows the recording compared and its source, and Verify again returns to the choice', async () => {
    await openVoiceAs()
    fireEvent.click(await screen.findByRole('button', { name: 'Verify my voice (1:1)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Upload an existing recording' }))
    expect(screen.getByText('Drag a recording here, or choose a file.')).toBeTruthy()
    expect(screen.queryByText('No microphone is connected.')).toBeNull() // the file screen opens no microphone
    choose([new File([MP3], 'my voice note.mp3', { type: 'audio/mpeg' })])
    expect(await screen.findByRole('heading', { name: 'Your voice matches' })).toBeTruthy()
    expect(server.voiceSent).toEqual([{ recording: btoa(String.fromCharCode(...MP3)), source: 'file' }])
    expect(JSON.stringify(server.voiceSent)).not.toContain('note')
    expect(screen.getByText('Source: a recording file, MP3, 44.1 kHz, 2 channels, 12.0 seconds; compared at 16 kHz, one channel.')).toBeTruthy()
    expect(screen.getAllByRole('img').map((item) => item.getAttribute('aria-label'))).toEqual(['New recording', 'Enrolled recording 2'])
    fireEvent.click(screen.getByRole('button', { name: 'Verify again' }))
    expect(screen.getByRole('button', { name: 'Upload an existing recording' })).toBeTruthy()
  })

  it('takes one dropped file of up to 10 MB in identification, and ends a refused one on its outcome screen with its checks', async () => {
    await openVoiceAs()
    fireEvent.click(await screen.findByRole('button', { name: 'Identify (1:N)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Upload an existing recording' }))
    drag('dragEnter')
    expect(screen.getByText('Drop the recording to use it')).toBeTruthy()
    drag('dragLeave')
    expect(screen.queryByText('Drop the recording to use it')).toBeNull()
    drag('drop', [new File([MP3], 'a.mp3'), new File([MP3], 'b.mp3')])
    expect(await screen.findByText('Use one recording at a time.')).toBeTruthy()
    choose([new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'long.wav')])
    expect(await screen.findByText('The file is larger than 10 MB.')).toBeTruthy()
    expect(server.voiceIdentifications).toBe(0)
    drag('drop', [new File([FLAC], 'voice.flac')])
    expect(await screen.findByRole('heading', { name: 'The recording did not pass its checks' })).toBeTruthy()
    expect(screen.getByText(/A WAV, MP3 or OGG recording: only WAV, MP3 and OGG recordings can be used/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Identify again' }))
    fireEvent.click(screen.getByRole('button', { name: 'Upload an existing recording' }))
    drag('drop', [new File([WAV], 'phone.wav')])
    expect(await screen.findByText(/Sample rate: 8 kHz; 16 to 192 kHz needed/)).toBeTruthy()
    expect(screen.getByText(/A WAV, MP3 or OGG recording: WAV \(PCM_16\)/)).toBeTruthy()
    expect(screen.getByText(/Channels: 1 channels; one or two needed/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Identify again' }))
    fireEvent.click(screen.getByRole('button', { name: 'Upload an existing recording' }))
    drag('drop', [new File([MP3], 'me.mp3')])
    expect(await screen.findByRole('heading', { name: 'A matching voice was found' })).toBeTruthy()
    expect(screen.getByText(/^Source: a recording file, MP3, 44.1 kHz/)).toBeTruthy()
    expect(server.voiceSent.map((sent) => sent.source)).toEqual(['file', 'file', 'file'])
  })

  it('speaks Hebrew', async () => {
    await openVoiceAs('he')
    fireEvent.click(await screen.findByRole('button', { name: 'אימות הקול שלי (1:1)' }))
    fireEvent.click(screen.getByRole('button', { name: 'העלאת הקלטה קיימת' }))
    expect(screen.getByText('אפשר לגרור לכאן הקלטה, או לבחור קובץ.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'בחירת קובץ הקלטה' })).toBeTruthy()
  })
})

describe('the combined test (H60)', () => {
  let queue: string[] = []
  function FakePanel({ busy, sentence, onRecorded }: PanelProps) {
    return (
      <div>
        <p data-testid="sentence">{sentence}</p>
        <button type="button" disabled={busy} onClick={() => onRecorded({ recording: queue.shift() ?? 'voice', capturedAt: new Date().toISOString(), pcm: new Int16Array(800) })}>
          Fake recording
        </button>
      </div>
    )
  }

  function testHere(language: Language = 'en') {
    server.current = server.add('dana', 'user', { language })
    render(<MemoryRouter><SessionProvider><Fusion Panel={FakePanel} /></SessionProvider></MemoryRouter>)
  }

  it('is a card on the home screen', async () => {
    server.add('dana', 'user')
    open('/sign-in')
    await signIn('dana', 'dana password 1')
    fireEvent.click(await screen.findByRole('link', { name: /^Combined test/ }))
    expect(await screen.findByRole('heading', { name: 'Combined test' })).toBeTruthy()
  })

  it('shows each modality’s points and asks for a finger and one more modality first', async () => {
    server.fingers = [7]
    testHere()
    expect(await screen.findByText('The combined test needs an enrolled finger and at least one more modality, the face or the voice.')).toBeTruthy()
    expect(screen.getAllByText('points').length).toBe(3)
    expect(screen.getByText('55') && screen.getByText('25') && screen.getByText('20')).toBeTruthy()
    expect(screen.getAllByText('provisional scale').length).toBe(2)
    expect(screen.getByRole('button', { name: 'Enrol my face' }) && screen.getByRole('button', { name: 'Enrol my voice' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Verify me (1:1)' })).toBeNull()
  })

  it('takes the voice, then scans the chosen finger and shows what each modality gave', async () => {
    server.fingers = [2, 7]
    server.voice = { enrolled: true, enrolled_at: '2026-11-11T12:00:00+00:00' }
    server.fusion = [{ type: 'place', capture: 1, maximum: 12 }, { type: 'captured', image: 'AAAA', checks: [] },
      { type: 'comparing' }, { type: 'saving' }, FUSED]
    testHere()
    fireEvent.click(await screen.findByRole('radio', { name: 'left index' }))
    fireEvent.click(screen.getByRole('button', { name: 'Verify me (1:1)' }))
    expect(await screen.findByRole('heading', { name: 'Read the sentence aloud' })).toBeTruthy()
    queue = ['take-1']
    fireEvent.click(screen.getByRole('button', { name: 'Fake recording' }))
    expect(await screen.findByRole('heading', { name: 'Identity confirmed' })).toBeTruthy()
    expect(server.voiceChecked).toEqual(['take-1'])
    expect(server.fusions).toHaveLength(1)
    const [sent] = server.fusions
    expect(sent!.mode).toBe('verify')
    expect(sent!.finger).toBe(7)
    expect(sent!.samples.voice?.recording).toBe('take-1')
    expect(sent!.samples.face).toBeUndefined()
    expect(screen.getByText('76.4')).toBeTruthy()
    expect(screen.getByText('The fingerprint alone would not have matched: the face and the voice carried it.')).toBeTruthy()
    expect(screen.getByText(/30 matching points; alone no match \(above 57\)/)).toBeTruthy()
    expect(screen.getByText(/similarity 0.75; alone a match \(above 0.25\)/)).toBeTruthy()
  })

  it('keeps the voice step when its recording is refused, and goes back to it when the server refuses it', async () => {
    server.fingers = [7]
    server.voice = { enrolled: true, enrolled_at: '2026-11-11T12:00:00+00:00' }
    server.fusion = [{ type: 'sample_rejected', modality: 'voice', checks: [] }]
    testHere()
    fireEvent.click(await screen.findByRole('button', { name: 'Verify me (1:1)' }))
    queue = ['quiet']
    fireEvent.click(await screen.findByRole('button', { name: 'Fake recording' }))
    expect(await screen.findByText('This recording cannot be used. Record again.')).toBeTruthy()
    expect(server.fusions).toHaveLength(0)
    queue = ['take-2']
    fireEvent.click(screen.getByRole('button', { name: 'Fake recording' }))
    expect(await screen.findByText('The server could not use the recording. Record it again.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Read the sentence aloud' })).toBeTruthy()
    expect(server.fusions).toHaveLength(1)
  })

  it('speaks Hebrew', async () => {
    server.fingers = [7]
    server.voice = { enrolled: true, enrolled_at: '2026-11-11T12:00:00+00:00' }
    testHere('he')
    expect(await screen.findByRole('heading', { name: 'בדיקה משולבת' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'אימות (1:1)' })).toBeTruthy()
  })
})
