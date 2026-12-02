// The combined test's samples (H60) in Light Table 3, flow 5 (H22, 2026-12-02), as the capture screens of flows 2 to 4
// are: a column that says in a few words what happens now, beside one glass that grows from the page's plate and passes
// from device to device: the camera's, the microphone's, then the scanner's (FUSION_GLASS). Under the glass a tray keeps
// what has been taken, a place per modality of the test; it stays where it is while the devices change. A face or a
// voice is checked at once by its own route; once it passes it rests on the glass, flies to its place in the tray, and
// the next device follows. The scan comes last: the server checks the samples again, compares, fuses and saves the
// whole test in that one request (H60). A refused sample dims on the glass with its reason in the column and its checks
// behind the glass's info control; it makes no attempt.
import { motion } from 'motion/react'
import { useEffect, useEffectEvent, useRef, useState, ViewTransition, type ReactNode } from 'react'
import type {
  Check, FaceCheck, FaceCheckResult, FaceMethod, FusionEvent, FusionModality, FusionResult, VoiceCheck, VoiceCheckResult,
  VoiceMethod,
} from '../../../shared/bridge'
import { Passing, PASS } from '../embedding/Gallery'
import { CameraGlass, CameraMenu } from '../face/CameraGlass'
import type { CameraControl, LiveGuide, TakenBox } from '../face/CameraView'
import { FaceChecks, refusalOf as faceRefusal } from '../face/checks'
import { useCameras } from '../face/useCameras'
import { PRINT_SIDE, Quality, qualityOf, ScanHead, ScanLayout, ScanPlate } from '../fingerprint/Scan'
import { InfoTip } from '../motion/parts'
import { EASE, instant, ms, tween, useReduced } from '../motion/time'
import { errorText } from '../texts'
import { useSession } from '../session'
import { Notice } from '../ui/Notice'
import { Plate } from '../ui/Plate'
import { VoiceChecks, refusalOf as voiceRefusal } from '../voice/checks'
import { MicrophoneGlass, MicrophoneMenu, type MicrophoneControl, type MicrophoneGuide } from '../voice/MicrophoneGlass'
import { useMicrophones } from '../voice/useMicrophones'
import { VoicePlate } from '../voice/VoicePlate'
import { FUSION_GLASS, FUSION_TRAY, keptName, ORDER, sampleName } from './shared'

/** What the test has taken so far: the face as SFace sees it, the recording with its samples, the scanner's capture. */
export interface Taken {
  face?: { image: string; aligned: string; captured_at: string }
  voice?: { recording: string; pcm: Int16Array; captured_at: string }
  print?: string
}

const LAND = 640 // a sample passed rests on the glass, then flies to its place
const FLY = 420 // the flight to the tray
const NEXT = 220 // the tray holds it a moment; then the next device
const DEVELOPED = 520 // the print has developed on the glass

/** What every step knows: the test, where it stands among the steps, and what has been taken. */
export interface StepProps {
  mode: 'verify' | 'identify'
  finger: number | null
  inTest: FusionModality[]
  steps: string[]
  current: number
  taken: Taken
  onLeave(): void
}

function useHead(mode: StepProps['mode'], finger: number | null) {
  const { t } = useSession()
  const fu = t.fusion
  const name = finger === null ? '' : t.fingerprint.fingers[finger] ?? ''
  return { eyebrow: finger === null ? fu.modes[mode] : `${fu.modes[mode]} · ${name}`, fingerName: name }
}

/** The tray: a place per modality of the test, in the order their points add up; each sample taken lies in its place. */
export function Tray({ inTest, taken, arriving, rate }: { inTest: FusionModality[]; taken: Taken; arriving: FusionModality | null; rate: number }) {
  const { t } = useSession()
  const fu = t.fusion
  const reduced = useReduced()
  const sampleOf = (modality: FusionModality): ReactNode => {
    if (modality === 'face' && taken.face) return <img className="face-plate" src={`data:image/png;base64,${taken.face.aligned}`} alt="" />
    if (modality === 'voice' && taken.voice) return <VoicePlate pcm={taken.voice.pcm} rate={rate} label="" small />
    if (modality === 'fingerprint' && taken.print) return <Plate image={taken.print} size={96} fill />
    return null
  }
  return (
    <ViewTransition name={FUSION_TRAY} share="vt-plate" enter="vt-fade" exit="vt-fade" default="none">
      <ol className="fusion-tray" aria-label={fu.tray.label}>
        {ORDER.filter((modality) => inTest.includes(modality)).map((modality) => {
          const sample = sampleOf(modality)
          return (
            <li key={modality} className="fusion-tray__slot" data-state={sample === null ? 'empty' : 'kept'} data-modality={modality}>
              <span className="fusion-tray__place">
                {sample !== null && (
                  <ViewTransition name={sampleName(modality)} share="vt-plate" default="none">
                    <motion.span className="fusion-tray__sample" {...(arriving === modality ? { layoutId: keptName(modality) } : {})}
                      transition={reduced ? instant : tween(FLY, EASE.inOut)}>
                      {sample}
                    </motion.span>
                  </ViewTransition>
                )}
              </span>
              <span className="fusion-tray__name">{t.modalities[modality]}</span>
              <span className="visually-hidden">{sample === null ? fu.tray.waiting : fu.tray.taken}</span>
            </li>
          )
        })}
      </ol>
    </ViewTransition>
  )
}

// A sample passed rests on the glass a moment, then flies to the tray (its place takes it in the same render), and the
// next device follows once it has landed.
function useLanding<T>(onTaken: (sample: T) => void, onNext: () => void) {
  const reduced = useReduced()
  const [landing, setLanding] = useState<T | null>(null)
  const [kept, setKept] = useState(false)
  const take = useEffectEvent((sample: T) => onTaken(sample))
  const next = useEffectEvent(() => onNext())
  useEffect(() => {
    if (landing === null) return
    if (!kept) {
      const timer = window.setTimeout(() => {
        take(landing)
        setKept(true)
      }, ms(reduced ? 200 : LAND))
      return () => window.clearTimeout(timer)
    }
    const timer = window.setTimeout(next, ms(reduced ? 160 : FLY + NEXT))
    return () => window.clearTimeout(timer)
  }, [landing, kept, reduced])
  return { landing, kept, land: setLanding }
}

/** The face: one image from the camera, checked at once (H48's checks); the camera starts with the test (H40). */
export function FaceStep({ method, refusedBefore, onTaken, onNext, ...head }: StepProps & {
  method: FaceMethod
  /** Why the server refused the earlier image at the end of the test, if it did. */
  refusedBefore: string
  onTaken(sample: NonNullable<Taken['face']>): void
  onNext(): void
}) {
  const { call, t } = useSession()
  const fu = t.fusion
  const f = t.face
  const c = f.capture
  const reduced = useReduced()
  const { eyebrow } = useHead(head.mode, head.finger)
  const choice = useCameras()
  const control = useRef<CameraControl>(null)
  const takeButton = useRef<HTMLButtonElement>(null)
  const [guide, setGuide] = useState<LiveGuide | 'problem'>(null)
  const [phase, setPhase] = useState<'live' | 'checking' | 'refused' | 'failed'>('live')
  const [frozen, setFrozen] = useState<string | null>(null)
  const [box, setBox] = useState<TakenBox | null>(null)
  const [checks, setChecks] = useState<FaceCheck[]>([])
  const [problem, setProblem] = useState('')
  const { landing, kept, land } = useLanding(onTaken, onNext)

  useEffect(() => {
    takeButton.current?.focus({ preventScroll: true })
  }, [])

  async function check(image: string, capturedAt: string, taken: TakenBox | undefined) {
    setFrozen(image)
    setBox(taken ?? null)
    setPhase('checking')
    setProblem('')
    const answer = await call<FaceCheckResult>('checkFace', { image })
    if (!answer.ok) {
      setPhase('failed')
      setProblem(fu.errors[answer.error] ?? f.errors[answer.error] ?? errorText(answer, t))
    } else if (!answer.data.passed || answer.data.aligned === null) {
      setChecks(answer.data.checks)
      setPhase('refused')
    } else land({ image, aligned: answer.data.aligned, captured_at: capturedAt })
  }

  const again = () => {
    setPhase('live')
    setFrozen(null)
    setChecks([])
  }
  const passed = landing !== null
  const title = passed ? fu.face.kept
    : phase === 'checking' ? fu.face.checking
    : phase === 'refused' ? c.refused
    : phase === 'failed' ? fu.stopped
    : guide === 'problem' ? c.noCamera
    : guide === null ? c.opening
    : f.guideTitle[guide] ?? ''
  const line = phase === 'refused' ? faceRefusal(checks, t) : refusedBefore || (phase === 'live' && guide !== 'problem' ? fu.face.line : undefined)

  return (
    <ScanLayout className="fusion-step" column={
      <>
        <ScanHead eyebrow={eyebrow} steps={head.steps} label={fu.stepsLabel} current={head.current}
          reached={(index) => index < head.current} title={title} line={passed ? undefined : line} />
        {problem && <Notice tone="alert" role="alert">{problem}</Notice>}
        <div className="flow__actions">
          {phase === 'refused' || phase === 'failed' ? (
            <button type="button" className="primary" onClick={again}>{fu.face.again}</button>
          ) : (
            <button ref={takeButton} type="button" className="primary" disabled={phase !== 'live' || passed || guide !== 'ready'}
              onClick={() => control.current?.take()}>{c.take}</button>
          )}
          <button type="button" className="quiet" disabled={passed} onClick={head.onLeave}>{fu.cancel}</button>
          <CameraMenu choice={choice} />
        </div>
      </>
    } stage={
      <div className="fusion-stage">
        <div className="fusion-stage__glass">
          <CameraGlass name={FUSION_GLASS} choice={choice} busy={phase !== 'live' || passed} minimumWidth={method.width_minimum}
            control={control} onGuide={setGuide} state={phase === 'refused' ? 'refused' : phase === 'checking' ? 'checking' : 'live'}
            frozen={phase === 'live' && !passed ? null : frozen}
            overlay={landing !== null && !kept ? <KeptFace aligned={landing.aligned} box={box} reduced={reduced} /> : null}
            onTaken={(image, at, taken) => void check(image, at, taken)} />
          {phase === 'refused' && checks.length > 0 && (
            <InfoTip label={c.checks} align="end" className="scan-plate__info"><FaceChecks checks={checks} /></InfoTip>
          )}
        </div>
        <Tray inTest={head.inTest} taken={head.taken} arriving={kept ? 'face' : null} rate={16000} />
      </div>
    } />
  )
}

// The face as SFace sees it, where it lay in the picture; it shares its layout with its place in the tray, so it flies.
function KeptFace({ aligned, box, reduced }: { aligned: string; box: TakenBox | null; reduced: boolean }) {
  const side = box ? Math.max(box.width, box.height * 9 / 16) : 0.3
  const style = box
    ? { left: `${(box.x + box.width / 2) * 100}%`, top: `${(box.y + box.height / 2) * 100}%`, width: `${side * 100}%` }
    : { left: '50%', top: '50%', width: '30%' }
  return (
    <motion.div className="glass-landing glass-landing--kept" layoutId={keptName('face')} style={style}
      transition={reduced ? instant : tween(FLY, EASE.inOut)}
      initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }}>
      <img className="face-plate" src={`data:image/png;base64,${aligned}`} alt="" />
    </motion.div>
  )
}

/** The voice: one recording of the sentence, checked at once (H54's checks); the microphone starts with the test. */
export function VoiceStep({ method, refusedBefore, onTaken, onNext, ...head }: StepProps & {
  method: VoiceMethod
  refusedBefore: string
  onTaken(sample: NonNullable<Taken['voice']>): void
  onNext(): void
}) {
  const { call, t } = useSession()
  const fu = t.fusion
  const v = t.voice
  const c = v.capture
  const reduced = useReduced()
  const { eyebrow } = useHead(head.mode, head.finger)
  const choice = useMicrophones()
  const control = useRef<MicrophoneControl>(null)
  const recordButton = useRef<HTMLButtonElement>(null)
  const [guide, setGuide] = useState<MicrophoneGuide>('opening')
  const [phase, setPhase] = useState<'live' | 'checking' | 'refused' | 'failed'>('live')
  const [held, setHeld] = useState<Int16Array | null>(null)
  const [checks, setChecks] = useState<VoiceCheck[]>([])
  const [problem, setProblem] = useState('')
  const { landing, kept, land } = useLanding(onTaken, onNext)
  const sentence = v.sentences[v.sentences.length - 1] ?? ''

  useEffect(() => {
    recordButton.current?.focus({ preventScroll: true })
  }, [])

  async function check(recording: string, capturedAt: string, pcm: Int16Array) {
    setHeld(pcm)
    setPhase('checking')
    setProblem('')
    const answer = await call<VoiceCheckResult>('checkVoice', { recording })
    if (!answer.ok) {
      setPhase('failed')
      setProblem(fu.errors[answer.error] ?? v.errors[answer.error] ?? errorText(answer, t))
    } else if (!answer.data.passed) {
      setChecks(answer.data.checks)
      setPhase('refused')
    } else land({ recording, pcm, captured_at: capturedAt })
  }

  const again = () => {
    setPhase('live')
    setHeld(null)
    setChecks([])
  }
  const passed = landing !== null
  const reading = phase === 'live' && !passed && (guide === 'ready' || guide === 'recording')
  const title = passed ? fu.voice.kept
    : phase === 'checking' ? fu.voice.checking
    : phase === 'refused' ? c.refused
    : phase === 'failed' ? fu.stopped
    : guide === 'problem' ? c.noMicrophone
    : guide === 'opening' ? c.opening
    : sentence
  const line = phase === 'refused' ? voiceRefusal(checks, t)
    : refusedBefore || (reading ? (guide === 'recording' ? c.readNow : c.readLine) : undefined)

  return (
    <ScanLayout className="fusion-step" column={
      <>
        <ScanHead eyebrow={eyebrow} steps={head.steps} label={fu.stepsLabel} current={head.current} quote={reading}
          reached={(index) => index < head.current} title={title} line={passed ? undefined : line} />
        {problem && <Notice tone="alert" role="alert">{problem}</Notice>}
        <div className="flow__actions">
          {phase === 'refused' || phase === 'failed' ? (
            <button type="button" className="primary" onClick={again}>{fu.voice.again}</button>
          ) : (
            <button ref={recordButton} type="button" className="primary" disabled={phase !== 'live' || passed || guide !== 'ready'}
              onClick={() => control.current?.record()}>{c.record}</button>
          )}
          <button type="button" className="quiet" disabled={passed || guide === 'recording'} onClick={head.onLeave}>{fu.cancel}</button>
          <MicrophoneMenu choice={choice} disabled={phase !== 'live' || passed || guide === 'recording'} />
        </div>
      </>
    } stage={
      <div className="fusion-stage">
        <div className="fusion-stage__glass">
          <MicrophoneGlass name={FUSION_GLASS} choice={choice} rate={method.sample_rate} seconds={method.recording_seconds}
            busy={phase !== 'live' || passed} control={control} onGuide={setGuide} held={phase === 'live' && !passed ? null : held}
            state={phase === 'refused' ? 'refused' : phase === 'checking' ? 'checking' : 'live'}
            overlay={landing !== null && !kept ? <KeptVoice pcm={landing.pcm} rate={method.sample_rate} reduced={reduced} /> : null}
            onRecorded={(recorded) => void check(recorded.recording, recorded.capturedAt, recorded.pcm)} />
          {phase === 'refused' && checks.length > 0 && (
            <InfoTip label={c.checks} align="end" className="scan-plate__info"><VoiceChecks checks={checks} /></InfoTip>
          )}
        </div>
        <Tray inTest={head.inTest} taken={head.taken} arriving={kept ? 'voice' : null} rate={method.sample_rate} />
      </div>
    } />
  )
}

function KeptVoice({ pcm, rate, reduced }: { pcm: Int16Array; rate: number; reduced: boolean }) {
  return (
    <motion.div className="voice-landing voice-landing--kept" layoutId={keptName('voice')} aria-hidden="true"
      transition={reduced ? instant : tween(FLY, EASE.inOut)}
      initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}>
      <VoicePlate pcm={pcm} rate={rate} label="" />
    </motion.div>
  )
}

type ScanPhase = 'starting' | 'place' | 'checking' | 'lift' | 'comparing' | 'searching' | 'saving' | 'passing' | 'failed'

/** The scan, last: one streamed request that takes the print, checks the samples again, compares, fuses and saves. */
export function ScanStep({ rate, onTaken, onResult, onSampleRefused, onAgain, ...head }: StepProps & {
  rate: number
  onTaken(print: string): void
  onResult(result: FusionResult): void
  onSampleRefused(modality: 'face' | 'voice', checks: Check[]): void
  onAgain(): void
}) {
  const { call, t } = useSession()
  const fu = t.fusion
  const reduced = useReduced()
  const { eyebrow, fingerName } = useHead(head.mode, head.finger)
  const [phase, setPhase] = useState<ScanPhase>('starting')
  const [image, setImage] = useState<string | null>(null)
  const [checks, setChecks] = useState<Check[]>([])
  const [refusal, setRefusal] = useState('')
  const [minimum, setMinimum] = useState(35)
  const [people, setPeople] = useState(0)
  const [failure, setFailure] = useState('')
  const [answer, setAnswer] = useState<FusionResult | null>(null)
  const [lifting, setLifting] = useState(false)
  const [kept, setKept] = useState(false)
  const runId = useRef('')
  const refused = refusal !== ''
  const taken = useEffectEvent((print: string) => onTaken(print))
  const result = useEffectEvent((answered: FusionResult) => onResult(answered))
  const sampleRefused = useEffectEvent((modality: 'face' | 'voice', refusedChecks: Check[]) => onSampleRefused(modality, refusedChecks))

  useEffect(() => {
    const id = crypto.randomUUID()
    runId.current = id
    let active = true
    let finished = false
    let started = false
    const stop = window.mbs.onFusion(id, (event: FusionEvent) => {
      if (!active || finished) return
      switch (event.type) {
        case 'started':
          setMinimum(event.quality_minimum)
          setPeople(event.people ?? 0)
          break
        case 'place':
        case 'checking':
        case 'lift':
        case 'comparing':
        case 'searching':
        case 'saving':
          setPhase(event.type)
          break
        case 'rejected':
          setImage(event.image)
          setChecks(event.checks)
          setRefusal(t.fingerprint.rejected(event.score, event.minimum))
          break
        case 'captured':
          setImage(event.image)
          setChecks(event.checks)
          setRefusal('')
          break
        case 'sample_rejected':
          finished = true
          sampleRefused(event.modality as 'face' | 'voice', event.checks)
          break
        case 'verified':
        case 'identified':
          finished = true
          setAnswer(event)
          break
        case 'failed':
          finished = true
          setPhase('failed')
          setFailure(fu.errors[event.error] ?? t.fingerprint.errors[event.error] ?? t.errors[event.error] ?? t.unexpected)
          break
      }
    })
    // As fingerprint verification: React's development check mounts the effect twice; the scan starts after it (H35).
    queueMicrotask(() => {
      if (!active) return
      started = true
      void window.mbs.fuse(head.mode, id, head.mode === 'verify' ? head.finger : null, samplesOf(head.taken)).then((answered) => {
        if (!active || finished || answered.ok) return
        finished = true
        setPhase('failed')
        setFailure(fu.errors[answered.error] ?? errorText(answered, t))
        if (answered.status === 401) void call('me')
      })
    })
    return () => {
      active = false
      stop()
      if (started && !finished) window.mbs.cancelFusion(id)
    }
    // One scan for this step: a language or theme update must not start another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The print develops on the glass, then flies to its place in the tray while the server compares.
  const captured = image !== null && !refused
  useEffect(() => {
    if (!captured || kept) return
    const lift = window.setTimeout(() => setLifting(true), ms(reduced ? 0 : DEVELOPED))
    const keep = window.setTimeout(() => {
      taken(image)
      setLifting(false)
      setKept(true)
    }, ms(reduced ? 200 : LAND + 60))
    return () => {
      window.clearTimeout(lift)
      window.clearTimeout(keep)
    }
  }, [captured, kept, image, reduced])

  // The answer goes on once the print is in the tray and, in 1:N, once the gallery has been passed over (H18).
  useEffect(() => {
    if (answer === null || !kept) return
    if (answer.mode === 'identify' && !reduced && phase !== 'passing') {
      const pass = window.setTimeout(() => setPhase('passing'), ms(FLY))
      return () => window.clearTimeout(pass)
    }
    const timer = window.setTimeout(() => result(answer), ms(phase === 'passing' ? PASS + 160 : reduced ? 120 : FLY + 120))
    return () => window.clearTimeout(timer)
  }, [answer, kept, phase, reduced])

  const failed = phase === 'failed'
  const title = failed ? fu.stopped
    : refused ? fu.scan.refused
    : phase === 'starting' || phase === 'place' ? (head.mode === 'verify' ? fu.scan.place(fingerName) : fu.scan.placeAny)
    : phase === 'checking' ? fu.scan.checking
    : phase === 'lift' ? fu.scan.lift
    : phase === 'saving' ? fu.scan.saving
    : head.mode === 'verify' ? fu.scan.comparing : fu.scan.searching(people)
  const line = failed ? undefined : refused ? refusal : phase === 'starting' || phase === 'place' ? fu.scan.line : undefined
  const latent = kept || lifting

  return (
    <ScanLayout className="fusion-step" column={
      <>
        <ScanHead eyebrow={eyebrow} steps={head.steps} label={fu.stepsLabel} current={failed ? -1 : head.current}
          reached={(index) => index < head.current} title={title} line={line} />
        <Quality score={qualityOf(checks)} minimum={minimum} />
        {failed && <Notice tone="alert" role="alert">{failure}</Notice>}
        <div className="flow__actions">
          {failed ? (
            <>
              <button type="button" className="primary" onClick={onAgain}>{fu.startAgain}</button>
              <button type="button" className="quiet" onClick={head.onLeave}>{fu.back}</button>
            </>
          ) : (
            <button type="button" className="quiet" disabled={phase === 'saving' || answer !== null} onClick={() => {
              if (runId.current) window.mbs.cancelFusion(runId.current)
              head.onLeave()
            }}>{fu.cancel}</button>
          )}
        </div>
      </>
    } stage={
      <div className={phase === 'passing' ? 'fusion-stage is-passing' : 'fusion-stage'}>
        <motion.div layout transition={reduced ? instant : tween(FLY, EASE.inOut)} className={latent ? 'fusion-stage__glass is-latent' : 'fusion-stage__glass'}>
          <ScanPlate image={image} refused={refused} sensing={phase === 'place' || phase === 'lift'} develop={!reduced} checks={checks}
            shared={false} name={FUSION_GLASS}>
            {lifting && image !== null && (
              <motion.div className="scan-landing" layoutId={keptName('fingerprint')} transition={reduced ? instant : tween(FLY, EASE.inOut)}>
                <Plate image={image} size={PRINT_SIDE} fill />
              </motion.div>
            )}
          </ScanPlate>
        </motion.div>
        {phase === 'passing' && answer !== null && <Passing enrolments={answer.people ?? people} />}
        <Tray inTest={head.inTest} taken={head.taken} arriving={kept ? 'fingerprint' : null} rate={rate} />
      </div>
    } />
  )
}

/** The samples the scan's request carries: the face's image and the voice's recording, with when they were taken. */
function samplesOf(taken: Taken) {
  return {
    ...(taken.face ? { face: { image: taken.face.image, captured_at: taken.face.captured_at } } : {}),
    ...(taken.voice ? { voice: { recording: taken.voice.recording, captured_at: taken.voice.captured_at } } : {}),
  }
}

