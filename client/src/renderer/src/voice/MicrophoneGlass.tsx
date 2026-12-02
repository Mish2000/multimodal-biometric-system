// The microphone's glass (Light Table 3, flow 4, H22, 2026-12-01): the voice screens' stage draws the recording as a row
// of bars, left to right as the samples come, in both languages, as every media timeline does. Its rim is the sensor's
// red only while it records (H22); before that, the row's first bar follows the microphone's level, so the person sees
// that it hears them, and the rest of the row waits as dots. The glass is the voice page's ring grown into the
// microphone (VOICE_GLASS), and what the microphone cannot do is said on the glass itself, with the way out. The
// microphone's own pill lists them when there are several, the chosen one first (H54's order). Nothing is stored here: a
// recording goes to the screen that asked for it.
import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, ViewTransition, type ReactNode, type Ref } from 'react'
import { PillMenu } from '../embedding/controls'
import { useSession } from '../session'
import { openMicrophone, problemOf, record, type MicrophoneInput, type MicrophoneProblem } from './input'
import { looksSilent, SILENT_SECONDS, type Microphone } from './microphone'
import type { Microphones } from './useMicrophones'
import { WaveBars } from './VoicePlate'
import { base64Of, toPcm16, wavBytes } from './wav'
import { barHeight, barsOf, LiveBars, LOWEST } from './waveform'

/** The voice page's ring, the enrolment's and the capture's glass: one element that grows from one into the other. */
export const VOICE_GLASS = 'voice-glass'

/** A recording the glass made: its WAV, when it was made, and its samples, kept by the page for its bars and playback. */
export interface Recorded {
  recording: string // the WAV, in base64
  capturedAt: string
  pcm: Int16Array
}
/** The bars of the glass's row: 20 a second for a recording of five seconds. */
export const GLASS_BARS = 100

export type MicrophoneGuide = 'opening' | 'ready' | 'recording' | 'problem'
export interface MicrophoneControl {
  record(): void
}

const AHEAD = Array.from({ length: GLASS_BARS }, () => LOWEST)
const FALL = 0.95 // the level's peak falls back by this much a block (8 ms), so it follows speech without flicker

/** The glass's row: the recording's bars, or the dots still ahead, the time at its end. */
export function GlassRow({ bars, refused = false, children, time }: {
  bars: readonly number[]
  refused?: boolean | undefined
  children?: ReactNode
  time?: string | undefined
}) {
  return (
    <div className="voice-glass__row" dir="ltr" data-refused={refused ? 'yes' : undefined}>
      <WaveBars bars={AHEAD} className="voice-glass__ahead" />
      <WaveBars bars={bars} of={GLASS_BARS} className="voice-glass__bars" />
      {children}
      {time !== undefined && <span className="voice-glass__time">{time}</span>}
    </div>
  )
}

function MicrophoneView({ microphone, rate, seconds, busy, control, held, refused, onGuide, onRecorded, onSilent, onEnded, onProblem }: {
  microphone: Microphone
  rate: number
  seconds: number
  busy: boolean
  control: Ref<MicrophoneControl>
  held: Int16Array | null
  refused: boolean
  onGuide(guide: MicrophoneGuide): void
  onRecorded(recorded: Recorded): void
  onSilent(): void
  onEnded(): void
  onProblem(problem: MicrophoneProblem): void
}) {
  const { t } = useSession()
  const g = t.voice.glass
  const [input, setInput] = useState<MicrophoneInput | null>(null)
  const [live, setLive] = useState<number[] | null>(null) // the bars while it records
  const level = useRef<HTMLSpanElement>(null)
  // The latest handlers, for what the microphone reports after it was opened.
  const reportSilent = useEffectEvent(() => onSilent())
  const reportEnded = useEffectEvent(() => onEnded())
  const reportProblem = useEffectEvent((problem: MicrophoneProblem) => onProblem(problem))
  const report = useEffectEvent((guide: MicrophoneGuide) => onGuide(guide))
  const recording = live !== null

  // The microphone: opened for this view, closed when the view goes; another microphone or rate is another view (its key).
  useEffect(() => {
    let active = true
    let opened: MicrophoneInput | null = null
    openMicrophone(microphone.deviceId, rate)
      .then((microphoneInput) => {
        if (!active) return microphoneInput.close()
        opened = microphoneInput
        microphoneInput.onEnded(() => reportEnded())
        let peak = 0
        let heard = 0
        let recent = 0
        let shown = 0
        microphoneInput.onBlock((block) => {
          let loudest = 0
          let sum = 0
          for (let i = 0; i < block.length; i += 1) {
            loudest = Math.max(loudest, Math.abs(block[i]!))
            sum += block[i]! * block[i]!
          }
          if (heard < SILENT_SECONDS) {
            peak = Math.max(peak, loudest)
            heard += block.length / microphoneInput.rate
            if (looksSilent(peak, heard)) reportSilent()
          }
          recent = Math.max(recent * FALL, Math.sqrt(sum / Math.max(1, block.length)))
          const now = performance.now()
          if (now - shown < 40) return
          shown = now
          level.current?.style.setProperty('--level', barHeight(recent).toFixed(3))
        })
        setInput(microphoneInput)
      })
      .catch((error: unknown) => {
        if (active) reportProblem(problemOf(error))
      })
    return () => {
      active = false
      opened?.close()
    }
  }, [microphone.deviceId, rate])

  useEffect(() => {
    report(input === null ? 'opening' : recording ? 'recording' : 'ready')
  }, [input, recording])

  async function start() {
    if (input === null || recording || busy) return
    const capturedAt = new Date().toISOString()
    const bars = new LiveBars(GLASS_BARS, (seconds * input.rate) / GLASS_BARS)
    setLive([])
    const stop = input.onBlock((block) => {
      if (bars.add(block)) setLive([...bars.bars])
    })
    const samples = await record(input, seconds, () => undefined)
    stop()
    const pcm = toPcm16(samples)
    setLive(null)
    onRecorded({ recording: base64Of(wavBytes(pcm, input.rate)), capturedAt, pcm })
  }
  useImperativeHandle(control, () => ({ record: () => void start() }))

  if (held !== null) return <GlassRow bars={barsOf(held, GLASS_BARS)} refused={refused} time={g.length(seconds)} />
  if (live !== null) {
    const done = live.length / GLASS_BARS
    return (
      <GlassRow bars={live} time={g.time(done * seconds)}>
        <span className="voice-glass__head" style={{ left: `${done * 100}%` }} aria-hidden="true" />
      </GlassRow>
    )
  }
  return (
    <GlassRow bars={[]} time={g.length(seconds)}>
      {input !== null && <span ref={level} className="voice-glass__level" aria-hidden="true" />}
    </GlassRow>
  )
}

export function MicrophoneGlass({ choice, rate, seconds, busy, control, onGuide, onRecorded, held = null, state, overlay, name = VOICE_GLASS }: {
  choice: Microphones
  rate: number
  seconds: number
  busy: boolean
  control: Ref<MicrophoneControl>
  onGuide(guide: MicrophoneGuide): void
  onRecorded(recorded: Recorded): void
  /** The recording just made, held on the glass while it is checked, or after it was refused. */
  held?: Int16Array | null | undefined
  /** What lies over the row: the recording just kept, before it flies. */
  overlay?: ReactNode
  state?: 'live' | 'checking' | 'refused' | undefined
  /** The element it grows from and into: the voice page's ring, or the combined test's glass (flow 5). */
  name?: string | undefined
}) {
  const { t } = useSession()
  const v = t.voice
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState<{ microphone: string; text: string } | null>(null)
  const [recording, setRecording] = useState(false)

  function lost(microphone: Microphone, text: string) {
    setNotice(text)
    setProblem(null)
    choice.markSilent(microphone)
  }
  function refused(microphone: Microphone, kind: MicrophoneProblem) {
    setProblem({ microphone: microphone.key, text: kind === 'busy' ? v.microphoneBusy : kind === 'denied' ? v.microphoneDenied : v.microphoneFailed })
    onGuide('problem')
  }
  const retry = () => {
    setNotice('')
    setProblem(null)
    choice.retry()
  }

  const current = choice.current
  let content: ReactNode
  let message = ''
  if (choice.microphones === null) message = v.starting
  else if (current === null) message = choice.microphones.length > 0 ? v.allSilent : v.noMicrophone
  else if (problem !== null && problem.microphone === current.key) message = problem.text
  else
    content = (
      <MicrophoneView key={`${current.deviceId} ${rate}`} microphone={current} rate={rate} seconds={seconds} busy={busy} control={control}
        held={held} refused={state === 'refused'} onRecorded={onRecorded}
        onGuide={(guide) => {
          setRecording(guide === 'recording')
          onGuide(guide)
        }}
        onSilent={() => lost(current, v.silent(current.name))}
        onEnded={() => lost(current, v.disconnected(current.name))}
        onProblem={(kind) => refused(current, kind)} />
    )
  const stuck = content === undefined && choice.microphones !== null
  // No microphone can be used: the column's headline says so, as it does for a microphone that refuses.
  const report = useEffectEvent(() => onGuide('problem'))
  useEffect(() => {
    if (stuck) report()
  }, [stuck])

  return (
    <div className="voice-glass" data-state={stuck ? 'problem' : recording && content !== undefined ? 'recording' : (state ?? 'live')}>
      <ViewTransition name={name} share="vt-plate" enter="vt-fade" exit="vt-fade" default="none">
        <div className="voice-glass__frame">
          {content}
          {overlay}
          {message !== '' && (
            <div className="voice-glass__message" role={stuck ? 'alert' : 'status'}>
              <p>{message}</p>
              {stuck && <button type="button" className="secondary small" onClick={retry}>{v.glass.retry}</button>}
            </div>
          )}
          {notice !== '' && content !== undefined && <p className="voice-glass__notice" role="status">{notice}</p>}
        </div>
      </ViewTransition>
    </div>
  )
}

/** Windows names a microphone "Desktop Microphone (Microsoft® LifeCam HD-3000)": the device itself, and what it is. */
export function nameOf(microphone: Microphone): { short: string; kind?: string } {
  const match = /^(.+?)\s*\((.+)\)$/.exec(microphone.name)
  return match ? { short: match[2]!, kind: match[1]! } : { short: microphone.name }
}

/** The microphone's pill: shown when more than one microphone can be used; the menu marks the one in use. */
export function MicrophoneMenu({ choice, disabled = false }: { choice: Microphones; disabled?: boolean | undefined }) {
  const { t } = useSession()
  const current = choice.current
  if (choice.usable.length < 2 || current === null) return null
  return (
    <PillMenu className="quiet small camera-pill" label={nameOf(current).short} ariaLabel={t.voice.glass.microphoneOf(current.name)}
      disabled={disabled}
      items={choice.usable.map((microphone) => ({ key: microphone.key, label: nameOf(microphone).short, detail: nameOf(microphone).kind,
        current: microphone.key === current.key }))}
      onChoose={(key) => {
        const microphone = choice.usable.find((each) => each.key === key)
        if (microphone && microphone.key !== current.key) choice.pick(microphone)
      }} />
  )
}
