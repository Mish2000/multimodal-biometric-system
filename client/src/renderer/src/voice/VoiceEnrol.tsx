// The voice's enrolment (H17, H54) in Light Table 3, flow 4 (H22, 2026-12-01), as the face's is: the column's headline is
// the sentence to read, another one for each recording (the model describes the voice, not the words), and the stage is
// the microphone's glass over a tray of the kept recordings. The glass is the voice page's ring grown into the
// microphone. Each recording is held on the glass while the server checks it; a kept one rests there as a round plate,
// then flies to its place in the tray. Once three have passed, they are sent together: how alike each two are is an arc
// between their places, in the mark's colour above the threshold and in ink below it, and the three that match light
// together before the stored enrolment takes over. When no three match, the tray makes room for one more recording, up
// to six kept or twelve made (H33's rule, H54).
import { motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ApiResult, VoiceCheckResult, VoiceEnrolmentAnswer, VoiceMethod, VoicePair, VoiceSaved } from '../../../shared/bridge'
import { PairTray } from '../embedding/Tray'
import { similarityText } from '../embedding/values'
import { move } from '../fingerprint/flow'
import { ScanHead, ScanLayout } from '../fingerprint/Scan'
import { InfoTip } from '../motion/parts'
import { EASE, instant, ms, tween, useReduced } from '../motion/time'
import { errorText } from '../texts'
import { useSession } from '../session'
import { Notice } from '../ui/Notice'
import { VoiceChecks, refusalOf } from './checks'
import { MicrophoneGlass, MicrophoneMenu, type MicrophoneControl, type MicrophoneGuide } from './MicrophoneGlass'
import type { Recorded } from './MicrophonePanel'
import { useMicrophones } from './useMicrophones'
import { VoicePlate } from './VoicePlate'

export const MOST_MADE = 12 // recordings made in one enrolment, kept or not (as the face's images)
/** Where a kept recording flies from the tray to the stored enrolment. */
export const storedPlate = (placement: number): string => `voice-plate-${placement}`

export interface KeptRecording extends Recorded {
  number: number // in the order kept, from 1, as the server numbers them
}

const LAND_AFTER = 640 // a kept recording rests on the glass, then flies to its place
const LIT_FOR = 900 // the three that match stay lit this long before the stored enrolment takes over

type Phase = 'live' | 'checking' | 'saving' | 'lit' | 'failed'

export function VoiceEnrol({ method, onSaved, onLeave }: {
  method: VoiceMethod
  onSaved(saved: VoiceSaved, kept: KeptRecording[]): void
  onLeave(): void
}) {
  const { call, t, language } = useSession()
  const v = t.voice
  const e = v.enrolment
  const reduced = useReduced()
  const choice = useMicrophones()
  const [attempt, setAttempt] = useState(0)
  const [kept, setKept] = useState<KeptRecording[]>([])
  const [landing, setLanding] = useState<KeptRecording | null>(null)
  const [made, setMade] = useState(0)
  const [phase, setPhase] = useState<Phase>('live')
  const [guide, setGuide] = useState<MicrophoneGuide>('opening')
  const [held, setHeld] = useState<Int16Array | null>(null)
  const [refusal, setRefusal] = useState<VoiceCheckResult | null>(null)
  const [pairs, setPairs] = useState<VoicePair[]>([])
  const [slots, setSlots] = useState(method.recordings)
  const [another, setAnother] = useState(false)
  const [saved, setSaved] = useState<VoiceSaved | null>(null)
  const [failure, setFailure] = useState('')
  const control = useRef<MicrophoneControl>(null)
  const recordButton = useRef<HTMLButtonElement>(null)
  const litAt = useRef<number | null>(null)

  useEffect(() => {
    recordButton.current?.focus({ preventScroll: true })
  }, [attempt])

  function fail(code: string, result?: ApiResult) {
    setPhase('failed')
    setFailure(v.errors[code] ?? (result ? errorText(result, t) : t.unexpected))
  }

  async function sendAll(all: KeptRecording[]) {
    setPhase('saving')
    const enrolled = await call<VoiceEnrolmentAnswer>('enrolVoice', {
      recordings: all.map((item) => ({ recording: item.recording, captured_at: item.capturedAt })),
    })
    if (!enrolled.ok) return fail(enrolled.error, enrolled)
    setPairs((before) => merged(before, enrolled.data.pairs))
    if (enrolled.data.status === 'saved') {
      setSaved(enrolled.data)
      setPhase('lit')
      return
    }
    if (enrolled.data.status === 'failed') return fail(enrolled.data.error)
    setAnother(true)
    setSlots(Math.min(method.most_kept, all.length + 1))
    setPhase('live')
  }

  async function check(recorded: Recorded) {
    const count = made + 1
    setMade(count)
    setHeld(recorded.pcm)
    setRefusal(null)
    setPhase('checking')
    const answer = await call<VoiceCheckResult>('checkVoice', { recording: recorded.recording })
    if (!answer.ok) return fail(answer.error, answer)
    if (!answer.data.passed) {
      setRefusal(answer.data)
      if (count >= MOST_MADE) return fail('too_many_recordings')
      setPhase('live')
      return
    }
    setLanding({ ...recorded, number: kept.length + 1 })
    setPhase('live')
  }

  // A kept recording flies to its place once it has rested on the glass; with three or more, the recordings are sent.
  useEffect(() => {
    if (landing === null) return
    const timer = window.setTimeout(() => {
      const all = [...kept, landing]
      setKept(all)
      setLanding(null)
      setHeld(null)
      if (all.length >= method.recordings) void sendAll(all)
      else if (made >= MOST_MADE) fail('too_many_recordings')
    }, ms(reduced ? 240 : LAND_AFTER))
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landing])

  useLayoutEffect(() => {
    if (phase === 'lit' && litAt.current === null) litAt.current = performance.now()
  }, [phase])
  // The stored enrolment takes over once the three that match have been seen lit.
  useEffect(() => {
    if (saved === null || phase !== 'lit') return
    const wait = Math.max(0, (litAt.current ?? 0) + ms(LIT_FOR) - performance.now())
    const timer = window.setTimeout(() => onSaved(saved, kept), wait)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved, phase])

  const restart = () => move('side', () => {
    setAttempt((value) => value + 1)
    setKept([])
    setLanding(null)
    setMade(0)
    setPairs([])
    setSlots(method.recordings)
    setAnother(false)
    setSaved(null)
    setFailure('')
    setRefusal(null)
    setHeld(null)
    setPhase('live')
    litAt.current = null
  })

  const record = () => {
    setHeld(null)
    setRefusal(null)
    control.current?.record()
  }

  const count = kept.length + (landing ? 1 : 0)
  const total = Math.max(method.recordings, Math.min(count + 1, method.most_kept))
  const busy = phase !== 'live' || landing !== null
  const sentence = v.sentences[made % v.sentences.length] ?? ''
  const reading = phase === 'live' && (guide === 'ready' || guide === 'recording')
  const title = phase === 'failed' ? e.stopped
    : phase === 'saving' ? e.comparing
    : phase === 'lit' ? e.enrolled
    : phase === 'checking' ? e.checking
    : guide === 'problem' ? v.capture.noMicrophone
    : guide === 'opening' ? v.capture.opening
    : sentence
  const line = phase === 'failed' ? undefined
    : phase === 'lit' ? e.matched
    : phase === 'saving' || phase === 'checking' ? undefined
    : guide === 'recording' ? v.capture.readNow
    : refusal !== null ? refusalOf(refusal.checks, t)
    : landing !== null ? e.kept(landing.number)
    : another ? e.another
    : e.recordingOf(Math.min(count + 1, total), total)
  const step = phase === 'lit' ? 2 : phase === 'saving' ? 1 : 0
  const trio = saved?.samples.map((sample) => sample.placement) ?? null
  const refused = refusal !== null && phase === 'live' && landing === null && guide !== 'recording'

  return (
    <ScanLayout className="enrol voice-enrol" column={<>
      <ScanHead eyebrow={`${e.eyebrow} · ${t.modalities.voice}`} steps={e.steps} label={e.eyebrow} current={phase === 'failed' ? -1 : step}
        reached={(index) => index < step} title={title} line={line} quote={reading} />
      {phase === 'failed' && <Notice tone="alert" role="alert">{failure}</Notice>}
      <div className="flow__actions">
        {phase === 'failed' ? (
          <>
            <button type="button" className="primary" onClick={restart}>{v.tryAgain}</button>
            <button type="button" className="quiet" onClick={onLeave}>{v.back}</button>
          </>
        ) : (
          <>
            <button ref={recordButton} type="button" className="primary" disabled={busy || guide !== 'ready'} onClick={record}>
              {v.capture.record}
            </button>
            <button type="button" className="quiet" disabled={phase === 'saving' || phase === 'lit' || guide === 'recording'} onClick={onLeave}>
              {v.cancel}
            </button>
            <MicrophoneMenu choice={choice} disabled={busy || guide === 'recording'} />
          </>
        )}
        <InfoTip label={e.about}>
          <p className="popover__text">{e.rule(method.threshold)}</p>
          <p className="popover__text">{e.between}</p>
        </InfoTip>
      </div>
    </>} stage={
      <div className="enrol-stage voice-enrol__stage" data-lit={phase === 'lit' ? 'yes' : undefined}>
        <div className="voice-stage__glass">
          <MicrophoneGlass key={attempt} choice={choice} rate={method.sample_rate} seconds={method.recording_seconds} busy={busy} control={control}
            onGuide={setGuide} held={held} state={phase === 'checking' ? 'checking' : refused ? 'refused' : 'live'}
            overlay={landing !== null ? <Kept recording={landing} rate={method.sample_rate} reduced={reduced} /> : null}
            onRecorded={(recorded) => void check(recorded)} />
          {refused && (
            <InfoTip label={v.capture.checks} align="end" className="scan-plate__info"><VoiceChecks checks={refusal.checks} /></InfoTip>
          )}
        </div>
        <PairTray slots={slots} rtl={language === 'he'} reduced={reduced} lit={phase === 'lit'} trio={trio} pairs={pairs}
          kept={kept.map((item) => ({ placement: item.number,
            plate: <VoicePlate pcm={item.pcm} rate={method.sample_rate} label={e.slotKept(item.number)} small /> }))}
          flight={(placement) => `voice-kept-${placement}`} shared={storedPlate}
          label={e.tray} slotLabel={(placement, isKept) => (isKept ? e.slotKept(placement) : e.slot(placement))}
          pairLabel={(pair) => e.pair(pair.reference, pair.probe, similarityText(pair.score), pair.accepted)} />
      </div>
    } />
  )
}

// The pairs an answer reports, with those of earlier answers that it does not repeat.
function merged(before: VoicePair[], now: VoicePair[]): VoicePair[] {
  const key = (pair: VoicePair) => `${pair.reference}-${pair.probe}`
  const fresh = new Map(now.map((pair) => [key(pair), pair]))
  return [...before.filter((pair) => !fresh.has(key(pair))), ...now]
}

// A kept recording on the glass, as a round plate; it shares its layout with its place in the tray, so it flies.
function Kept({ recording, rate, reduced }: { recording: KeptRecording; rate: number; reduced: boolean }) {
  return (
    <motion.div className="voice-landing voice-landing--kept" layoutId={`voice-kept-${recording.number}`} aria-hidden="true"
      transition={reduced ? instant : tween(420, EASE.inOut)}
      initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}>
      <VoicePlate pcm={recording.pcm} rate={rate} label="" />
    </motion.div>
  )
}
