// The face's capture for verification (H49) and identification (H50) in Light Table 3, flow 4 (H22, 2026-12-01), as the
// fingerprint's scan is (flow 2): the column says in a few words what happens now, and the stage is the glass. From the
// camera, the glass is the live view, the face the camera's guidance is about drawn over it, and the image is taken from
// the column's pill; from a file (H27, H51, H53), the glass is a plate to drop it on. One image is sent; a refused one
// dims on the glass with its reason in the column and its checks behind the glass's info control, and makes no attempt.
// The new face, as SFace sees it, rests on the glass a moment, then flies to the result (FACE_CAPTURE); identification
// first passes over the gallery's anonymous plates (H50, H18).
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useEffectEvent, useRef, useState, ViewTransition, type ReactNode } from 'react'
import type {
  FaceCheck,
  FaceIdentificationAnswer,
  FaceIdentificationResult,
  FaceMethod,
  FaceSource,
  FaceVerificationAnswer,
  FaceVerificationResult,
} from '../../../shared/bridge'
import { ScanHead, ScanLayout } from '../fingerprint/Scan'
import { InfoTip } from '../motion/parts'
import { D, ms, spring, tween, useReduced } from '../motion/time'
import { errorText } from '../texts'
import { useSession } from '../session'
import { Notice } from '../ui/Notice'
import { CameraGlass, CameraMenu, FACE_GLASS } from './CameraGlass'
import type { CameraControl, LiveGuide, TakenBox } from './CameraView'
import { FaceChecks, refusalOf } from './checks'
import { useCameras } from './useCameras'

/** The new face, from the glass to the result's first plate. */
export const FACE_CAPTURE = 'face-capture'
export const FILE_BYTES = 10 * 1024 * 1024 // H27
export type FaceMode = 'verify' | 'identify'
export type FaceAnswer = FaceVerificationResult | FaceIdentificationResult

const LAND = 320 // the new face rests on the glass before it flies on
const PASS = 600 // identification's pass over the gallery (H50)
const PLATES = 30

type Phase = 'ready' | 'checking' | 'landing' | 'passing' | 'refused' | 'failed'
interface Sent { phase: Phase; checks: FaceCheck[]; error: string; code: string; answer: FaceAnswer | null }
const READY: Sent = { phase: 'ready', checks: [], error: '', code: '', answer: null }

// One image sent and what came of it; the answer goes on once the new face has rested on the glass (and, in 1:N, once the
// gallery has been passed over).
function useSend(mode: FaceMode, onResult: (answer: FaceAnswer) => void) {
  const { call, t } = useSession()
  const f = t.face
  const reduced = useReduced()
  const [sent, setSent] = useState<Sent>(READY)
  const done = useEffectEvent((answer: FaceAnswer) => onResult(answer))

  async function send(image: string, source: FaceSource) {
    setSent({ ...READY, phase: 'checking' })
    const answer = await call<FaceVerificationAnswer | FaceIdentificationAnswer>(mode === 'verify' ? 'verifyFace' : 'identifyFace',
      { image, source })
    if (!answer.ok) {
      const errors = mode === 'identify' ? { ...f.errors, ...f.identify.errors } : f.errors
      setSent({ ...READY, phase: 'failed', code: answer.error, error: errors[answer.error] ?? errorText(answer, t) })
    } else if (answer.data.status === 'rejected') setSent({ ...READY, phase: 'refused', checks: answer.data.checks })
    else setSent({ ...READY, phase: 'landing', answer: answer.data })
  }

  useEffect(() => {
    const answer = sent.answer
    if (answer === null || (sent.phase !== 'landing' && sent.phase !== 'passing')) return
    const passes = mode === 'identify' && !reduced && sent.phase === 'landing'
    const timer = window.setTimeout(() => {
      if (passes) setSent((now) => ({ ...now, phase: 'passing' }))
      else done(answer)
    }, ms(sent.phase === 'passing' ? PASS + 160 : LAND))
    return () => window.clearTimeout(timer)
  }, [sent, mode, reduced])

  return { sent, send }
}

/** The new face on the glass, where it lay in the picture, before it flies on. */
function Landing({ image, box }: { image: string; box: TakenBox | null }) {
  const reduced = useReduced()
  const side = box ? Math.max(box.width, box.height * 9 / 16) : 0.34
  const style = box
    ? { left: `${(box.x + box.width / 2) * 100}%`, top: `${(box.y + box.height / 2) * 100}%`, width: `${side * 100}%` }
    : { left: '50%', top: '50%', width: '34%' }
  return (
    <ViewTransition name={FACE_CAPTURE} share="vt-plate" default="none">
      <motion.img className="glass-landing" src={`data:image/png;base64,${image}`} alt="" style={style}
        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1, transition: tween(D.enter) }} />
    </ViewTransition>
  )
}

/** Identification's gallery while it is passed over: a small anonymous plate per enrolment, lit in turn (H18). */
function Passing({ enrolments }: { enrolments: number }) {
  const shown = Math.min(enrolments, PLATES)
  return (
    <motion.div className="face-gallery" aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween(D.enter) }}>
      <div className="gallery">
        {Array.from({ length: shown }, (_, index) => (
          <span key={index} className="gallery__plate is-passing" style={{ ['--at' as string]: `${(index / shown) * PASS}ms` }} />
        ))}
        {enrolments > PLATES && <span className="gallery__more">+{enrolments - PLATES}</span>}
      </div>
    </motion.div>
  )
}

function Column({ mode, title, line, steps, current, actions, problem }: {
  mode: FaceMode
  title: string
  line?: string | undefined
  steps: number
  current: number
  actions: ReactNode
  problem?: string | undefined
}) {
  const { t } = useSession()
  const f = t.face
  const c = f.capture
  const eyebrow = `${mode === 'verify' ? c.verifyEyebrow : c.identifyEyebrow} · ${t.modalities.face}`
  return (
    <>
      <ScanHead eyebrow={eyebrow} steps={mode === 'verify' ? c.verifySteps : c.identifySteps} label={eyebrow}
        current={current} reached={(index) => index < steps} title={title} line={line} />
      {problem && <Notice tone="alert" role="alert">{problem}</Notice>}
      <div className="flow__actions">{actions}</div>
    </>
  )
}

const stepOf = (phase: Phase) => (phase === 'checking' ? 1 : phase === 'landing' || phase === 'passing' ? 2 : 0)

/** What a capture's column offers once it has ended: again, back, or the enrolment H15 offers. */
function Ended({ sent, onAgain, onLeave, onEnrol }: { sent: Sent; onAgain(): void; onLeave(): void; onEnrol(): void }) {
  const { t } = useSession()
  const f = t.face
  if (sent.code === 'not_enrolled')
    return (
      <>
        <button type="button" className="primary" onClick={onEnrol}>{f.verify.enrolNow}</button>
        <button type="button" className="quiet" onClick={onLeave}>{f.back}</button>
      </>
    )
  return (
    <>
      <button type="button" className="primary" onClick={onAgain}>{f.tryAgain}</button>
      <button type="button" className="quiet" onClick={onLeave}>{f.back}</button>
    </>
  )
}

export function FaceCapture(props: {
  mode: FaceMode
  source: FaceSource
  method: FaceMethod
  onResult(answer: FaceAnswer): void
  onLeave(): void
  onEnrol(): void
  onAgain(): void
}) {
  return props.source === 'file' ? <FileCapture {...props} /> : <LiveCapture {...props} />
}

// From the camera (H49, H50): the camera starts only now, after the explicit choice (H40, H53).
function LiveCapture({ mode, method, onResult, onLeave, onEnrol, onAgain }: Parameters<typeof FaceCapture>[0]) {
  const { t } = useSession()
  const f = t.face
  const c = f.capture
  const choice = useCameras()
  const { sent, send } = useSend(mode, onResult)
  const [guide, setGuide] = useState<LiveGuide | 'problem'>(null)
  const [frozen, setFrozen] = useState<string | null>(null)
  const [box, setBox] = useState<TakenBox | null>(null)
  const control = useRef<CameraControl>(null)
  const take = useRef<HTMLButtonElement>(null)
  const phase = sent.phase
  const busy = phase !== 'ready'
  const probe = sent.answer?.view?.probe ?? null

  useEffect(() => {
    take.current?.focus({ preventScroll: true })
  }, [])

  const title = phase === 'checking' ? (mode === 'verify' ? c.comparing : c.searching)
    : phase === 'landing' || phase === 'passing' ? (mode === 'verify' ? c.compared : c.searched)
    : phase === 'refused' ? c.refused
    : phase === 'failed' ? c.stopped
    : guide === 'problem' ? c.noCamera
    : guide === null ? c.opening
    : f.guideTitle[guide] ?? ''
  const line = phase === 'refused' ? refusalOf(sent.checks, t)
    : phase === 'ready' && guide !== 'problem' ? (mode === 'verify' ? c.verifyLine : c.identifyLine) : undefined
  const ended = phase === 'refused' || phase === 'failed'

  return (
    <ScanLayout className="face-capture" column={
      <Column mode={mode} title={title} line={line} steps={stepOf(phase)} current={ended ? -1 : stepOf(phase)}
        problem={phase === 'failed' ? sent.error : undefined} actions={ended ? (
          <Ended sent={sent} onAgain={onAgain} onLeave={onLeave} onEnrol={onEnrol} />
        ) : (
          <>
            <button ref={take} type="button" className="primary" disabled={busy || guide !== 'ready'}
              onClick={() => control.current?.take()}>{c.take}</button>
            <button type="button" className="quiet" disabled={busy} onClick={onLeave}>{f.cancel}</button>
            <CameraMenu choice={choice} />
          </>
        )} />
    } stage={
      <div className={phase === 'passing' ? 'face-stage is-passing' : 'face-stage'}>
        <motion.div layout transition={spring('layout')} className="face-stage__glass">
          <CameraGlass choice={choice} busy={busy} minimumWidth={method.width_minimum} control={control} onGuide={setGuide}
            state={phase === 'refused' ? 'refused' : phase === 'checking' ? 'checking' : 'live'}
            frozen={phase === 'ready' ? null : frozen}
            overlay={probe !== null ? <Landing image={probe} box={box} /> : null}
            onTaken={(image, _at, taken) => {
              setFrozen(image)
              setBox(taken ?? null)
              void send(image, 'device')
            }} />
          {phase === 'refused' && sent.checks.length > 0 && (
            <InfoTip label={c.checks} align="end" className="scan-plate__info"><FaceChecks checks={sent.checks} /></InfoTip>
          )}
        </motion.div>
        <AnimatePresence>
          {phase === 'passing' && sent.answer && 'enrolments' in sent.answer && (
            <Passing key="gallery" enrolments={sent.answer.enrolments} />
          )}
        </AnimatePresence>
      </div>
    } />
  )
}

function base64Of(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

const carriesFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files')

// From an image file (H27, H51, H53): the page checks only its size and sends its content alone, never its name.
function FileCapture({ mode, onResult, onLeave, onEnrol, onAgain }: Parameters<typeof FaceCapture>[0]) {
  const { t } = useSession()
  const f = t.face
  const c = f.capture
  const { sent, send } = useSend(mode, onResult)
  const [dragging, setDragging] = useState(false)
  const [notice, setNotice] = useState('')
  const [preview, setPreview] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const choose = useRef<HTMLButtonElement>(null)
  const phase = sent.phase
  const probe = sent.answer?.view?.probe ?? null

  useEffect(() => {
    choose.current?.focus({ preventScroll: true })
  }, [])
  // The preview is the page's own copy of the file, released when it is replaced or the screen goes.
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview)
  }, [preview])

  async function take(files: File[]) {
    setNotice('')
    const [file] = files
    if (phase !== 'ready' && phase !== 'refused') return
    if (file === undefined) return
    if (files.length > 1) return setNotice(f.files.oneFile)
    if (file.size > FILE_BYTES) return setNotice(f.files.tooLarge)
    let image: string
    try {
      image = await base64Of(file)
    } catch {
      return setNotice(f.files.unreadable)
    }
    setPreview(URL.createObjectURL(file))
    await send(image, 'file')
  }
  const dropped = useEffectEvent((files: File[]) => void take(files))

  // A file dragged over the window marks the plate and is taken when dropped; the browser never opens it.
  useEffect(() => {
    let depth = 0
    const enter = (event: DragEvent) => {
      if (!carriesFiles(event)) return
      event.preventDefault()
      depth += 1
      setDragging(true)
    }
    const over = (event: DragEvent) => {
      if (carriesFiles(event)) event.preventDefault()
    }
    const leave = (event: DragEvent) => {
      if (!carriesFiles(event)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragging(false)
    }
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event)) return
      event.preventDefault()
      depth = 0
      setDragging(false)
      dropped(Array.from(event.dataTransfer?.files ?? []))
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [])

  const title = phase === 'checking' ? (mode === 'verify' ? c.comparing : c.searching)
    : phase === 'landing' || phase === 'passing' ? (mode === 'verify' ? c.compared : c.searched)
    : phase === 'refused' ? c.refused
    : phase === 'failed' ? c.stopped
    : dragging ? c.drop : c.chooseTitle
  const line = notice || (phase === 'refused' ? refusalOf(sent.checks, t) : phase === 'ready' ? c.fileLine : undefined)
  const failed = phase === 'failed'

  return (
    <ScanLayout className="face-capture" column={
      <Column mode={mode} title={title} line={line} steps={stepOf(phase)} current={failed ? -1 : stepOf(phase)}
        problem={failed ? sent.error : undefined} actions={failed ? (
          <Ended sent={sent} onAgain={onAgain} onLeave={onLeave} onEnrol={onEnrol} />
        ) : (
          <>
            <button ref={choose} type="button" className="primary" disabled={phase !== 'ready' && phase !== 'refused'}
              onClick={() => input.current?.click()}>{phase === 'refused' ? c.chooseAnother : f.files.choose}</button>
            <button type="button" className="quiet" disabled={phase === 'checking' || phase === 'landing' || phase === 'passing'}
              onClick={onLeave}>{f.cancel}</button>
            <input ref={input} type="file" accept="image/jpeg,image/png" hidden data-testid="face-file"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? [])
                event.target.value = ''
                void take(files)
              }} />
          </>
        )} />
    } stage={
      <div className={phase === 'passing' ? 'face-stage is-passing' : 'face-stage'}>
        <motion.div layout transition={spring('layout')} className="face-stage__glass">
          <div className="camera-glass file-glass" data-state={dragging ? 'dragging' : phase === 'refused' ? 'refused' : phase === 'checking' ? 'checking' : 'live'}>
            <ViewTransition name={FACE_GLASS} share="vt-plate" enter="vt-fade" exit="vt-fade" default="none">
              <div className="camera-glass__frame">
                {preview && phase !== 'ready' && <img className="file-glass__preview" src={preview} alt="" />}
                {phase === 'ready' && <p className="file-glass__hint" aria-hidden="true">{dragging ? c.drop : c.dropHint}</p>}
                {probe !== null && <Landing image={probe} box={null} />}
              </div>
            </ViewTransition>
          </div>
          {phase === 'refused' && sent.checks.length > 0 && (
            <InfoTip label={c.checks} align="end" className="scan-plate__info"><FaceChecks checks={sent.checks} /></InfoTip>
          )}
        </motion.div>
        <AnimatePresence>
          {phase === 'passing' && sent.answer && 'enrolments' in sent.answer && (
            <Passing key="gallery" enrolments={sent.answer.enrolments} />
          )}
        </AnimatePresence>
      </div>
    } />
  )
}
