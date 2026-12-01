// The face's results in Light Table 3, flow 4 (H22, 2026-12-01). Verification (H49): the new face lands on the first
// plate and the closest enrolled one is beside it, each ringed by its 128 values, and their pair's moment follows
// (embedding/Pair.tsx). Identification (H50): who leads, the score on its rail, the leading candidates anonymous but
// the caller (H18), and the caller's own pair as in 1:1 when it is among them. What only explains is behind the info
// control; the save is a toast.
import { AnimatePresence } from 'motion/react'
import { useEffect, useRef, ViewTransition, type ReactNode } from 'react'
import type { FaceIdentificationResult, FaceSource, FaceVerificationResult } from '../../../shared/bridge'
import { PillMenu } from '../embedding/controls'
import { GalleryAtRest } from '../embedding/Gallery'
import { PairMoment, useSavedToast } from '../embedding/Pair'
import { ValueRing } from '../embedding/rings'
import { similarityText } from '../embedding/values'
import { IconButton, InfoRows, InfoTip, Toast } from '../motion/parts'
import { useSession } from '../session'
import { cardThreshold } from '../thresholdOrigin'
import { withRatios } from '../ui/ratios'
import { FACE_CAPTURE } from './FaceCapture'

/** The source menu of "again": the camera, or an image file (H53). */
export function useSources(): Array<{ key: FaceSource; label: string; detail: string }> {
  const { t } = useSession()
  const m = t.face.menu
  return [
    { key: 'device', label: m.camera, detail: m.cameraDetail },
    { key: 'file', label: m.file, detail: m.fileDetail },
  ]
}

/** A plate with a face as SFace sees it, inside its ring; the new one may arrive from the glass. */
function FacePlate({ image, values, label, shared, drawing }: {
  image: string
  values: readonly number[]
  label: string
  shared?: string | undefined
  drawing?: boolean | undefined
}) {
  const face = <img className="face-plate pair-plate__face" src={`data:image/png;base64,${image}`} alt={label} />
  return (
    <figure className="pair-plate">
      <span className="pair-plate__ring">
        <ValueRing values={values} drawing={drawing} className="is-shown" />
        {shared ? <ViewTransition name={shared} share="vt-plate" default="none">{face}</ViewTransition> : face}
      </span>
      <figcaption>{label}</figcaption>
    </figure>
  )
}

export function FaceVerifyResult({ result, onAgain, onLeave }: {
  result: FaceVerificationResult
  onAgain(source: FaceSource): void
  onLeave(): void
}) {
  const { t } = useSession()
  const f = t.face
  const v = f.verify
  const r = f.result
  const s = t.sampleResult
  const toast = useSavedToast()
  const sources = useSources()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  const values = result.view.values
  const rows: Array<[ReactNode, ReactNode]> = [
    ...result.comparisons.map((comparison): [ReactNode, ReactNode] => [
      v.enrolledImage(comparison.placement),
      <span key="score"><bdi dir="ltr">{similarityText(comparison.score)}</bdi> {comparison.accepted ? f.above : f.notAbove}</span>,
    ]),
    [s.time, v.time(result.duration_ms)],
    [s.source, sourceLine(result.source, result.size, t)],
    [s.threshold, cardThreshold(result, f, t)],
  ]

  return (
    <section className="flow-result face-result">
      <div className="flow-result__top">
        <IconButton icon="back" label={f.back} className="icon-btn--back" onClick={onLeave} />
        <p className="eyebrow">{withRatios(s.verifyEyebrow)} · {t.modalities.face}</p>
      </div>
      <h1 ref={heading} tabIndex={-1} className="visually-hidden">{v.title}</h1>
      {values ? (
        <PairMoment values={values} score={result.score} threshold={result.threshold} provisional={result.threshold_provisional}
          accepted={result.accepted} verdict={result.accepted ? v.match : v.noMatch} explanation={v.score(result.score, result.threshold)}
          words={{ similarity: s.similarity, features: r.features(values.probe.length) }}
          probe={<FacePlate image={result.view.probe} values={values.probe} label={v.newImage} shared={FACE_CAPTURE} />}
          reference={<FacePlate image={result.view.reference} values={values.reference} label={v.enrolledImage(result.view.placement)} />} />
      ) : (
        <p className="face-result__plain" role="status">{result.accepted ? v.match : v.noMatch} · {similarityText(result.score)}</p>
      )}
      <div className="flow__actions">
        <PillMenu className="primary" label={v.again} items={sources} onChoose={(key) => onAgain(key as FaceSource)} />
        <button type="button" className="quiet" onClick={onLeave}>{f.back}</button>
        <InfoTip label={s.about} floating>
          <InfoRows rows={rows} />
          {values && <p className="popover__text">{r.ringNote(values.probe.length)}</p>}
          <p className="popover__text">{f.alignedNote}</p>
        </InfoTip>
      </div>
      <AnimatePresence>{toast !== null && <Toast key={toast} text={s.saved} />}</AnimatePresence>
    </section>
  )
}

function sourceLine(source: FaceSource, size: FaceVerificationResult['size'], t: ReturnType<typeof useSession>['t']): string {
  const files = t.face.files
  return source === 'file' ? files.fromFile(size.decoded[0], size.decoded[1], size.stored[0], size.stored[1]) : files.fromCamera
}

export function FaceIdentifyResult({ result, onAgain, onLeave }: {
  result: FaceIdentificationResult
  onAgain(source: FaceSource): void
  onLeave(): void
}) {
  const { t } = useSession()
  const f = t.face
  const n = f.identify
  const v = f.verify
  const r = f.result
  const s = t.sampleResult
  const toast = useSavedToast()
  const sources = useSources()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  const leader = result.candidates[0]
  const who = !result.accepted ? s.nobodyAbove
    : result.tied_leaders > 1 ? n.tie(result.tied_leaders)
    : leader?.own ? s.leadsYou : s.leadsOther
  const view = result.view
  const rows: Array<[ReactNode, ReactNode]> = [
    [s.gallery, n.gallery(result.enrolments, result.gallery_size)],
    [s.time, v.time(result.duration_ms)],
    [s.source, sourceLine(result.source, result.size, t)],
    [s.threshold, cardThreshold(result, f, t)],
  ]

  return (
    <section className="flow-result search-result face-result">
      <div className="flow-result__top">
        <IconButton icon="back" label={f.back} className="icon-btn--back" onClick={onLeave} />
        <p className="eyebrow">{withRatios(s.identifyEyebrow)} · {t.modalities.face}</p>
      </div>
      <h1 ref={heading} tabIndex={-1} className="search-result__head">{result.accepted ? s.found : s.notFound}</h1>
      <p className="search-result__who">{who} · <bdi dir="ltr">{similarityText(result.score)}</bdi></p>
      <meter className="visually-hidden" min={-1} max={1} value={result.score} aria-label={v.scoreLabel} />
      <div className="search-result__body">
        <div className="search-result__stage">
          {view?.values ? (
            <PairMoment values={view.values} score={ownScore(result)} threshold={result.threshold} provisional={result.threshold_provisional}
              accepted={(result.candidates.find((c) => c.own)?.accepted) ?? false} verdict={s.yourRank(view.rank)}
              explanation={n.shownBeside(view.rank)} words={{ similarity: s.similarity, features: r.features(view.values.probe.length) }}
              probe={<FacePlate image={view.probe} values={view.values.probe} label={v.newImage} shared={FACE_CAPTURE} />}
              reference={<FacePlate image={view.reference} values={view.values.reference} label={n.yourImage(view.placement)} />} compact />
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
        <PillMenu className="primary" label={n.again} items={sources} onChoose={(key) => onAgain(key as FaceSource)} />
        <button type="button" className="quiet" onClick={onLeave}>{f.back}</button>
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

// The caller's own candidate's score, which its pair's products sum to.
function ownScore(result: FaceIdentificationResult): number {
  return result.candidates.find((candidate) => candidate.own)?.score ?? result.score
}
