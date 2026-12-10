/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter } from 'react-router'
import { MotionGlobalConfig } from 'motion/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account, ApiResult, DisplayState, ServerState, FaceIdentificationResult, FaceSaved, FaceVerificationResult, EnrolmentEvent, HistoryCombined, HistoryCursor, HistoryFilters, HistoryPage, HistoryRow, Language, MbsBridge, OpenedLink, MethodReport, CombinedReport, Report, ReportBar, ReportFilters, ReportMode, ReportsAnswer, RouteName, Theme, VerificationEvent, FingerprintAlgorithm, FusionEvent, FusionSamples, IdentificationEvent, VoiceEnrolmentAnswer, VoiceIdentificationResult, VoiceMethod, VoiceSaved, VoiceVerificationResult } from '../../shared/bridge'
import { App } from './App'
import { TEXTS } from './texts'
import { FaceIdentifyResult, FaceVerifyResult } from './face/FaceResults'
import { FaceStored } from './face/FaceStored'
import { Fusion } from './pages/Fusion'
import { SessionProvider } from './session'
import { VoiceCapture, type VoiceOutcome } from './voice/VoiceCapture'
import { VoiceEnrol, type KeptRecording } from './voice/VoiceEnrol'
import { VoiceIdentifyResult, VoiceVerifyResult } from './voice/VoiceResults'
import { VoiceStored } from './voice/VoiceStored'
import { base64Of, pcmOfWav, wavBytes } from './voice/wav'

// The direction of the screens is the app's container's; the page's root stays left to right (session.tsx).
const appDirection = () => document.querySelector('.app')?.getAttribute('dir')

// Light Table 3's motion completes at once in the tests; what it shows at its end is what is checked.
MotionGlobalConfig.skipAnimations = true

// The voice screens' microphone (flow 4): jsdom has none, so there is none unless a test gives one. Then it opens at once,
// and each recording is the next of a queue: made-up speech or silence as Web Audio's samples, never anyone's voice.
const microphone = vi.hoisted(() => ({ present: false, queue: [] as Array<'speech' | 'silence'> }))
vi.mock('./voice/useMicrophones', async (original) => {
  const real = await original<typeof import('./voice/useMicrophones')>()
  const one = { deviceId: 'test', name: 'Test microphone', key: 'test', usb: false, camera: false, windowsDefault: true }
  const choice = { microphones: [one], usable: [one], current: one, markSilent: () => undefined, pick: () => undefined, retry: () => undefined }
  return { ...real, useMicrophones: () => (microphone.present ? choice : real.useMicrophones()) }
})
vi.mock('./voice/input', async (original) => {
  const real = await original<typeof import('./voice/input')>()
  const samples = (kind: 'speech' | 'silence') =>
    Float32Array.from({ length: 5 * 16000 }, (_, i) => (kind === 'silence' ? 0 : 0.3 * Math.sin(i / 7) * (Math.floor(i / 3000) % 2)))
  return {
    ...real,
    openMicrophone: async (deviceId: string, rate: number) => (microphone.present
      ? { rate, onBlock: () => () => undefined, onEnded: () => undefined, close: () => undefined }
      : real.openMicrophone(deviceId, rate)),
    record: async (_input: unknown, _seconds: number, onProgress: (done: number) => void) => {
      onProgress(1)
      return samples(microphone.queue.shift() ?? 'speech')
    },
  }
})

// A recording of the page's own that is silent throughout: the checks refuse it, as the server would.
function silentWav(recording: string): boolean {
  if (!recording.startsWith('UklGR')) return false
  const pcm = pcmOfWav(recording)
  return pcm.length > 0 && pcm.every((value) => value === 0)
}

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
  policyPreviews: Array<{ weights: Record<string, number>; threshold: number }> = []
  policyChanges: Array<Record<string, unknown>> = []
  policyTaken = false // H64: another administrator saved a version first
  // H65: the deletions asked, refusals to answer first, and what a deletion does to the history.
  deletions: Array<Record<string, unknown>> = []
  deletionRefusals: string[] = []
  onDelete: (asked: Record<string, unknown>) => void = () => {}
  fusionMethod: typeof FUSION_METHOD = FUSION_METHOD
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
  geometryOffered = false // H71: SIFT + geometry, offered by a server that has its migration
  denseOffered = false // H74: Dense CNN, offered by a server that has its migration and engine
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

  // H67: the local server as the main process gives it. The tests' server is not the client's to start unless a
  // test says so, as with MBS_SERVER_URL.
  serverState: ServerState = { phase: 'ready', managed: false }
  serverStarts = 0
  private serverListeners = new Set<(state: ServerState) => void>()
  server = async (): Promise<ServerState> => this.serverState
  onServer = (listener: (state: ServerState) => void): (() => void) => {
    this.serverListeners.add(listener)
    return () => { this.serverListeners.delete(listener) }
  }
  startServer = (): void => { this.serverStarts += 1 }
  emitServer(state: ServerState): void {
    this.serverState = state
    for (const listener of this.serverListeners) listener(state)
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
          ...(this.geometryOffered
            ? [{ code: 'sift-geometry', threshold: 10, threshold_provisional: false, threshold_origin: 'SD302', available: true }]
            : []),
          ...(this.denseOffered
            ? [{ code: 'dense-cnn', threshold: 5, threshold_provisional: true, threshold_origin: 'H70', available: true }]
            : []),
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
        return ok(this.fusionMethod)
      case 'checkVoice': {
        this.voiceChecked.push(body.recording ?? '')
        const quiet = body.recording === 'quiet' || silentWav(body.recording ?? '')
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
        if (body.recording === 'quiet' || silentWav(body.recording ?? ''))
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
        if (body.recording === 'quiet' || silentWav(body.recording ?? ''))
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
      case 'policyPreview': { // H64: the combined test's 24 stored tests under a new version
        const asked = body as unknown as { weights: Record<string, number>; threshold: number }
        this.policyPreviews.push(asked)
        const higher = asked.threshold > 75
        return ok({ weights: asked.weights, threshold: asked.threshold, without_finger: 50 + ((asked.weights.face ?? 0) + (asked.weights.voice ?? 0)) / 2,
          ratio: 10 ** (0.12 * (asked.threshold - 50)), n: 24,
          verify: { n: 19, to_rejected: higher ? 2 : 0, to_accepted: higher ? 1 : 0, unknown: 0 },
          identify: { n: 5, to_rejected: higher ? 1 : 0, to_accepted: 0, unknown: higher ? 1 : 0 },
          bars: twoBars(asked.threshold, 5, 16, 8) })
      }
      case 'changePolicy': {
        if (body.password !== me.password) return no(403, 'wrong_password')
        if (this.policyTaken) return no(409, 'policy_changed')
        const change = body as unknown as { weights: Record<'fingerprint' | 'face' | 'voice', number>; threshold: number; origin: string }
        this.policyChanges.push({ ...body })
        const at = '2026-12-02T20:00:00+00:00'
        const policy = { id: 2, weights: change.weights, budget: 6, threshold: change.threshold, origin: change.origin, created_at: at }
        this.reports = () => reportsAnswer({}, undefined, { threshold: change.threshold, bars: twoBars(change.threshold, 5, 19, 5),
          policy: { ...policy, provisional: ['face', 'voice'] }, earlier: [{ policy: 1, threshold: 75, n: 24 }] })
        this.auditEntries = [{ at, administrator: 'admin', action: 'change_fusion_policy', target: 'combined',
          detail: { from: { version: 1, weights: { fingerprint: 55, face: 25, voice: 20 }, threshold: 75 },
            to: { version: 2, weights: change.weights, threshold: change.threshold }, origin: change.origin } }, ...this.auditEntries]
        return ok({ policy })
      }
      case 'attempts': // H61
        this.historyAsked.push(body as unknown as HistoryAsk)
        return ok(this.history(body as unknown as HistoryAsk))
      case 'deleteAttempt': // H65
      case 'deleteAttempts': {
        if (body.password !== me.password) return no(403, 'wrong_password')
        const refused = this.deletionRefusals.shift()
        if (refused) return no(refused === 'no_such_attempt' ? 404 : 409, refused)
        const asked = { route, ...body }
        this.deletions.push(asked)
        this.onDelete(asked)
        return ok({ deleted: route === 'deleteAttempt' ? 1 : Number((body as unknown as { expected: number }).expected) })
      }
      case 'reports': // H62
        this.reportsAsked.push(body as unknown as ReportFilters)
        return ok(this.reports(body as unknown as ReportFilters))
      case 'deleteAccount': { // H66: a user account, never an administrator's
        if (body.password !== me.password) return no(403, 'wrong_password')
        const target = this.accounts.find((a) => a.id === id)
        if (target === undefined) return no(404, 'no_such_account')
        if (target.role === 'admin') return no(409, 'administrator_account')
        this.accounts = this.accounts.filter((a) => a !== target)
        return ok()
      }
      case 'deleteOwnAccount': // H66: the account and its sessions go
        if (body.password !== me.password) return no(403, 'wrong_password')
        this.accounts = this.accounts.filter((a) => a !== me)
        this.current = null
        return ok()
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

// Flow 4: two embeddings of 192 values, the new recording's and the caller's own enrolled one.
const VOICE_VALUES = { probe: Array.from({ length: 192 }, (_, i) => Math.sin(i * 0.7)), reference: Array.from({ length: 192 }, (_, i) => Math.sin(i * 0.7 + 0.5)) }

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
  templates: [1, 2, 3].map((n) => ({ id: `t${n}`, sample_id: `s${n}`, algorithm: 'ecapa-voxceleb', version: 'pinned', embedding_length: 192,
    values: Array.from({ length: 192 }, (_, i) => Math.sin(i * 0.7 + n)) })),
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
  source: 'device', view: { placement: 2, reference: base64Of(wavBytes(new Int16Array([0, 1000, -1000, 500]), 16000)), values: VOICE_VALUES },
}

// H56: a voice identification's answer, as the server sends it after saving the attempt.
const VOICE_IDENTIFIED: VoiceIdentificationResult = {
  status: 'identified', attempt_id: 'a-voice-1n', at: '2026-11-12T15:00:00+00:00', score: 0.749, threshold: 0.25,
  threshold_origin: "SpeechBrain's verification threshold", threshold_provisional: false, accepted: true, duration_ms: 171,
  gallery_size: 9, enrolments: 3, tied_leaders: 1,
  candidates: [{ rank: 1, own: true, score: 0.749, accepted: true }, { rank: 2, own: false, score: 0.188, accepted: false },
    { rank: 3, own: false, score: 0.041, accepted: false }],
  source: 'device', view: { rank: 1, placement: 3, reference: base64Of(wavBytes(new Int16Array([0, 800, -800, 400]), 16000)), values: VOICE_VALUES },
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

// Flow 4: two embeddings of 128 values, the new one and the caller's own enrolled one.
const FACE_VALUES = { probe: Array.from({ length: 128 }, (_, i) => Math.sin(i)), reference: Array.from({ length: 128 }, (_, i) => Math.sin(i + 0.4)) }

// H48: a saved face enrolment, with each template's values (flow 4).
const FACE_SAVED: FaceSaved = {
  status: 'saved', enrolment: { id: 'e1', created_at: '2026-11-30T10:00:00+00:00', replaced_previous: false },
  samples: [1, 2, 3].map((placement) => ({ id: `s${placement}`, placement, captured_at: '2026-11-30T10:00:00+00:00', width: 1280,
    height: 720, sealed_length: 1_010_000, aligned: 'AAAA' })),
  templates: [1, 2, 3].map((placement) => ({ id: `t${placement}`, sample_id: `s${placement}`, algorithm: 'sface', version: 'v',
    embedding_length: 128, values: FACE_VALUES.probe })),
  pairs: [{ probe: 2, reference: 1, score: 0.812, accepted: true }, { probe: 3, reference: 1, score: 0.774, accepted: true },
    { probe: 3, reference: 2, score: 0.801, accepted: true }],
  threshold: 0.363, not_kept: [],
}

// H49: a face verification's answer, as the server sends it after saving the attempt.
const FACE_VERIFIED: FaceVerificationResult = {
  status: 'verified', attempt_id: '7c1d7c2e-0000-4000-8000-000000000001', at: '2026-11-09T16:00:00+00:00', score: 0.712,
  threshold: 0.363, threshold_origin: "OpenCV's SFace sample, cosine similarity", threshold_provisional: false, accepted: true,
  duration_ms: 118, comparisons: [{ placement: 1, score: 0.655, accepted: true }, { placement: 2, score: 0.712, accepted: true },
    { placement: 3, score: 0.301, accepted: false }],
  source: 'device', size: { decoded: [1280, 720], stored: [1280, 720] },
  view: { placement: 2, probe: 'AAAA', reference: 'AAAA', values: FACE_VALUES },
}

const FACE_IDENTIFIED: FaceIdentificationResult = {
  status: 'identified', attempt_id: '7c1d7c2e-0000-4000-8000-000000000002', at: '2026-11-09T19:00:00+00:00', score: 0.712,
  threshold: 0.363, threshold_origin: "OpenCV's SFace sample, cosine similarity", threshold_provisional: false, accepted: true,
  duration_ms: 84, gallery_size: 9, enrolments: 3, tied_leaders: 1,
  candidates: [{ rank: 1, own: true, score: 0.712, accepted: true }, { rank: 2, own: false, score: 0.201, accepted: false },
    { rank: 3, own: false, score: 0.034, accepted: false }],
  source: 'device', size: { decoded: [1280, 720], stored: [1280, 720] },
  view: { rank: 1, placement: 2, probe: 'AAAA', reference: 'AAAA', values: FACE_VALUES },
}

// H60: the first policy, as the server's card gives it.
const FUSION_METHOD = {
  policy: { id: 1, weights: { fingerprint: 55, face: 25, voice: 20 }, budget: 6, threshold: 75,
    calibration: { fingerprint: { provisional: false, origin: 'SD302' }, face: { provisional: true, origin: 'LFW' },
      voice: { provisional: true, origin: 'VoxCeleb1' } } },
  available: { fingerprint: true, face: true, voice: true },
}

// H60's arithmetic, so the points add up to the score: a test of finger 7 and the voice, the face not enrolled (half of
// its 25 points). The fingerprint alone matched (70 pairs, above 57), the voice did not (0.20): the test stopped.
const STOPPED: FusionEvent = {
  type: 'verified', attempt_id: '7c9e6679-7425-40de-944b-e07fc1f90ae7', at: '2026-11-23T12:00:00+00:00', mode: 'verify',
  finger: 7, score: 49.37, threshold: 75, accepted: false, evidence: -0.075, duration_ms: 920, policy: 1,
  parts: [
    { modality: 'fingerprint', algorithm: 'opencv-sift', score: 70, threshold: 57, accepted: true, compared: 3,
      evidence: 1.125, points: 36.87, weight: 55, provisional: false },
    { modality: 'voice', algorithm: 'ecapa-voxceleb', score: 0.2, threshold: 0.25, accepted: false, compared: 3,
      evidence: -1.2, points: 0, weight: 20, provisional: true, values: [0.1, -0.2, 0.3, 0.05] },
  ],
}
// 1:N over two people enrolled with a fingerprint and the voice: the user leads with 383 pairs and the voice at 0.75.
const FOUND: FusionEvent = {
  type: 'identified', attempt_id: '9b2f6679-7425-40de-944b-e07fc1f90ae8', at: '2026-11-23T12:05:00+00:00', mode: 'identify',
  score: 82.64, threshold: 75, accepted: true, evidence: 3.917, duration_ms: 1630, policy: 1,
  parts: [
    { modality: 'fingerprint', algorithm: 'opencv-sift', score: 383, threshold: 57, accepted: true, compared: 6,
      evidence: 2.717, points: 50.14, weight: 55, provisional: false },
    { modality: 'voice', algorithm: 'ecapa-voxceleb', score: 0.75, threshold: 0.25, accepted: true, compared: 3,
      evidence: 1.2, points: 20, weight: 20, provisional: true, values: [0.1, -0.2, 0.3, 0.05] },
  ],
  people: 2, tied_leaders: 1, leader: { own: true, finger: 7 },
  candidates: [
    { rank: 1, own: true, score: 82.64, accepted: true, finger: 7, points: { fingerprint: 50.14, voice: 20 } },
    { rank: 2, own: false, score: 31.2, accepted: false, points: { fingerprint: 12.1, voice: 6.6 } },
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
    expect(await screen.findByRole('heading', { name: 'dana', level: 1 })).toBeTruthy()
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
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await waitFor(() => expect(screen.queryByText(/The server is not running/)).toBeNull())
  })

  // Light Table 3, flow 6 (2026-12-02): the registration takes three steps, each a sub-screen that moves forward or back;
  // the steps' rail stays, and what was typed stays when going back.
  it('signs a new account in after registration in three steps, with its mobile phone (H29)', async () => {
    open('/register')
    await screen.findByRole('heading', { name: 'Create an account', level: 1 })
    const rail = screen.getByRole('list', { name: 'New account' })
    expect(within(rail).getByText('Details').closest('li')?.getAttribute('aria-current')).toBe('step')
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true)
    type('Username', 'noa')
    type('Email', 'noa@example.com')
    type('Mobile phone', '050-123-4567')
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('heading', { name: 'Choose a password', level: 1 })).toBeTruthy()
    expect(document.documentElement.dataset.route).toBe('forward')
    type('Password', 'weak')
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true)
    type('Password', 'A long password 1')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('heading', { name: 'Create an account', level: 1 })).toBeTruthy()
    expect(document.documentElement.dataset.route).toBe('back')
    expect((screen.getByLabelText('Username') as HTMLInputElement).value).toBe('noa')
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(((await screen.findByLabelText('Password')) as HTMLInputElement).value).toBe('A long password 1')
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('heading', { name: 'Your national ID', level: 1 })).toBeTruthy()
    type('National ID', '000000018')
    fireEvent.click(screen.getByRole('button', { name: 'Create the account' }))
    expect(await screen.findByRole('heading', { name: 'Hello, noa' })).toBeTruthy()
    expect(server.accounts[0]).toMatchObject({ phone: '050-123-4567', language: 'en' })
  })

  it('brings back the step of a field the server refuses, with the reason under it', async () => {
    server.add('noa', 'user')
    open('/register')
    await screen.findByRole('heading', { name: 'Create an account', level: 1 })
    type('Username', 'noa')
    type('Email', 'noa2@example.com')
    type('Mobile phone', '050-765-4321')
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByLabelText('Password')
    type('Password', 'A long password 1')
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByLabelText('National ID')
    type('National ID', '000000018')
    fireEvent.click(screen.getByRole('button', { name: 'Create the account' }))
    expect(await screen.findByRole('heading', { name: 'Create an account', level: 1 })).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe('This username is taken.')
    expect((screen.getByLabelText('Username') as HTMLInputElement).value).toBe('noa')
  })

  it('keeps an administrator with a one-time password on the password screen until it is replaced', async () => {
    server.add('admin', 'admin', { must_change_password: true, password: 'one-time-1' })
    server.add('dana', 'user')
    open('/admin')
    await signIn('admin', 'one-time-1')
    expect(await screen.findByRole('heading', { name: 'Choose your own password' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Administration' })).toBeNull()
    type('One-time password', 'one-time-1')
    type('New password', 'A new password 1')
    type('New password again', 'Another password 1')
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }))
    expect(await screen.findByText('The two new passwords are not the same.')).toBeTruthy()
    type('New password again', 'A new password 1')
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }))
    expect(await screen.findByRole('heading', { name: 'Accounts', level: 1 })).toBeTruthy()
    // Flow 6: the area arrives from ahead, and the bar's places with it.
    expect(document.documentElement.dataset.route).toBe('forward')
    expect(screen.getByRole('link', { name: 'Administration' })).toBeTruthy()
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
    const dark = await screen.findByRole('radio', { name: 'Dark' })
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
    await screen.findByRole('heading', { name: 'Welcome' })
    expect(appDirection()).toBe('ltr')
    // Light Table 3, flow 6: the language is a segmented control in the screens' top line; the mark stands on the stage.
    const languages = screen.getByRole('radiogroup', { name: 'Language' })
    expect(within(languages).getByRole('radio', { name: 'English' }).getAttribute('aria-checked')).toBe('true')
    expect(document.querySelector('.gate-plate .mark')).not.toBeNull()
    fireEvent.click(within(languages).getByRole('radio', { name: 'עברית' }))
    expect(await screen.findByRole('heading', { name: 'ברוכים הבאים' })).toBeTruthy()
    expect(document.title).toBe('מערכת הזיהוי')
    expect(appDirection()).toBe('rtl')
    expect(document.documentElement.lang).toBe('he')
    // Electron 45.2.1 draws no view transition under a right-to-left root, so the root never turns.
    expect(document.documentElement.dir).not.toBe('rtl')
    await signIn('dana', 'dana password 1', hebrew)
    expect(await screen.findByRole('heading', { name: 'שלום, dana' })).toBeTruthy()
    expect(server.accounts[0]?.language).toBe('he')
    // The mark has gone from the stage to the bar, beside the system's name.
    expect(document.querySelector('.top .brand .mark')).not.toBeNull()
    expect(document.querySelector('.gate-plate')).toBeNull()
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
    fireEvent.click(await screen.findByRole('radio', { name: 'עברית' }))
    await screen.findByRole('heading', { name: 'יצירת חשבון', level: 1 })
    type('שם משתמש', 'noa')
    type('אימייל', 'noa@example.com')
    type('טלפון נייד', '050-123-4567')
    fireEvent.click(screen.getByRole('button', { name: 'המשך' }))
    await screen.findByRole('heading', { name: 'בחירת סיסמה', level: 1 })
    type('סיסמה', 'A long password 1')
    fireEvent.click(screen.getByRole('button', { name: 'המשך' }))
    await screen.findByRole('heading', { name: 'מספר הזהות שלך', level: 1 })
    type('מספר זהות', '000000018')
    fireEvent.click(screen.getByRole('button', { name: 'יצירת החשבון' }))
    expect(await screen.findByRole('heading', { name: 'שלום, noa' })).toBeTruthy()
    expect(server.accounts[0]?.language).toBe('he')
  })

  it('is changed in the settings and saved in the account', async () => {
    const dana = server.add('dana', 'user')
    server.current = dana
    open('/settings')
    fireEvent.click(await screen.findByRole('radio', { name: 'עברית' }))
    expect(await screen.findByRole('radiogroup', { name: 'שפה' })).toBeTruthy()
    expect(appDirection()).toBe('rtl')
    expect(dana.language).toBe('he')
    fireEvent.click(screen.getByRole('radio', { name: 'English' }))
    expect(await screen.findByRole('radiogroup', { name: 'Language' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'English' }).getAttribute('aria-checked')).toBe('true')
    expect(dana.language).toBe('en')
  })
})

describe('passwords (H30)', () => {
  it('show their strength while they are typed: invalid, weak, medium, strong', async () => {
    open('/register')
    await screen.findByRole('heading', { name: 'Create an account', level: 1 })
    type('Username', 'noa')
    type('Email', 'noa@example.com')
    type('Mobile phone', '050-123-4567')
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByLabelText('Password')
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
    // The rules show while the field is in use, and stay while a required one is missing once it is left (flow 6).
    const field = screen.getByLabelText('Password')
    fireEvent.focusOut(field)
    type('Password', 'abc')
    expect(screen.getByText('8 to 32 characters').closest('li')?.className).toBe('missing')
    type('Password', 'Abcdefg1!')
    await waitFor(() => expect(screen.queryByText('8 to 32 characters')).toBeNull())
    fireEvent.focusIn(field)
    expect((await screen.findByText('8 to 32 characters')).closest('li')?.className).toBe('met')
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
    expect(await screen.findByRole('heading', { name: 'Forgot your password?', level: 1 })).toBeTruthy()
    type('Your mobile phone', '050-123-4567')
    fireEvent.click(screen.getByRole('button', { name: 'Send the link' }))
    expect(await screen.findByRole('heading', { name: 'Check your phone' })).toBeTruthy()
    expect(screen.getByText(/If this number belongs to an account, a link was sent to it/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Send again' }))
    expect(await screen.findByRole('heading', { name: 'Forgot your password?', level: 1 })).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Email' }))
    type('Your email', 'dana@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Send the link' }))
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeTruthy()
    expect(screen.getByText(/If this address belongs to an account, a link was sent to it/)).toBeTruthy()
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
    expect(await screen.findByRole('heading', { name: 'הסיסמה הוחלפה' })).toBeTruthy()
    expect(screen.getByText(/כל הכניסות לחשבון נותקו/)).toBeTruthy()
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
    expect(await screen.findByRole('heading', { name: 'This link no longer works' })).toBeTruthy()
    expect(screen.getByText('A link works once, for 30 minutes.')).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: 'Ask for a new link' }))
    expect(await screen.findByRole('heading', { name: 'Forgot your password?', level: 1 })).toBeTruthy()
  })
})

describe('the settings', () => {
  it("save the account's theme and apply it to the window", async () => {
    const dana = server.add('dana', 'user')
    server.current = dana
    open('/settings')
    const look = await screen.findByRole('radiogroup', { name: 'Appearance' })
    expect(within(look).getByRole('radio', { name: 'System' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(within(look).getByRole('radio', { name: 'Dark' }))
    await waitFor(() => expect(server.themes.at(-1)).toBe('dark'))
    expect(dana.theme).toBe('dark')
    expect(within(look).getByRole('radio', { name: 'Dark' }).getAttribute('aria-checked')).toBe('true')
    // The arrows choose the next option at once.
    fireEvent.keyDown(within(look).getByRole('radio', { name: 'Dark' }), { key: 'ArrowLeft' })
    await waitFor(() => expect(dana.theme).toBe('light'))
  })

  it('change the password in the security area, only with the current one (H28)', async () => {
    const dana = server.add('dana', 'user')
    server.current = dana
    open('/settings')
    // Light Table 3, flow 6: the password is changed on a screen of its own, which moves forward and back.
    fireEvent.click(await screen.findByRole('button', { name: 'Change the password' }))
    expect(await screen.findByRole('heading', { name: 'Change your password', level: 1 })).toBeTruthy()
    expect(document.documentElement.dataset.route).toBe('forward')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('heading', { name: 'dana', level: 1 })).toBeTruthy()
    expect(document.documentElement.dataset.route).toBe('back')
    fireEvent.click(screen.getByRole('button', { name: 'Change the password' }))
    await screen.findByRole('heading', { name: 'Change your password', level: 1 })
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
    expect(screen.getByRole('heading', { name: 'dana', level: 1 })).toBeTruthy()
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

  // H65: deleting attempts. A row's own control asks for the password again, and the list is read again after it.
  it('deletes one attempt after the password, and offers a combined test whole', async () => {
    server.current = server.add('admin', 'admin')
    let rows: HistoryRow[] = [REFUSED, OTHER_FOUND, AGAIN]
    server.history = () => ({ rows, total: rows.length, next: null })
    server.onDelete = (asked) => {
      rows = rows.filter((row) => row.id !== asked.id)
    }
    open('/admin/history')
    const found = await screen.findByRole('row', { name: /amir_s/ })
    fireEvent.click(within(found).getByRole('button', { name: 'Delete this attempt' }))
    const ask = await screen.findByRole('dialog', { name: 'Delete this attempt?' })
    expect(ask.textContent).toContain('Its image is deleted with it. Enrolments and accounts stay.')
    type('Your password, to confirm', 'not the password', ask)
    fireEvent.click(within(ask).getByRole('button', { name: 'Delete' }))
    expect(await within(ask).findByText('The password is wrong.')).toBeTruthy()
    expect(server.deletions).toEqual([])
    type('Your password, to confirm', 'admin password 1', ask)
    fireEvent.click(within(ask).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('row', { name: /amir_s/ })).toBeNull())
    expect(server.deletions).toEqual([{ route: 'deleteAttempt', password: 'admin password 1', kind: 'attempt', id: OTHER_FOUND.id }])
    expect(await screen.findByText('Attempt deleted')).toBeTruthy()
    await waitFor(() => expect(document.querySelector<HTMLElement>('.history__foot')?.dataset).toMatchObject({ total: '2' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete this attempt?' })).toBeNull())
    // A combined test goes whole, and its popover names what it holds; Cancel leaves it.
    const combined = screen.getByRole('row', { name: /noa\.b/ })
    fireEvent.click(within(combined).getByRole('button', { name: 'Delete this combined test' }))
    const whole = await screen.findByRole('dialog', { name: 'Delete this combined test?' })
    expect(whole.textContent).toContain('The scan, the image and the recording it holds are deleted with it.')
    fireEvent.click(within(whole).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete this combined test?' })).toBeNull())
    expect(server.deletions).toHaveLength(1)
  })

  it('deletes every attempt the filters match, and reads the list again when it changed meanwhile', async () => {
    server.current = server.add('admin', 'admin')
    let rows: HistoryRow[] = [OTHER_FOUND, AGAIN]
    const shown = (ask: HistoryAsk) => rows.filter((row) => !ask.type || (row.kind === 'attempt' && row.modality === ask.type))
    server.history = (ask) => ({ rows: shown(ask), total: shown(ask).length, next: null })
    server.onDelete = (asked) => {
      rows = rows.filter((row) => !(row.kind === 'attempt' && row.modality === asked.type))
    }
    server.deletionRefusals = ['attempts_changed']
    open('/admin/history')
    expect(await screen.findByRole('button', { name: 'Delete all 2 attempts' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Type' }))
    fireEvent.click(screen.getByRole('option', { name: 'Face' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete the matching attempt' }))
    const ask = await screen.findByRole('dialog', { name: 'Delete one attempt?' })
    expect(ask.textContent).toContain('They are deleted with the scans, images and recordings they hold.')
    const asked = server.historyAsked.length
    type('Your password, to confirm', 'admin password 1', ask)
    fireEvent.click(within(ask).getByRole('button', { name: 'Delete' }))
    expect(await within(ask).findByText('The list changed meanwhile. Check the number and try again.')).toBeTruthy()
    await waitFor(() => expect(server.historyAsked.length).toBeGreaterThan(asked))
    expect(server.historyAsked.at(-1)).toEqual({ type: 'face' })
    type('Your password, to confirm', 'admin password 1', ask)
    fireEvent.click(within(ask).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete one attempt?' })).toBeNull())
    expect(server.deletions).toEqual([{ route: 'deleteAttempts', password: 'admin password 1', type: 'face', expected: 1 }])
    expect(await screen.findByText('Attempt deleted')).toBeTruthy()
    expect(await screen.findByText('No results match these filters.')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]!)
    expect(await screen.findByRole('button', { name: 'Delete the only attempt' })).toBeTruthy()
  })

  // H66: deleting an account, a user's own or by an administrator; an administrator account is only disabled.
  it('deletes a user account from its row after the password, never an administrator’s, and audits it', async () => {
    server.current = server.add('admin', 'admin')
    server.add('rotem', 'admin')
    server.add('dana', 'user')
    open('/admin')
    const row = await screen.findByRole('row', { name: /dana/ })
    expect(screen.getByRole('row', { name: /rotem/ }).querySelector('.account-delete')).toBeNull()
    expect(screen.getByRole('row', { name: /admin@example\.com/ }).querySelector('.account-delete')).toBeNull()
    fireEvent.click(within(row).getByRole('button', { name: 'Delete dana' }))
    const ask = await screen.findByRole('dialog', { name: 'Delete dana?' })
    expect(ask.textContent).toContain('Their enrolments and every attempt are deleted with the account, for good.')
    type('Your password, to confirm', 'not the password', ask)
    fireEvent.click(within(ask).getByRole('button', { name: 'Delete account' }))
    expect(await within(ask).findByText('The password is wrong.')).toBeTruthy()
    type('Your password, to confirm', 'admin password 1', ask)
    fireEvent.click(within(ask).getByRole('button', { name: 'Delete account' }))
    await waitFor(() => expect(screen.queryByRole('row', { name: /dana/ })).toBeNull())
    expect(await screen.findByText('Account dana deleted')).toBeTruthy()
    expect(server.accounts.map((a) => a.username)).toEqual(['admin', 'rotem'])
    // The audit log names the account, and what went with it behind its info control.
    server.auditEntries = [{ at: '2026-12-04T10:00:00+00:00', administrator: 'admin', action: 'delete_account', target: 'dana',
      detail: { enrolments: 3, attempts: 41 } }, ...server.auditEntries]
    fireEvent.click(screen.getByRole('link', { name: 'Audit log' }))
    const entry = await screen.findByRole('row', { name: /Account deleted/ })
    expect(within(entry).getByText('dana')).toBeTruthy()
    fireEvent.click(within(entry).getByRole('button', { name: 'About this change' }))
    expect((await screen.findByRole('dialog', { name: 'About this change' })).textContent).toBe('With it went 3 enrolments and 41 attempts.')
  })

  it('deletes a user’s own account from the settings, and says so at sign-in', async () => {
    server.current = server.add('dana', 'user')
    open('/settings')
    fireEvent.click(await screen.findByRole('button', { name: 'Delete account' }))
    expect(await screen.findByRole('heading', { name: 'Delete your account?', level: 1 })).toBeTruthy()
    expect(screen.getByText(/every attempt and the account itself are deleted for good/)).toBeTruthy()
    type('Your password, to confirm', 'not the password')
    fireEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
    expect(await screen.findByText('The password is wrong.')).toBeTruthy()
    expect(server.accounts).toHaveLength(1)
    type('Your password, to confirm', 'dana password 1')
    fireEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
    expect(await screen.findByText('Your account was deleted.')).toBeTruthy()
    expect(server.accounts).toEqual([])
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy()
  })

  it('offers no deletion in an administrator’s settings', async () => {
    server.current = server.add('admin', 'admin')
    open('/settings')
    expect(await screen.findByRole('button', { name: 'Change the password' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Delete account' })).toBeNull()
  })

  it('names the attempts deleted in the audit log, by the attempt or by the filters', async () => {
    server.current = server.add('admin', 'admin')
    server.auditEntries = [
      { at: '2026-12-03T09:10:00+00:00', administrator: 'admin', action: 'delete_attempts', target: 'attempts',
        detail: { count: 20, filters: { user: 'noa', type: 'fingerprint', mode: 'identify' } } },
      { at: '2026-12-03T09:00:00+00:00', administrator: 'admin', action: 'delete_attempts', target: 'attempts',
        detail: { count: 1, attempt: { kind: 'attempt', at: '2026-12-01T12:00:00+00:00', user: 'dana', type: 'face', mode: 'verify',
          method: 'sface', accepted: false } } },
      ...server.auditEntries]
    open('/admin/audit')
    const many = await screen.findByRole('row', { name: /20 attempts/ })
    expect(within(many).getByText('Attempts deleted')).toBeTruthy()
    fireEvent.click(within(many).getByRole('button', { name: 'About this change' }))
    expect((await screen.findByRole('dialog', { name: 'About this change' })).textContent).toBe(
      'Filters: User: noa, Type: Fingerprint, Identify (1:N).')
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'About this change' })).toBeNull())
    const one = screen.getByRole('row', { name: /One attempt/ })
    fireEvent.click(within(one).getByRole('button', { name: 'About this change' }))
    expect((await screen.findByRole('dialog', { name: 'About this change' })).textContent).toMatch(
      /^Face 1:1, SFace by dana, 1 December 2026 \d\d:\d\d: Rejected\.$/)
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
    await screen.findByRole('button', { name: 'על הפנים' })
    expect(await about('על הפנים')).toContain('מקבל מעל 0.4, נקבע ב־27 בנובמבר 2026: נמוך יותר למצלמה של המשרד.')
  })
})

// Light Table 3: a report's details, behind its info control.
async function about(label: string | RegExp) {
  fireEvent.click(screen.getAllByRole('button', { name: label })[0]!)
  return (await screen.findByRole('dialog', { name: label })).textContent
}

describe('the combined test’s policy (H64)', () => {
  let restore: () => void = () => {}
  beforeEach(() => {
    restore = withBoxes()
  })
  afterEach(() => restore())
  const rule = () => document.querySelector('.pedit__rule')?.textContent ?? ''
  const preview = () => document.querySelector('.tedit__preview p')?.textContent ?? ''
  async function openCombined() {
    server.current = server.add('admin', 'admin')
    open('/admin/reports')
    await screen.findByRole('heading', { name: 'OpenCV SIFT', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: /^Combined test, 24/ }))
    await screen.findByRole('heading', { name: 'Combined test', level: 1 })
  }

  it('makes a new version on its rail: the shares, the threshold, the finger’s rule, the preview and the password', async () => {
    await openCombined()
    expect((await screen.findByRole('slider', { name: 'Threshold of the combined test' })).getAttribute('aria-valuetext')).toBe('Accepted above 75 points')
    fireEvent.click(screen.getByRole('button', { name: 'Change the combined test’s policy' }))
    expect(screen.getByRole('dialog', { name: 'Threshold of the combined test' })).toBeTruthy()
    expect(document.querySelector('.filters')?.hasAttribute('inert')).toBe(true)
    const first = screen.getByRole('slider', { name: 'Between Fingerprint and Face' })
    const second = screen.getByRole('slider', { name: 'Between Face and Voice' })
    const shares = () => [first.getAttribute('aria-valuetext'), second.getAttribute('aria-valuetext')]
    expect(shares()).toEqual(['Fingerprint 55, Face 25', 'Face 25, Voice 20'])
    expect(rule()).toBe('Without a matching finger, a photo and a recording reach at most 72.5.')
    for (let i = 0; i < 3; i += 1) fireEvent.keyDown(first, { key: 'ArrowRight', shiftKey: true })
    fireEvent.keyDown(second, { key: 'ArrowRight', shiftKey: true })
    expect(shares()).toEqual(['Fingerprint 70, Face 15', 'Face 15, Voice 15'])
    // No share goes under 5: the face stops there against the fingerprint, and the voice keeps its own.
    for (let i = 0; i < 4; i += 1) fireEvent.keyDown(first, { key: 'ArrowRight', shiftKey: true })
    expect(shares()).toEqual(['Fingerprint 80, Face 5', 'Face 5, Voice 15'])
    for (let i = 0; i < 2; i += 1) fireEvent.keyDown(first, { key: 'ArrowLeft', shiftKey: true })
    expect(shares()).toEqual(['Fingerprint 70, Face 15', 'Face 15, Voice 15'])
    // Keys sent together, before the screen is drawn again (as assistive technology may), each start where the one
    // before ended.
    const burst = (key: string) => act(() => {
      for (let i = 0; i < 2; i += 1) first.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey: true, bubbles: true }))
    })
    burst('ArrowLeft')
    expect(shares()).toEqual(['Fingerprint 60, Face 25', 'Face 25, Voice 15'])
    burst('ArrowRight')
    expect(shares()).toEqual(['Fingerprint 70, Face 15', 'Face 15, Voice 15'])
    expect(rule()).toBe('Without a matching finger, a photo and a recording reach at most 65.')
    // A threshold that a photo and a recording would reach is refused before any preview: in alert, Continue held.
    const field = screen.getByLabelText('Accepted above') as HTMLInputElement
    fireEvent.change(field, { target: { value: '60' } })
    expect(document.querySelector('.pedit__rule--broken')?.textContent).toContain('would reach 65')
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(field, { target: { value: '78' } })
    expect(screen.getByRole('slider', { name: 'New threshold, on the rail' }).getAttribute('aria-valuenow')).toBe('78')
    expect(document.querySelector('.pedit__means')?.textContent).toBe('Above 78, the samples together must be about 2,300 times more likely to be the person’s own.')
    await waitFor(() => expect(server.policyPreviews.at(-1)).toEqual({ weights: { fingerprint: 70, face: 15, voice: 15 }, threshold: 78 }))
    expect(server.policyPreviews.some((asked) => asked.threshold === 60)).toBe(false)
    await waitFor(() => expect(preview()).toContain('of 24 would have been decided otherwise'))
    // While the version is made, the bars stand where it would place the stored tests, its threshold an edge.
    await waitFor(() => expect(document.querySelector('figure ul.visually-hidden')?.textContent).toContain('Above 78, up to 83'))
    fireEvent.click(screen.getByRole('button', { name: 'What would change' }))
    const changes = (await screen.findByRole('dialog', { name: 'What would change' })).textContent
    expect(changes).toContain('2 accepted in verification (1:1) would be rejected')
    expect(changes).toContain('One identification (1:N) cannot be told')
    expect(changes).toContain('Each test keeps its own version and decision.')
    const next = screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement
    expect(next.disabled).toBe(true) // where the version comes from is still missing
    fireEvent.click(screen.getByRole('button', { name: 'Measured on this system' }))
    expect(next.disabled).toBe(false)
    fireEvent.click(next)
    await waitFor(() => expect(document.querySelector('.tedit--confirm .tedit__summary')?.textContent)
      .toBe('Version 2: fingerprint 70, face 15, voice 15, accepted above 78.'))
    type('Your password, to confirm', 'not the right one')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('The password is wrong.')).toBeTruthy()
    type('Your password, to confirm', 'admin password 1')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect((await screen.findByText('Version 2 saved: accepted above 78 points')).closest('[role=status]')).toBeTruthy()
    expect(server.policyChanges).toEqual([{ password: 'admin password 1', expected: 1, weights: { fingerprint: 70, face: 15, voice: 15 },
      threshold: 78, origin: 'Measured on this system' }])
    await waitFor(() => expect(screen.getByRole('slider', { name: 'Threshold of the combined test' }).getAttribute('aria-valuetext'))
      .toBe('Accepted above 78 points'))
    const report = await about('About this report')
    expect(report).toContain('Set on 2 December 2026')
    expect(report).toContain('Measured on this system')
    // The audit log names the combined test; the two versions are behind the row's info control.
    fireEvent.click(screen.getByRole('link', { name: 'Audit log' }))
    expect(await screen.findByText('Combined test’s policy changed')).toBeTruthy()
    expect(await about('About this change'))
      .toBe('From version 1 (55, 25, 20; above 75) to version 2 (70, 15, 15; above 78). Origin: Measured on this system.')
  })

  it('says so when another administrator saved a version first', async () => {
    server.policyTaken = true
    await openCombined()
    fireEvent.click(await screen.findByRole('button', { name: 'Change the combined test’s policy' }))
    fireEvent.change(await screen.findByLabelText('Accepted above'), { target: { value: '78' } })
    fireEvent.click(screen.getByRole('button', { name: 'Measured on this system' }))
    await waitFor(() => expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    type('Your password, to confirm', 'admin password 1')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const notice = await screen.findByRole('alert')
    expect(notice.textContent).toContain(TEXTS.en.errors.policy_changed)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Threshold of the combined test' })).toBeNull())
    expect(server.policyChanges).toEqual([])
  })
})

function reportsAnswer(sift: Partial<MethodReport> = {}, range: ReportsAnswer['range'] = { from: '2026-11-06', to: '2026-11-24', unit: 'day', slots: 19 },
  combined: Partial<CombinedReport> = {}): ReportsAnswer {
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
      ...combined,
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
    pairs: pairs.map(([probe, reference, score]) => ({ probe, reference, score, accepted: score > 10 })),
  }
}

// H72: SIFT + geometry checks that the placements are one finger, above its threshold of 10.
const STARTED: EnrolmentEvent = { type: 'started', finger: 7, placements: 3, quality_minimum: 35, threshold: 10, referee: 'sift-geometry', most_kept: 6 }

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
  threshold: 10,
  referee: 'sift-geometry',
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
    expect(within(why).getByText('SIFT + geometry · above 10')).toBeTruthy()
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

  it('asks for a placement again with how to press when its print is very dark or very faint (H73)', async () => {
    const press = (brightness: number) => ({ name: 'press', passed: false, detail: `print brightness ${brightness} (between 90 and 180)`, brightness })
    server.enrolment = [
      STARTED,
      { type: 'place', placement: 1, kept: 0 }, { type: 'checking' },
      { type: 'rejected', reason: 'press', press: 'lighter', image: 'AAAA', checks: [...CHECKS, press(60)], score: 64, minimum: 35 },
      { type: 'lift' },
    ]
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Right hand' })).getByRole('button', { name: 'Thumb' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enrol this finger' }))
    expect(await screen.findByText('The print is very dark: press more lightly')).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'Lift the finger' })).toBeTruthy()
    act(() => server.emitEnrolment({ type: 'place', placement: 1, kept: 0 }))
    act(() => server.emitEnrolment({ type: 'checking' }))
    act(() => server.emitEnrolment({ type: 'rejected', reason: 'press', press: 'firmer', image: 'AAAA', checks: [...CHECKS, press(200)], score: 70, minimum: 35 }))
    act(() => server.emitEnrolment({ type: 'lift' }))
    expect(await screen.findByText('The print is very faint: press a little more firmly')).toBeTruthy()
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

  it('says how to press after a non-match whose print was far from the enrolment’s (H73)', async () => {
    server.fingers = [7]
    server.verification = [{ ...VERIFIED, accepted: false, score: 4,
      comparisons: VERIFIED.comparisons.map((p) => ({ ...p, score: 4, accepted: false })),
      press: { advice: 'lighter', brightness: 62, enrolment: 129 } }]
    await startVerification()
    expect(await screen.findByRole('heading', { name: 'Fingerprint does not match' })).toBeTruthy()
    expect(screen.getByText('You pressed much harder than when you enrolled this finger. Try again with a lighter touch.')).toBeTruthy()
    expect(screen.queryByText(/Check that you selected the correct finger/)).toBeNull()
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
          { algorithm: 'sift-geometry', threshold: 10, threshold_provisional: false, pairs: SAVED.pairs },
          { algorithm: 'opencv-sift', threshold: 57, threshold_provisional: false,
            pairs: SAVED.pairs.map((p) => ({ ...p, score: 40, accepted: false })) },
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
    expect(within(why).getByText('SIFT + geometry · above 10')).toBeTruthy()
    // H72: OpenCV SIFT's own count is listed with the other methods', under its own threshold.
    const sift = within(why).getByText(/^OpenCV SIFT · above 57/, { selector: '.template__method' }).closest('div')!
    expect(within(sift).getAllByText('no match')).toHaveLength(3)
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

  it('chooses SIFT + geometry once the server offers it, unless a method was chosen by hand (H71)', async () => {
    server.fingers = [7]
    server.geometryOffered = true
    const taken = { attempt_id: '00000000-0000-4000-8000-000000000071', at: new Date(Date.now() - 11 * 60 * 1000).toISOString() }
    server.verification = [{ type: 'captured', image: 'cG5n', checks: [] }, { ...VERIFIED, capture: { ...taken, reused: false } }]
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Left hand' })).getByRole('button', { name: /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Verify (1:1)' }))
    const geometry = await screen.findByRole('radio', { name: 'SIFT + geometry' })
    expect(geometry).toHaveProperty('checked', true)
    expect(geometry.closest('.method-option')!.textContent).toContain('96.9')
    expect(geometry.closest('.method-option')!.textContent).toContain('Match above 10')
    expect(await about('How SIFT + geometry works')).toContain('a single turn and shift of the whole print')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Start verification' }))
    await waitFor(() => expect(server.verifications.at(-1)?.algorithm).toBe('sift-geometry'))
    // A method chosen by hand stays chosen.
    fireEvent.click(await screen.findByRole('button', { name: 'Change method' }))
    fireEvent.click(await screen.findByRole('radio', { name: 'OpenCV SIFT' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start verification' }))
    await waitFor(() => expect(server.verifications.at(-1)?.algorithm).toBe('opencv-sift'))
  })

  it('chooses Dense CNN first once the server offers it, with its provisional tag (H74)', async () => {
    server.fingers = [7]
    server.geometryOffered = true
    server.denseOffered = true
    const taken = { attempt_id: '00000000-0000-4000-8000-000000000074', at: new Date(Date.now() - 11 * 60 * 1000).toISOString() }
    server.verification = [{ type: 'captured', image: 'cG5n', checks: [] }, { ...VERIFIED, capture: { ...taken, reused: false } }]
    await openFingerprint()
    fireEvent.click(within(screen.getByRole('group', { name: 'Left hand' })).getByRole('button', { name: /Index/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Verify (1:1)' }))
    const dense = await screen.findByRole('radio', { name: 'Dense CNN' })
    expect(dense).toHaveProperty('checked', true)
    expect(dense.closest('.method-option')!.textContent).toContain('99.6')
    expect(dense.closest('.method-option')!.textContent).toContain('Match above 5')
    expect(await about('How Dense CNN works')).toContain('turned along its ridges')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Start verification' }))
    await waitFor(() => expect(server.verifications.at(-1)?.algorithm).toBe('dense-cnn'))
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

describe('the face (H48), flow 4', () => {
  async function openFace(language: Language = 'en') {
    server.add('dana', 'user', { language })
    open('/sign-in')
    await signIn('dana', 'dana password 1')
    fireEvent.click(await cardLink(language === 'he' ? 'פנים' : 'Face'))
  }

  it('offers only the enrolment to a user who is not enrolled; SFace and its threshold are behind the info control', async () => {
    await openFace()
    expect(await screen.findByText('Not enrolled yet')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Enrol my face' }) as HTMLButtonElement).disabled).toBe(false)
    expect(screen.queryByRole('button', { name: /Verify/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete the face enrolment' })).toBeNull()
    expect(await about('About the face')).toMatch(/Accepts above 0.363/)
  })

  it('shows when the face was enrolled, and deletes the enrolment only after a confirmation', async () => {
    server.face = { enrolled: true, enrolled_at: '2026-11-09T13:00:00+00:00' }
    await openFace()
    expect(await screen.findByText('Enrolled')).toBeTruthy()
    expect(screen.getByText(/^Since .*2026/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Enrol again' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Delete the face enrolment' }))
    const ask = await screen.findByRole('alertdialog')
    expect(ask.textContent).toContain('Delete your face enrolment?')
    expect(ask.textContent).toContain('verification attempts are erased. Identification attempts stay')
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }))
    expect(server.faceDeletes).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Delete the face enrolment' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('The face enrolment was deleted')).toBeTruthy()
    expect(server.faceDeletes).toBe(1)
    expect(await screen.findByText('Not enrolled yet')).toBeTruthy()
  })

  it('cannot start an enrolment when the face engine is not set up', async () => {
    server.faceAvailable = false
    await openFace()
    expect(await screen.findByText(/The face engine is not set up on this computer/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Enrol my face' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('enrols from the camera only: without a camera the glass says so and the headline follows', async () => {
    await openFace()
    fireEvent.click(await screen.findByRole('button', { name: 'Enrol my face' }))
    expect(await screen.findByText('No camera is connected. Connect a USB camera.')).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'No camera can be used' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Choose an image file' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Take the image' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('speaks Hebrew, right to left', async () => {
    await openFace('he')
    expect(await screen.findByText('עוד לא נרשמו')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'רישום הפנים שלי' })).toBeTruthy()
    expect(appDirection()).toBe('rtl')
  })
})

describe('face verification and identification (H49 to H53), flow 4', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
  const choose = (files: File[]) => fireEvent.change(screen.getByTestId('face-file'), { target: { files } })
  const drag = (type: 'dragEnter' | 'dragLeave' | 'drop', files: File[] = []) =>
    fireEvent[type](window, { dataTransfer: { types: ['Files'], files } })

  async function enrolled(language: Language = 'en') {
    server.face = { enrolled: true, enrolled_at: '2026-11-09T13:00:00+00:00' }
    server.add('dana', 'user', { language })
    open('/sign-in')
    await signIn('dana', 'dana password 1')
    fireEvent.click(await cardLink(language === 'he' ? 'פנים' : 'Face'))
    await screen.findByText(language === 'he' ? 'נרשמו' : 'Enrolled')
  }
  async function from(pill: string, item: string) {
    fireEvent.click(await screen.findByRole('button', { name: pill }))
    fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${item}`) }))
  }

  it('offers the camera or an image file from the pill, and starts the camera only after that choice (H40, H53)', async () => {
    await enrolled()
    fireEvent.click(screen.getByRole('button', { name: 'Verify (1:1)' }))
    const items = (await screen.findAllByRole('menuitem')).map((item) => item.textContent)
    expect(items).toEqual(['CameraOne image now', 'Image fileJPEG or PNG, up to 10 MB'])
    expect(screen.queryByText('No camera is connected. Connect a USB camera.')).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: /^Camera/ }))
    expect(await screen.findByText('No camera is connected. Connect a USB camera.')).toBeTruthy()
    expect(screen.queryByTestId('face-file')).toBeNull()
    drag('dragEnter')
    expect(screen.queryByText('Drop the image')).toBeNull() // the camera's screen takes no file
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('button', { name: 'Verify (1:1)' })).toBeTruthy()
    expect(server.faceVerifications).toBe(0)
  })

  it('sends a chosen file’s content alone; the result shows both faces, the similarity and its details', async () => {
    await enrolled()
    await from('Verify (1:1)', 'Image file')
    expect(await screen.findByRole('heading', { name: 'Choose an image' })).toBeTruthy()
    choose([new File([PNG], 'holiday photo.png', { type: 'image/png' })])
    expect(await screen.findByRole('heading', { name: 'Your face matches' })).toBeTruthy()
    expect(server.faceSent).toEqual([{ image: btoa(String.fromCharCode(...PNG)), source: 'file' }])
    expect(JSON.stringify(server.faceSent)).not.toContain('holiday')
    expect(screen.getByRole('img', { name: 'New image' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Enrolled image 2' })).toBeTruthy()
    await waitFor(() => expect(document.querySelector('.match-count strong')?.textContent).toBe('0.712'))
    const details = await about('About this result')
    expect(details).toContain('Enrolled image 10.655 above the threshold')
    expect(details).toContain('Enrolled image 30.301 not above the threshold')
    expect(details).toContain('Source: an image file, 4000 × 3000 pixels, kept as a 1920 × 1440 copy.')
    expect(details).toContain('The middle ring compares the two faces feature by feature')
    expect(screen.getByText('128 features compared')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Verify again' }))
    expect(await screen.findByRole('menuitem', { name: /^Camera/ })).toBeTruthy()
  })

  it('takes one dropped file of up to 10 MB; identification ranks the candidates and keeps other users anonymous', async () => {
    await enrolled()
    await from('Identify (1:N)', 'Image file')
    drag('dragEnter')
    expect(await screen.findByRole('heading', { name: 'Drop the image' })).toBeTruthy()
    drag('dragLeave')
    drag('drop', [new File([PNG], 'a.png'), new File([PNG], 'b.png')])
    expect(await screen.findByText('Use one image at a time.')).toBeTruthy()
    choose([new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.jpg')])
    expect(await screen.findByText('The file is larger than 10 MB.')).toBeTruthy()
    expect(server.faceIdentifications).toBe(0)
    drag('dragEnter')
    drag('drop', [new File([PNG], 'me.png')])
    // The new face rests on the glass, then the gallery is passed over (600 ms), then the result.
    expect(await screen.findByRole('heading', { name: 'A match was found' }, { timeout: 4000 })).toBeTruthy()
    expect(server.faceSent.map((sent) => sent.source)).toEqual(['file'])
    expect(screen.getByText(/Your enrolment leads/)).toBeTruthy()
    expect(within(screen.getByRole('list', { name: 'Leading candidates, 3 of 3' })).getAllByRole('listitem').map((item) => item.textContent))
      .toEqual(['1Your face0.712', '2Another user0.201', '3Another user0.034'])
    expect(screen.getByRole('img', { name: 'Your enrolled image 2' })).toBeTruthy()
    expect(await about('About this result')).toContain('3 face enrolments, 9 images, in this search.')
  })

  it('keeps a refused image on the capture with its reason, its checks behind the glass’s info control', async () => {
    await enrolled()
    await from('Verify (1:1)', 'Image file')
    choose([new File([new TextEncoder().encode('GIF89a')], 'animation.gif')])
    expect(await screen.findByRole('heading', { name: 'This image cannot be used' })).toBeTruthy()
    expect(screen.getByText('Only JPEG and PNG images can be used')).toBeTruthy()
    expect(await about('The image’s checks')).toContain('A JPEG or PNG image: only JPEG and PNG images can be used')
    expect(screen.getByRole('button', { name: 'Choose another image' })).toBeTruthy()
  })

  it('names another user’s leading face only anonymously, says why no face is shown, and reports a tie', () => {
    const { view: _shown, ...unseen } = FACE_IDENTIFIED
    render(<MemoryRouter><SessionProvider><FaceIdentifyResult result={{ ...unseen, score: 0.81, enrolments: 2, gallery_size: 6,
      candidates: [{ rank: 1, own: false, score: 0.81, accepted: true }, { rank: 2, own: false, score: 0.2, accepted: false }] }}
      onAgain={() => undefined} onLeave={() => undefined} /></SessionProvider></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'A match was found' })).toBeTruthy()
    expect(screen.getByText(/Another registered user leads/)).toBeTruthy()
    expect(screen.queryAllByRole('img')).toHaveLength(0)
    expect(screen.getByText('None of the five is your enrolment, so no face is shown.')).toBeTruthy()
    cleanup()
    render(<MemoryRouter><SessionProvider><FaceIdentifyResult result={{ ...FACE_IDENTIFIED, tied_leaders: 2 }}
      onAgain={() => undefined} onLeave={() => undefined} /></SessionProvider></MemoryRouter>)
    expect(screen.getByText(/2 candidates share the highest similarity/)).toBeTruthy()
    cleanup()
    render(<MemoryRouter><SessionProvider><FaceIdentifyResult result={{ ...FACE_IDENTIFIED, score: 0.2, accepted: false,
      candidates: [{ rank: 1, own: true, score: 0.2, accepted: false }] }} onAgain={() => undefined} onLeave={() => undefined} /></SessionProvider></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'No match was found' })).toBeTruthy()
    expect(screen.getByText(/Nobody is above the threshold/)).toBeTruthy()
  })

  it('words a non-match, and shows the stored enrolment with a ring of values for each face', async () => {
    render(<MemoryRouter><SessionProvider><FaceVerifyResult result={{ ...FACE_VERIFIED, score: 0.12, accepted: false }}
      onAgain={() => undefined} onLeave={() => undefined} /></SessionProvider></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Your face does not match' })).toBeTruthy()
    cleanup()
    render(<MemoryRouter><SessionProvider><FaceStored saved={FACE_SAVED} onDone={() => undefined} /></SessionProvider></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Your face is enrolled' })).toBeTruthy()
    expect(screen.getByText('3 images, 128 features each')).toBeTruthy()
    expect(screen.getAllByRole('img', { name: /^Image [123]$/ })).toHaveLength(3)
    expect(document.querySelectorAll('.stored-plate .value-ring path')).toHaveLength(3)
    expect(await about('About this enrolment')).toContain('Images 1 and 20.812 above the threshold')
  })

  it('speaks Hebrew, right to left', async () => {
    await enrolled('he')
    fireEvent.click(screen.getByRole('button', { name: 'אימות (1:1)' }))
    expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual(['מצלמהתמונה אחת עכשיו', 'קובץ תמונהJPEG או PNG, עד 10 MB'])
    expect(appDirection()).toBe('rtl')
  })
})

describe('the voice (H54), flow 4', () => {
  async function openVoice(language: Language = 'en') {
    server.add('dana', 'user', { language })
    open('/sign-in')
    await signIn('dana', 'dana password 1')
    fireEvent.click(await cardLink(language === 'he' ? 'קול' : 'Voice'))
  }

  it('opens from its home tile; a voice not enrolled offers only the enrolment, ECAPA-TDNN behind the info control', async () => {
    await openVoice()
    expect(await screen.findByText('Not enrolled yet')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Enrol my voice' }) as HTMLButtonElement).disabled).toBe(false)
    expect(screen.queryByRole('button', { name: 'Verify (1:1)' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete the voice enrolment' })).toBeNull()
    const card = await about('About the voice')
    expect(card).toContain('Accepts above 0.25, SpeechBrain’s own verification threshold')
    expect(card).toContain('equal error rate of 0.80%')
  })

  it('shows when the voice was enrolled, and deletes the enrolment only after a confirmation', async () => {
    server.voice = { enrolled: true, enrolled_at: '2026-11-11T12:00:00+00:00' }
    await openVoice()
    expect(await screen.findByText('Enrolled')).toBeTruthy()
    expect(screen.getByText(/^Since .*2026/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Enrol again' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Delete the voice enrolment' }))
    const ask = await screen.findByRole('alertdialog')
    expect(ask.textContent).toContain('Delete your voice enrolment?')
    expect(ask.textContent).toContain('verification attempts are erased. Identification attempts stay')
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }))
    expect(server.voiceDeletes).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Delete the voice enrolment' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('The voice enrolment was deleted')).toBeTruthy()
    expect(server.voiceDeletes).toBe(1)
    expect(await screen.findByText('Not enrolled yet')).toBeTruthy()
  })

  it('cannot start an enrolment when the voice engine is not set up', async () => {
    server.voiceAvailable = false
    await openVoice()
    expect(await screen.findByText(/The voice engine is not set up on this computer/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Enrol my voice' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('enrols from the microphone only: without a microphone the glass says so and the headline follows', async () => {
    await openVoice()
    fireEvent.click(await screen.findByRole('button', { name: 'Enrol my voice' }))
    expect(await screen.findByText('No microphone is connected.')).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'No microphone can be used' })).toBeTruthy()
    expect(screen.queryByTestId('voice-file')).toBeNull()
    expect((screen.getByRole('button', { name: 'Record' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('speaks Hebrew, right to left', async () => {
    await openVoice('he')
    expect(await screen.findByText('עוד לא נרשם')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'רישום הקול שלי' })).toBeTruthy()
    expect(appDirection()).toBe('rtl')
  })
})

describe('voice recordings from the microphone (H54 to H56), flow 4', () => {
  beforeEach(() => {
    microphone.present = true
    microphone.queue = []
  })
  afterEach(() => {
    microphone.present = false
  })

  function enrol(saved: Array<{ saved: VoiceSaved; kept: KeptRecording[] }>, language: Language = 'en') {
    server.current = server.add('dana', 'user', { language })
    render(<MemoryRouter><SessionProvider>
      <VoiceEnrol method={VOICE_METHOD} onSaved={(result, kept) => saved.push({ saved: result, kept })} onLeave={() => undefined} />
    </SessionProvider></MemoryRouter>)
  }
  async function recordOnce() {
    const button = await screen.findByRole('button', { name: 'Record' }) as HTMLButtonElement
    await waitFor(() => expect(button.disabled).toBe(false), { timeout: 3000 })
    fireEvent.click(button)
  }

  it('reads another sentence for each recording, keeps three that pass, and hands over their samples', async () => {
    const saved: Array<{ saved: VoiceSaved; kept: KeptRecording[] }> = []
    enrol(saved)
    expect(await screen.findByRole('heading', { name: 'The sun rises over the hills, and the wind blows in from the sea.' })).toBeTruthy()
    expect(screen.getByText('Recording 1 of 3')).toBeTruthy()
    await recordOnce()
    expect(await screen.findByText('Recording 1 kept')).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'In the morning we drink hot coffee, and then we set out on our way.' })).toBeTruthy()
    await recordOnce()
    await recordOnce()
    await waitFor(() => expect(saved.length).toBe(1), { timeout: 5000 })
    expect(server.voiceChecked).toHaveLength(3)
    expect(server.voiceChecked.every((recording) => recording.startsWith('UklGR'))).toBe(true) // each a WAV made in the page
    expect(server.voiceEnrolments).toEqual([3])
    expect(saved[0]!.kept.map((item) => [item.number, item.pcm.length])).toEqual([[1, 80000], [2, 80000], [3, 80000]])
  }, 15000)

  it('says why a recording was not kept, its checks behind the glass’s info control, and moves to the next sentence', async () => {
    microphone.queue = ['silence']
    enrol([])
    await recordOnce()
    expect(await screen.findByText('Too little speech was heard: read the whole sentence')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'In the morning we drink hot coffee, and then we set out on our way.' })).toBeTruthy()
    expect(await about('The recording’s checks')).toContain('Speech heard: 0.8 seconds of speech, 31 dB above the room’s noise; at least 2 needed')
  })

  it('makes room for one more recording when three do not match each other', async () => {
    server.voiceAnswers = [{ status: 'another', threshold: 0.25, kept: 3, pairs: [
      { probe: 2, reference: 1, score: 0.7, accepted: true }, { probe: 3, reference: 1, score: 0.08, accepted: false },
      { probe: 3, reference: 2, score: 0.11, accepted: false }] }]
    const saved: Array<{ saved: VoiceSaved; kept: KeptRecording[] }> = []
    enrol(saved)
    await recordOnce()
    await recordOnce()
    await recordOnce()
    expect(await screen.findByText('They do not all match yet: one more recording', {}, { timeout: 4000 })).toBeTruthy()
    expect(screen.getByText('Place 4, empty')).toBeTruthy()
    expect(screen.getByText('Recordings 1 and 3: 0.080, not above the threshold')).toBeTruthy()
    await recordOnce()
    await waitFor(() => expect(saved.length).toBe(1), { timeout: 5000 })
    expect(server.voiceEnrolments).toEqual([3, 4])
  }, 15000)

  it('verifies with the last sentence, and the result keeps the page’s own recording', async () => {
    server.current = server.add('dana', 'user')
    const outcomes: VoiceOutcome[] = []
    render(<MemoryRouter><SessionProvider>
      <VoiceCapture mode="verify" source="device" method={VOICE_METHOD} onResult={(outcome) => outcomes.push(outcome)}
        onLeave={() => undefined} onEnrol={() => undefined} onAgain={() => undefined} />
    </SessionProvider></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'The numbers seven, four and nine are written on the board.' })).toBeTruthy()
    expect(screen.getByText('Read it aloud')).toBeTruthy()
    await recordOnce()
    await waitFor(() => expect(outcomes.length).toBe(1), { timeout: 3000 })
    expect(server.voiceSent.map((sent) => sent.source)).toEqual(['device'])
    expect(outcomes[0]!.probe.length).toBe(80000)
  })

  it('ends a refused recording on the capture, whose Try again starts it again', async () => {
    microphone.queue = ['silence']
    server.current = server.add('dana', 'user')
    let again = 0
    render(<MemoryRouter><SessionProvider>
      <VoiceCapture mode="identify" source="device" method={VOICE_METHOD} onResult={() => undefined}
        onLeave={() => undefined} onEnrol={() => undefined} onAgain={() => { again += 1 }} />
    </SessionProvider></MemoryRouter>)
    await recordOnce()
    expect(await screen.findByRole('heading', { name: 'This recording cannot be used' })).toBeTruthy()
    expect(screen.getByText('Too little speech was heard: read the whole sentence')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(again).toBe(1)
  })
})

describe('voice verification and identification (H55 to H57), flow 4', () => {
  const MP3 = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 1, 2, 3]) // "ID3", the start of an MP3's tag
  const FLAC = new Uint8Array([0x66, 0x4c, 0x61, 0x43, 0, 0, 0, 0x22]) // "fLaC"
  const WAV = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]) // "RIFF" and "WAVE"
  const choose = (files: File[]) => fireEvent.change(screen.getByTestId('voice-file'), { target: { files } })
  const drag = (type: 'dragEnter' | 'dragLeave' | 'drop', files: File[] = []) =>
    fireEvent[type](window, { dataTransfer: { types: ['Files'], files } })

  async function enrolled(language: Language = 'en') {
    server.voice = { enrolled: true, enrolled_at: '2026-11-11T12:00:00+00:00' }
    server.add('dana', 'user', { language })
    open('/sign-in')
    await signIn('dana', 'dana password 1')
    fireEvent.click(await cardLink(language === 'he' ? 'קול' : 'Voice'))
    await screen.findByText(language === 'he' ? 'נרשם' : 'Enrolled')
  }
  async function from(pill: string, item: string) {
    fireEvent.click(await screen.findByRole('button', { name: pill }))
    fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${item}`) }))
  }

  it('offers the microphone or a recording file from the pill, and opens the microphone only after that choice (H40, H53)', async () => {
    await enrolled()
    fireEvent.click(screen.getByRole('button', { name: 'Verify (1:1)' }))
    const items = (await screen.findAllByRole('menuitem')).map((item) => item.textContent)
    expect(items).toEqual(['MicrophoneOne recording now', 'Recording fileWAV, MP3 or OGG, up to 10 MB'])
    expect(screen.queryByText('No microphone is connected.')).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: /^Microphone/ }))
    expect(await screen.findByText('No microphone is connected.')).toBeTruthy()
    expect(screen.queryByTestId('voice-file')).toBeNull()
    drag('dragEnter')
    expect(screen.queryByText('Drop the recording')).toBeNull() // the microphone's screen takes no file
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('button', { name: 'Verify (1:1)' })).toBeTruthy()
    expect(server.voiceVerifications).toBe(0)
  })

  it('sends a chosen file’s content alone; the result shows both recordings, the similarity and its details', async () => {
    await enrolled()
    await from('Verify (1:1)', 'Recording file')
    expect(await screen.findByRole('heading', { name: 'Choose a recording' })).toBeTruthy()
    choose([new File([MP3], 'my voice note.mp3', { type: 'audio/mpeg' })])
    expect(await screen.findByRole('heading', { name: 'Your voice matches' })).toBeTruthy()
    expect(server.voiceSent).toEqual([{ recording: btoa(String.fromCharCode(...MP3)), source: 'file' }])
    expect(JSON.stringify(server.voiceSent)).not.toContain('note')
    expect(screen.getByRole('button', { name: 'Play new recording' })).toBeTruthy() // no speakers in the tests
    expect(screen.getByRole('button', { name: 'Play enrolled recording 2' })).toBeTruthy()
    await waitFor(() => expect(document.querySelector('.match-count strong')?.textContent).toBe('0.712'))
    expect(screen.getByText('192 features compared')).toBeTruthy()
    const details = await about('About this result')
    expect(details).toContain('Enrolled recording 10.655 above the threshold')
    expect(details).toContain('Source: a recording file, MP3, 44.1 kHz, 2 channels, 12.0 seconds; compared at 16 kHz, one channel.')
    expect(details).toContain('The middle ring compares the two voices feature by feature')
    fireEvent.click(screen.getByRole('button', { name: 'Verify again' }))
    expect(await screen.findByRole('menuitem', { name: /^Microphone/ })).toBeTruthy()
  })

  it('takes one dropped file of up to 10 MB; identification ranks the candidates and keeps other users anonymous', async () => {
    await enrolled()
    await from('Identify (1:N)', 'Recording file')
    drag('dragEnter')
    expect(await screen.findByRole('heading', { name: 'Drop the recording' })).toBeTruthy()
    drag('dragLeave')
    drag('drop', [new File([MP3], 'a.mp3'), new File([MP3], 'b.mp3')])
    expect(await screen.findByText('Use one recording at a time.')).toBeTruthy()
    choose([new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'long.wav')])
    expect(await screen.findByText('The file is larger than 10 MB.')).toBeTruthy()
    expect(server.voiceIdentifications).toBe(0)
    drag('dragEnter')
    drag('drop', [new File([MP3], 'me.mp3')])
    // The new recording rests on the glass, then the gallery is passed over (600 ms), then the result.
    expect(await screen.findByRole('heading', { name: 'A match was found' }, { timeout: 4000 })).toBeTruthy()
    expect(server.voiceSent.map((sent) => sent.source)).toEqual(['file'])
    expect(screen.getByText(/Your enrolment leads/)).toBeTruthy()
    expect(within(screen.getByRole('list', { name: 'Leading candidates, 3 of 3' })).getAllByRole('listitem').map((item) => item.textContent))
      .toEqual(['1Your voice0.749', '2Another user0.188', '3Another user0.041'])
    expect(screen.getByRole('button', { name: 'Play your enrolled recording 3' })).toBeTruthy()
    expect(await about('About this result')).toContain('3 voice enrolments, 9 recordings, in this search.')
  })

  it('keeps a refused file on the capture with its reason, its checks behind the glass’s info control', async () => {
    await enrolled()
    await from('Verify (1:1)', 'Recording file')
    choose([new File([FLAC], 'voice.flac')])
    expect(await screen.findByRole('heading', { name: 'This recording cannot be used' })).toBeTruthy()
    expect(screen.getByText('Only WAV, MP3 and OGG recordings can be used')).toBeTruthy()
    expect(await about('The recording’s checks')).toContain('A WAV, MP3 or OGG recording: only WAV, MP3 and OGG recordings can be used')
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    choose([new File([WAV], 'phone.wav')])
    expect(await screen.findByText('Its sample rate is too low: 16 kHz or more is needed')).toBeTruthy()
    const checks = await about('The recording’s checks')
    expect(checks).toContain('Sample rate: 8 kHz; 16 to 192 kHz needed')
    expect(checks).toContain('A WAV, MP3 or OGG recording: WAV (PCM_16)')
    expect(screen.getByRole('button', { name: 'Choose another recording' })).toBeTruthy()
  })

  it('names another user’s leading voice only anonymously, says why no recording is shown, and reports a tie', () => {
    const { view: _shown, ...unseen } = VOICE_IDENTIFIED
    const shown = (result: VoiceIdentificationResult) => render(<MemoryRouter><SessionProvider>
      <VoiceIdentifyResult result={result} probe={new Int16Array(800)} rate={16000} onAgain={() => undefined} onLeave={() => undefined} />
    </SessionProvider></MemoryRouter>)
    shown({ ...unseen, score: 0.81, enrolments: 6, gallery_size: 18,
      candidates: [0.81, 0.4, 0.3, 0.2, 0.1].map((score, index) => ({ rank: index + 1, own: false, score, accepted: score > 0.25 })) })
    expect(screen.getByRole('heading', { name: 'A match was found' })).toBeTruthy()
    expect(screen.getByText(/Another registered user leads/)).toBeTruthy()
    expect(screen.queryAllByRole('button', { name: /^Play/ })).toHaveLength(0)
    expect(screen.getByText('None of the five is your enrolment, so no recording is shown.')).toBeTruthy()
    cleanup()
    shown({ ...VOICE_IDENTIFIED, tied_leaders: 2 })
    expect(screen.getByText(/2 candidates share the highest similarity/)).toBeTruthy()
    cleanup()
    shown({ ...VOICE_IDENTIFIED, score: 0.2, accepted: false, candidates: [{ rank: 1, own: true, score: 0.2, accepted: false }] })
    expect(screen.getByRole('heading', { name: 'No match was found' })).toBeTruthy()
    expect(screen.getByText(/Nobody is above the threshold/)).toBeTruthy()
  })

  it('words a non-match, and shows the stored enrolment with a playable recording inside a ring of values for each', async () => {
    render(<MemoryRouter><SessionProvider><VoiceVerifyResult result={{ ...VOICE_VERIFIED, score: 0.12, accepted: false }} probe={new Int16Array(800)}
      rate={16000} onAgain={() => undefined} onLeave={() => undefined} /></SessionProvider></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Your voice does not match' })).toBeTruthy()
    cleanup()
    const kept = [1, 2, 3].map((number) => ({ number, recording: '', capturedAt: '', pcm: new Int16Array(1600).fill(1000 * number) }))
    render(<MemoryRouter><SessionProvider><VoiceStored saved={VOICE_SAVED} kept={kept} rate={16000} onDone={() => undefined} /></SessionProvider></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Your voice is enrolled' })).toBeTruthy()
    expect(screen.getByText('3 recordings, 192 features each')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /^Play recording [123]$/ })).toHaveLength(3)
    expect(document.querySelectorAll('.stored-plate .value-ring path')).toHaveLength(3)
    const details = await about('About this enrolment')
    expect(details).toContain('Recordings 1 and 20.712 above the threshold')
    expect(details).toContain('Stored: 3 recordings, each sealed with AES-256-GCM, and 3 embeddings of 192 numbers each.')
  })

  it('speaks Hebrew, right to left', async () => {
    await enrolled('he')
    fireEvent.click(screen.getByRole('button', { name: 'אימות (1:1)' }))
    expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual(['מיקרופוןהקלטה אחת עכשיו', 'קובץ הקלטהWAV, MP3 או OGG, עד 10 MB'])
    expect(appDirection()).toBe('rtl')
  })
})

describe('the combined test (H60), flow 5', () => {
  const VOICE = { enrolled: true, enrolled_at: '2026-11-11T12:00:00+00:00' }
  const SCAN: FusionEvent[] = [{ type: 'place', capture: 1, maximum: 12 }, { type: 'captured', image: 'AAAA', checks: [] }]
  beforeEach(() => {
    microphone.present = true
    microphone.queue = []
  })
  afterEach(() => {
    microphone.present = false
  })

  function testHere(language: Language = 'en') {
    server.current = server.add('dana', 'user', { language })
    render(<MemoryRouter><SessionProvider><Fusion /></SessionProvider></MemoryRouter>)
  }
  async function record() {
    const button = await screen.findByRole('button', { name: 'Record' }) as HTMLButtonElement
    await waitFor(() => expect(button.disabled).toBe(false), { timeout: 3000 })
    fireEvent.click(button)
  }

  it('is a tile on the home screen', async () => {
    server.add('dana', 'user')
    open('/sign-in')
    await signIn('dana', 'dana password 1')
    fireEvent.click(await screen.findByRole('link', { name: /^Combined test/ }))
    expect(await screen.findByRole('heading', { name: 'Not ready yet' })).toBeTruthy()
    expect(screen.getByText('To start, enrol a finger and also your face or your voice.')).toBeTruthy()
  })

  it('draws each part’s points as its arc, and asks for a finger and one more part first', async () => {
    server.fingers = [7]
    testHere()
    expect(await screen.findByRole('heading', { name: 'Not ready yet' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'The test’s points: Fingerprint 55; Face 25, not enrolled; Voice 20, not enrolled' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Enrol your face' }) && screen.getByRole('button', { name: 'Enrol your voice' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Verify/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'How the combined test works' }))
    expect(await screen.findByText(/^The test passes above 75 points: your samples are then at least 1,000 times/)).toBeTruthy()
  })

  it('reads its rules from the version in use (H64)', async () => {
    server.fingers = [7]
    server.fusionMethod = { ...FUSION_METHOD, policy: { ...FUSION_METHOD.policy, id: 2, weights: { fingerprint: 70, face: 15, voice: 15 }, threshold: 78 } }
    testHere()
    expect(await screen.findByRole('img', { name: 'The test’s points: Fingerprint 70; Face 15, not enrolled; Voice 15, not enrolled' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'How the combined test works' }))
    // 10 ** 3.36 is 2,291: "at least" rounds it down.
    expect(await screen.findByText(/^The test passes above 78 points: your samples are then at least 2,200 times/)).toBeTruthy()
    expect(screen.getByText(/the fingerprint up to 70, the face up to 15, the voice up to 15/)).toBeTruthy()
  })

  it('takes the voice, scans the chosen finger, and adds each part’s points up to the score', async () => {
    server.fingers = [2, 7]
    server.voice = VOICE
    server.fusion = [...SCAN, { type: 'comparing' }, { type: 'saving' }, STOPPED]
    testHere()
    expect(await screen.findByText('Fingerprint and voice in one test, with one score out of 100.')).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Verify (1:1): choose a finger' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Left index/ }))
    await record()
    expect(await screen.findByRole('heading', { name: 'Identity not confirmed' }, { timeout: 8000 })).toBeTruthy()
    expect(server.fusions).toHaveLength(1)
    const [sent] = server.fusions
    expect(sent!.mode).toBe('verify')
    expect(sent!.finger).toBe(7)
    expect(sent!.samples.voice?.recording.startsWith('UklGR')).toBe(true) // the WAV the page made
    expect(sent!.samples.face).toBeUndefined()
    expect(screen.getByText('To confirm your identity, your samples need more than 75 points together.')).toBeTruthy()
    expect(screen.getByText('Stopped')).toBeTruthy()
    expect(screen.getAllByText('49.4').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'About this result' }))
    expect(await screen.findByText(/70 matching points: on its own a match \(needs more than 57\)/)).toBeTruthy()
    expect(screen.getByText(/similarity 0\.200: on its own not a match \(needs more than 0\.25\)/)).toBeTruthy()
    expect(screen.getByText('Not enrolled: counts as 12.5 of 25, neither for nor against')).toBeTruthy()
    expect(screen.getByText(/^The fingerprint alone would have matched/)).toBeTruthy()
  }, 15000)

  it('records again when the page refuses the recording, and goes back to it when the server does', async () => {
    server.fingers = [7]
    server.voice = VOICE
    server.fusion = [{ type: 'sample_rejected', modality: 'voice', checks: [] }]
    testHere()
    fireEvent.click(await screen.findByRole('button', { name: /^Verify/ }))
    microphone.queue = ['silence']
    await record()
    expect(await screen.findByRole('heading', { name: 'This recording cannot be used' })).toBeTruthy()
    expect(server.fusions).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Record again' }))
    await record()
    expect(await screen.findByText('The server could not use the recording. Record it again.', {}, { timeout: 8000 })).toBeTruthy()
    expect(server.fusions).toHaveLength(1)
    expect(await screen.findByRole('button', { name: 'Record' })).toBeTruthy()
  }, 15000)

  it('finds the user among the people searched, others without a name (H18)', async () => {
    server.fingers = [7]
    server.voice = VOICE
    server.fusion = [...SCAN, { type: 'searching' }, { type: 'saving' }, FOUND]
    testHere()
    fireEvent.click(await screen.findByRole('button', { name: /^Identify/ }))
    await record()
    expect(await screen.findByRole('heading', { name: 'Found: you' }, { timeout: 8000 })).toBeTruthy()
    expect(server.fusions[0]!.finger).toBeNull()
    expect(screen.getByText('Your account is the best match among the 2 people searched.')).toBeTruthy()
    expect(screen.getByText('You · left index')).toBeTruthy()
    expect(screen.getByText('Another registered user')).toBeTruthy()
  }, 15000)

  it('speaks Hebrew', async () => {
    server.fingers = [7]
    server.voice = VOICE
    testHere('he')
    expect(await screen.findByRole('heading', { name: 'מוכנה' })).toBeTruthy()
    expect(screen.getByText('טביעת אצבע וקול בבדיקה אחת, עם ציון אחד מתוך 100.')).toBeTruthy()
    expect(screen.getByRole('button', { name: /^אימות/ })).toBeTruthy()
  })
})

describe('the local server the client starts (H67)', () => {
  it('says that the system is starting, and shows the sign-in once it answers', async () => {
    server.serverState = { phase: 'starting', managed: true }
    open('/sign-in')
    expect(await screen.findByRole('heading', { name: 'Starting the system' })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('It takes a few seconds.')
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()
    act(() => server.emitServer({ phase: 'ready', managed: true }))
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Starting the system' })).toBeNull()
  })

  it('says why a start failed, keeps the server’s lines behind the details, and starts again', async () => {
    server.serverState = {
      phase: 'failed', managed: true, failure: 'exited', port: 55433,
      lines: ['not started: another server runs on this PC, or is still stopping', 'The server ended with exit code 1.'],
      log: 'C:/system/local/logs/server-20261204-170512.log',
    }
    open('/register')
    expect(await screen.findByRole('heading', { name: 'The system didn’t start' })).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe('It stopped while starting.')
    expect(screen.queryByText('another server runs', { exact: false })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    const details = await screen.findByRole('dialog', { name: 'Details' })
    expect(details.textContent).toContain('The server ended with exit code 1.')
    expect(details.textContent).toContain('server-20261204-170512.log')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(server.serverStarts).toBe(1)
    act(() => server.emitServer({ phase: 'starting', managed: true }))
    expect(await screen.findByRole('heading', { name: 'Starting the system' })).toBeTruthy()
    act(() => server.emitServer({ phase: 'ready', managed: true }))
    expect(await screen.findByRole('heading', { name: 'Create an account' })).toBeTruthy()
  })

  it('names the setup command when the system is not set up, and the port another program holds', async () => {
    server.serverState = { phase: 'failed', managed: true, failure: 'not_set_up', port: 55433 }
    open('/sign-in')
    expect(await screen.findByText('It isn’t set up on this computer yet.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    expect((await screen.findByRole('dialog', { name: 'Details' })).textContent).toContain('python -m mbs setup')
    act(() => server.emitServer({ phase: 'failed', managed: true, failure: 'port_taken', port: 55433 }))
    expect(await screen.findByText('Another program is using port 55433, which the system needs.')).toBeTruthy()
    act(() => server.emitServer({ phase: 'ready', managed: true }))
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy()
  })
})
