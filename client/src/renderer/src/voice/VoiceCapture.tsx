// The voice's capture for verification (H55) and identification (H56) in Light Table 3, flow 4 (H22, 2026-12-01), as the
// face's is: the column says in a few words what happens now, and the stage is the glass. From the microphone, the
// column's headline is the sentence to read and the glass draws the recording as it is made; from a file (H27, H53,
// H57), the glass is a plate to drop it on, and the file's own bars appear on it while it is checked. One recording is
// sent; a refused one dims on the glass with its reason in the column and its checks behind the glass's info control,
// and makes no attempt. The new recording, as a round plate, rests on the glass a moment, then flies to the result
// (VOICE_CAPTURE); identification first passes over the gallery's anonymous plates (H56, H18).
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useEffectEvent, useRef, useState, ViewTransition, type ReactNode } from 'react'
import type {
  VoiceCheck,
  VoiceIdentificationAnswer,
  VoiceIdentificationResult,
  VoiceMethod,
  VoiceSource,
  VoiceVerificationAnswer,
  VoiceVerificationResult,
} from '../../../shared/bridge'
import { PASS, Passing } from '../embedding/Gallery'
import { ScanHead, ScanLayout } from '../fingerprint/Scan'
import { InfoTip } from '../motion/parts'
import { D, ms, spring, tween, useReduced } from '../motion/time'
import { errorText } from '../texts'
import { useSession } from '../session'
import { Notice } from '../ui/Notice'
import { VoiceChecks, refusalOf } from './checks'
import { GLASS_BARS, GlassRow, MicrophoneGlass, MicrophoneMenu, VOICE_GLASS, type MicrophoneControl, type MicrophoneGuide } from './MicrophoneGlass'
import { useMicrophones } from './useMicrophones'
import { VoicePlate } from './VoicePlate'
import { pcmOfWav, toPcm16 } from './wav'
import { barsOf } from './waveform'

/** The new recording, from the glass to the result's first plate. */
export const VOICE_CAPTURE = 'voice-capture'
export const FILE_BYTES = 10 * 1024 * 1024 // H27
export type VoiceMode = 'verify' | 'identify'
/** What a capture ends in: the server's answer and the new recording's samples, the page's own or the file's as compared. */
export interface VoiceOutcome {
  result: VoiceVerificationResult | VoiceIdentificationResult
  probe: Int16Array
}

const LAND = 320 // the new recording rests on the glass before it flies on

type Phase = 'ready' | 'checking' | 'landing' | 'passing' | 'refused' | 'failed'
interface Sent { phase: Phase; checks: VoiceCheck[]; error: string; code: string; outcome: VoiceOutcome | null }
const READY: Sent = { phase: 'ready', checks: [], error: '', code: '', outcome: null }

// One recording sent and what came of it; the answer goes on once the new recording has rested on the glass (and, in 1:N,
// once the gallery has been passed over).
function useSend(mode: VoiceMode, onResult: (outcome: VoiceOutcome) => void) {
  const { call, t } = useSession()
  const v = t.voice
  const reduced = useReduced()
  const [sent, setSent] = useState<Sent>(READY)
  const done = useEffectEvent((outcome: VoiceOutcome) => onResult(outcome))

  async function send(recording: string, source: VoiceSource, pcm: Int16Array | null) {
    setSent({ ...READY, phase: 'checking' })
    const answer = await call<VoiceVerificationAnswer | VoiceIdentificationAnswer>(mode === 'verify' ? 'verifyVoice' : 'identifyVoice',
      source === 'file' ? { recording, source } : { recording })
    if (!answer.ok) {
      const errors = mode === 'identify' ? { ...v.errors, ...v.identify.errors } : v.errors
      setSent({ ...READY, phase: 'failed', code: answer.error, error: errors[answer.error] ?? errorText(answer, t) })
    } else if (answer.data.status === 'rejected') setSent({ ...READY, phase: 'refused', checks: answer.data.checks })
    else {
      // From a file, the server sends the recording it compared (16 kHz, one channel, H57); from the microphone, the page
      // keeps its own.
      const probe = pcm !== null && source === 'device' ? pcm : pcmOfWav(answer.data.probe ?? '')
      setSent({ ...READY, phase: 'landing', outcome: { result: answer.data, probe } })
    }
  }

  useEffect(() => {
    const outcome = sent.outcome
    if (outcome === null || (sent.phase !== 'landing' && sent.phase !== 'passing')) return
    const passes = mode === 'identify' && !reduced && sent.phase === 'landing'
    const timer = window.setTimeout(() => {
      if (passes) setSent((now) => ({ ...now, phase: 'passing' }))
      else done(outcome)
    }, ms(sent.phase === 'passing' ? PASS + 160 : LAND))
    return () => window.clearTimeout(timer)
  }, [sent, mode, reduced])

  return { sent, send }
}

/** The new recording on the glass, as a round plate, before it flies on. */
function Landing({ pcm, rate }: { pcm: Int16Array; rate: number }) {
  const { t } = useSession()
  const reduced = useReduced()
  return (
    <ViewTransition name={VOICE_CAPTURE} share="vt-plate" default="none">
      <motion.div className="voice-landing" initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1, transition: tween(D.enter) }}>
        <VoicePlate pcm={pcm} rate={rate} label={t.voice.verify.newRecording} />
      </motion.div>
    </ViewTransition>
  )
}

function Column({ mode, title, line, steps, current, actions, problem, quote = false }: {
  mode: VoiceMode
  title: string
  line?: string | undefined
  steps: number
  current: number
  actions: ReactNode
  problem?: string | undefined
  quote?: boolean | undefined
}) {
  const { t } = useSession()
  const c = t.voice.capture
  const eyebrow = `${mode === 'verify' ? c.verifyEyebrow : c.identifyEyebrow} · ${t.modalities.voice}`
  return (
    <>
      <ScanHead eyebrow={eyebrow} steps={mode === 'verify' ? c.verifySteps : c.identifySteps} label={eyebrow}
        current={current} reached={(index) => index < steps} title={title} line={line} quote={quote} />
      {problem && <Notice tone="alert" role="alert">{problem}</Notice>}
      <div className="flow__actions">{actions}</div>
    </>
  )
}

const stepOf = (phase: Phase) => (phase === 'checking' ? 1 : phase === 'landing' || phase === 'passing' ? 2 : 0)

/** What a capture's column offers once it has ended: again, back, or the enrolment H15 offers. */
function Ended({ sent, onAgain, onLeave, onEnrol }: { sent: Sent; onAgain(): void; onLeave(): void; onEnrol(): void }) {
  const { t } = useSession()
  const v = t.voice
  if (sent.code === 'not_enrolled')
    return (
      <>
        <button type="button" className="primary" onClick={onEnrol}>{v.verify.enrolNow}</button>
        <button type="button" className="quiet" onClick={onLeave}>{v.back}</button>
      </>
    )
  return (
    <>
      <button type="button" className="primary" onClick={onAgain}>{v.tryAgain}</button>
      <button type="button" className="quiet" onClick={onLeave}>{v.back}</button>
    </>
  )
}

/** The stage of a capture: the glass, its checks when it was refused, and identification's gallery while it is passed. */
function Stage({ sent, glass, refusedChecks }: { sent: Sent; glass: ReactNode; refusedChecks: VoiceCheck[] | null }) {
  const { t } = useSession()
  const result = sent.outcome?.result
  return (
    <div className={sent.phase === 'passing' ? 'voice-stage is-passing' : 'voice-stage'}>
      <motion.div layout transition={spring('layout')} className="voice-stage__glass">
        {glass}
        {refusedChecks !== null && refusedChecks.length > 0 && (
          <InfoTip label={t.voice.capture.checks} align="end" className="scan-plate__info"><VoiceChecks checks={refusedChecks} /></InfoTip>
        )}
      </motion.div>
      <AnimatePresence>
        {sent.phase === 'passing' && result && 'enrolments' in result && <Passing key="gallery" enrolments={result.enrolments} />}
      </AnimatePresence>
    </div>
  )
}

export function VoiceCapture(props: {
  mode: VoiceMode
  source: VoiceSource
  method: VoiceMethod
  onResult(outcome: VoiceOutcome): void
  onLeave(): void
  onEnrol(): void
  onAgain(): void
}) {
  return props.source === 'file' ? <FileCapture {...props} /> : <LiveCapture {...props} />
}

// From the microphone (H55, H56): it opens only now, after the explicit choice (H40, H53), and the last sentence is read.
function LiveCapture({ mode, method, onResult, onLeave, onEnrol, onAgain }: Parameters<typeof VoiceCapture>[0]) {
  const { t } = useSession()
  const v = t.voice
  const c = v.capture
  const choice = useMicrophones()
  const { sent, send } = useSend(mode, onResult)
  const [guide, setGuide] = useState<MicrophoneGuide>('opening')
  const [held, setHeld] = useState<Int16Array | null>(null)
  const control = useRef<MicrophoneControl>(null)
  const recordButton = useRef<HTMLButtonElement>(null)
  const phase = sent.phase
  const busy = phase !== 'ready'
  const sentence = v.sentences[v.sentences.length - 1] ?? ''

  useEffect(() => {
    recordButton.current?.focus({ preventScroll: true })
  }, [])

  const reading = phase === 'ready' && (guide === 'ready' || guide === 'recording')
  const title = phase === 'checking' ? (mode === 'verify' ? c.comparing : c.searching)
    : phase === 'landing' || phase === 'passing' ? (mode === 'verify' ? c.compared : c.searched)
    : phase === 'refused' ? c.refused
    : phase === 'failed' ? c.stopped
    : guide === 'problem' ? c.noMicrophone
    : guide === 'opening' ? c.opening
    : sentence
  const line = phase === 'refused' ? refusalOf(sent.checks, t) : reading ? (guide === 'recording' ? c.readNow : c.readLine) : undefined
  const ended = phase === 'refused' || phase === 'failed'

  return (
    <ScanLayout className="voice-capture" column={
      <Column mode={mode} title={title} line={line} quote={reading} steps={stepOf(phase)} current={ended ? -1 : stepOf(phase)}
        problem={phase === 'failed' ? sent.error : undefined} actions={ended ? (
          <Ended sent={sent} onAgain={onAgain} onLeave={onLeave} onEnrol={onEnrol} />
        ) : (
          <>
            <button ref={recordButton} type="button" className="primary" disabled={busy || guide !== 'ready'}
              onClick={() => control.current?.record()}>{c.record}</button>
            <button type="button" className="quiet" disabled={busy || guide === 'recording'} onClick={onLeave}>{v.cancel}</button>
            <MicrophoneMenu choice={choice} disabled={busy || guide === 'recording'} />
          </>
        )} />
    } stage={
      <Stage sent={sent} refusedChecks={phase === 'refused' ? sent.checks : null} glass={
        <MicrophoneGlass choice={choice} rate={method.sample_rate} seconds={method.recording_seconds} busy={busy} control={control}
          onGuide={setGuide} held={phase === 'ready' ? null : held}
          state={phase === 'refused' ? 'refused' : phase === 'checking' ? 'checking' : 'live'}
          overlay={sent.outcome !== null ? <Landing pcm={sent.outcome.probe} rate={method.sample_rate} /> : null}
          onRecorded={(recorded) => {
            setHeld(recorded.pcm)
            void send(recorded.recording, 'device', recorded.pcm)
          }} />
      } />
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

// The file's own sound, decoded by the page for the glass's bars only; what is compared is the server's own reading of it.
async function previewOf(file: Blob): Promise<Int16Array | null> {
  if (typeof OfflineAudioContext === 'undefined') return null
  try {
    const decoded = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await file.arrayBuffer())
    return toPcm16(decoded.getChannelData(0))
  } catch {
    return null
  }
}

const carriesFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files')

// From a recording file (H27, H53, H57): the page checks only its size and sends its content alone, never its name.
function FileCapture({ mode, method, onResult, onLeave, onEnrol, onAgain }: Parameters<typeof VoiceCapture>[0]) {
  const { t } = useSession()
  const v = t.voice
  const c = v.capture
  const { sent, send } = useSend(mode, onResult)
  const [dragging, setDragging] = useState(false)
  const [notice, setNotice] = useState('')
  const [preview, setPreview] = useState<Int16Array | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const choose = useRef<HTMLButtonElement>(null)
  const phase = sent.phase

  useEffect(() => {
    choose.current?.focus({ preventScroll: true })
  }, [])

  async function take(files: File[]) {
    setNotice('')
    const [file] = files
    if (phase !== 'ready' && phase !== 'refused') return
    if (file === undefined) return
    if (files.length > 1) return setNotice(v.files.oneFile)
    if (file.size > FILE_BYTES) return setNotice(v.files.tooLarge)
    let recording: string
    try {
      recording = await base64Of(file)
    } catch {
      return setNotice(v.files.unreadable)
    }
    setPreview(null)
    void previewOf(file).then(setPreview)
    await send(recording, 'file', null)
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
  const outcome = sent.outcome

  return (
    <ScanLayout className="voice-capture" column={
      <Column mode={mode} title={title} line={line} steps={stepOf(phase)} current={failed ? -1 : stepOf(phase)}
        problem={failed ? sent.error : undefined} actions={failed ? (
          <Ended sent={sent} onAgain={onAgain} onLeave={onLeave} onEnrol={onEnrol} />
        ) : (
          <>
            <button ref={choose} type="button" className="primary" disabled={phase !== 'ready' && phase !== 'refused'}
              onClick={() => input.current?.click()}>{phase === 'refused' ? c.chooseAnother : v.files.choose}</button>
            <button type="button" className="quiet" disabled={phase === 'checking' || phase === 'landing' || phase === 'passing'}
              onClick={onLeave}>{v.cancel}</button>
            <input ref={input} type="file" accept=".wav,.mp3,.ogg,.opus,audio/wav,audio/mpeg,audio/ogg" hidden data-testid="voice-file"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? [])
                event.target.value = ''
                void take(files)
              }} />
          </>
        )} />
    } stage={
      <Stage sent={sent} refusedChecks={phase === 'refused' ? sent.checks : null} glass={
        <div className="voice-glass file-glass" data-state={dragging ? 'dragging' : phase === 'refused' ? 'refused' : phase === 'checking' ? 'checking' : 'live'}>
          <ViewTransition name={VOICE_GLASS} share="vt-plate" enter="vt-fade" exit="vt-fade" default="none">
            <div className="voice-glass__frame">
              {preview !== null && phase !== 'ready' && <GlassRow bars={barsOf(preview, GLASS_BARS)} refused={phase === 'refused'} />}
              {phase === 'ready' && <p className="file-glass__hint" aria-hidden="true">{dragging ? c.drop : c.dropHint}</p>}
              {outcome !== null && <Landing pcm={outcome.probe} rate={method.sample_rate} />}
            </div>
          </ViewTransition>
        </div>
      } />
    } />
  )
}
