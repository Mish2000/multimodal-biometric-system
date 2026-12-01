// The voice's results in Light Table 3, flow 4 (H22, 2026-12-01), as the face's are. Verification (H55): the new
// recording lands on the first plate and the closest enrolled one is beside it, each ringed by its 192 values and each
// playable, and their pair's moment follows (embedding/Pair.tsx). Identification (H56): who leads, the leading candidates
// anonymous but the caller (H18), and the caller's own pair as in 1:1 when it is among them; other users' recordings are
// never sent, so never played. What only explains is behind the info control; the save is a toast.
import { AnimatePresence } from 'motion/react'
import { useEffect, useRef, ViewTransition, type ReactNode } from 'react'
import type { VoiceFile, VoiceIdentificationResult, VoiceSource, VoiceVerificationResult } from '../../../shared/bridge'
import { PillMenu } from '../embedding/controls'
import { GalleryAtRest } from '../embedding/Gallery'
import { PairMoment, useSavedToast } from '../embedding/Pair'
import { ValueRing } from '../embedding/rings'
import { similarityText } from '../embedding/values'
import { IconButton, InfoRows, InfoTip, Toast } from '../motion/parts'
import { useSession } from '../session'
import { cardThreshold } from '../thresholdOrigin'
import { withRatios } from '../ui/ratios'
import { VOICE_CAPTURE } from './VoiceCapture'
import { VoicePlate } from './VoicePlate'
import { pcmOfWav } from './wav'

/** The source menu of Verify, Identify and "again": the microphone, or a recording file (H53, H57). */
export function useVoiceSources(): Array<{ key: VoiceSource; label: string; detail: string }> {
  const { t } = useSession()
  const m = t.voice.menu
  return [
    { key: 'device', label: m.microphone, detail: m.microphoneDetail },
    { key: 'file', label: m.file, detail: m.fileDetail },
  ]
}

/** A plate with a recording, playable, inside its ring; the new one may arrive from the glass. */
function RecordingPlate({ pcm, rate, values, label, shared }: {
  pcm: Int16Array
  rate: number
  values: readonly number[]
  label: string
  shared?: string | undefined
}) {
  const plate = <VoicePlate pcm={pcm} rate={rate} label={label} playable className="pair-plate__voice" />
  return (
    <figure className="pair-plate">
      <span className="pair-plate__ring">
        <ValueRing values={values} className="is-shown" />
        {shared ? <ViewTransition name={shared} share="vt-plate" default="none">{plate}</ViewTransition> : plate}
      </span>
      <figcaption>{label}</figcaption>
    </figure>
  )
}

// libsndfile's names as people know them: an extended WAV is a WAV, and an OGG names its codec.
function formatName(file: VoiceFile): string {
  if (file.format === 'WAVEX') return 'WAV'
  if (file.format === 'OGG') return `OGG (${file.subtype === 'OPUS' ? 'Opus' : 'Vorbis'})`
  return file.format
}

function sourceLine(result: { source: VoiceSource; file?: VoiceFile | undefined }, t: ReturnType<typeof useSession>['t']): string {
  const file = result.file
  return result.source === 'file' && file
    ? t.voice.files.fromFile(formatName(file), file.sample_rate, file.channels, file.seconds)
    : t.voice.verify.fromMicrophone
}

export function VoiceVerifyResult({ result, probe, rate, onAgain, onLeave }: {
  result: VoiceVerificationResult
  probe: Int16Array
  rate: number
  onAgain(source: VoiceSource): void
  onLeave(): void
}) {
  const { t } = useSession()
  const v = t.voice
  const n = v.verify
  const r = v.result
  const s = t.sampleResult
  const toast = useSavedToast()
  const sources = useVoiceSources()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  const values = result.view.values
  const reference = pcmOfWav(result.view.reference)
  const rows: Array<[ReactNode, ReactNode]> = [
    ...result.comparisons.map((comparison): [ReactNode, ReactNode] => [
      n.enrolledRecording(comparison.placement),
      <span key="score"><bdi dir="ltr">{similarityText(comparison.score)}</bdi> {comparison.accepted ? v.above : v.notAbove}</span>,
    ]),
    [s.time, n.time(result.duration_ms)],
    [s.source, sourceLine(result, t)],
    [s.threshold, cardThreshold(result, v, t)],
  ]

  return (
    <section className="flow-result voice-result">
      <div className="flow-result__top">
        <IconButton icon="back" label={v.back} className="icon-btn--back" onClick={onLeave} />
        <p className="eyebrow">{withRatios(s.verifyEyebrow)} · {t.modalities.voice}</p>
      </div>
      <h1 ref={heading} tabIndex={-1} className="visually-hidden">{n.title}</h1>
      {values ? (
        <PairMoment values={values} score={result.score} threshold={result.threshold} provisional={result.threshold_provisional}
          accepted={result.accepted} verdict={result.accepted ? n.match : n.noMatch} explanation={n.score(result.score, result.threshold)}
          words={{ similarity: s.similarity, features: r.features(values.probe.length) }}
          probe={<RecordingPlate pcm={probe} rate={rate} values={values.probe} label={n.newRecording} shared={VOICE_CAPTURE} />}
          reference={<RecordingPlate pcm={reference} rate={rate} values={values.reference} label={n.enrolledRecording(result.view.placement)} />} />
      ) : (
        <p className="face-result__plain" role="status">{result.accepted ? n.match : n.noMatch} · {similarityText(result.score)}</p>
      )}
      <div className="flow__actions">
        <PillMenu className="primary" label={n.again} items={sources} onChoose={(key) => onAgain(key as VoiceSource)} />
        <button type="button" className="quiet" onClick={onLeave}>{v.back}</button>
        <InfoTip label={s.about} floating>
          <InfoRows rows={rows} />
          {values && <p className="popover__text">{r.ringNote(values.probe.length)}</p>}
          <p className="popover__text">{v.waveformNote}</p>
        </InfoTip>
      </div>
      <AnimatePresence>{toast !== null && <Toast key={toast} text={s.saved} />}</AnimatePresence>
    </section>
  )
}

export function VoiceIdentifyResult({ result, probe, rate, onAgain, onLeave }: {
  result: VoiceIdentificationResult
  probe: Int16Array
  rate: number
  onAgain(source: VoiceSource): void
  onLeave(): void
}) {
  const { t } = useSession()
  const v = t.voice
  const n = v.identify
  const r = v.result
  const s = t.sampleResult
  const toast = useSavedToast()
  const sources = useVoiceSources()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  const leader = result.candidates[0]
  const who = !result.accepted ? s.nobodyAbove
    : result.tied_leaders > 1 ? n.tie(result.tied_leaders)
    : leader?.own ? s.leadsYou : s.leadsOther
  const view = result.view
  const own = result.candidates.find((candidate) => candidate.own)
  const rows: Array<[ReactNode, ReactNode]> = [
    [s.gallery, n.gallery(result.enrolments, result.gallery_size)],
    [s.time, v.verify.time(result.duration_ms)],
    [s.source, sourceLine(result, t)],
    [s.threshold, cardThreshold(result, v, t)],
  ]

  return (
    <section className="flow-result search-result voice-result">
      <div className="flow-result__top">
        <IconButton icon="back" label={v.back} className="icon-btn--back" onClick={onLeave} />
        <p className="eyebrow">{withRatios(s.identifyEyebrow)} · {t.modalities.voice}</p>
      </div>
      <h1 ref={heading} tabIndex={-1} className="search-result__head">{result.accepted ? s.found : s.notFound}</h1>
      <p className="search-result__who">{who} · <bdi dir="ltr">{similarityText(result.score)}</bdi></p>
      <meter className="visually-hidden" min={-1} max={1} value={result.score} aria-label={v.verify.scoreLabel} />
      <div className="search-result__body">
        <div className="search-result__stage">
          {view?.values ? (
            <PairMoment values={view.values} score={own?.score ?? result.score} threshold={result.threshold}
              provisional={result.threshold_provisional} accepted={own?.accepted ?? false} verdict={s.yourRank(view.rank)}
              explanation={n.shownBeside(view.rank)} words={{ similarity: s.similarity, features: r.features(view.values.probe.length) }}
              probe={<RecordingPlate pcm={probe} rate={rate} values={view.values.probe} label={v.verify.newRecording} shared={VOICE_CAPTURE} />}
              reference={<RecordingPlate pcm={pcmOfWav(view.reference)} rate={rate} values={view.values.reference}
                label={n.yourRecording(view.placement)} />} compact />
          ) : (
            <>
              <GalleryAtRest enrolments={result.enrolments} />
              <p className="search-result__caption">{r.notAmong}</p>
            </>
          )}
        </div>
        <ol className="ranking" aria-label={n.ranking(result.candidates.length, result.enrolments)}>
          {result.candidates.map((candidate) => (
            <li key={candidate.rank} className={[candidate.own ? 'is-own' : '', candidate.accepted ? 'is-above' : ''].filter(Boolean).join(' ') || undefined}>
              <span className="ranking__rank">{candidate.rank}</span>
              <span className="ranking__who">{candidate.own ? n.you : s.otherShort}</span>
              <span className="ranking__score">{similarityText(candidate.score)}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="flow__actions">
        <PillMenu className="primary" label={n.again} items={sources} onChoose={(key) => onAgain(key as VoiceSource)} />
        <button type="button" className="quiet" onClick={onLeave}>{v.back}</button>
        <InfoTip label={s.about} floating>
          <InfoRows rows={rows} />
          {view?.values && <p className="popover__text">{r.ringNote(view.values.probe.length)}</p>}
          <p className="popover__text">{n.privacy}</p>
        </InfoTip>
      </div>
      <AnimatePresence>{toast !== null && <Toast key={toast} text={s.saved} />}</AnimatePresence>
    </section>
  )
}
