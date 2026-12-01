// The face's results in Light Table 3, flow 4 (H22, 2026-12-01). Verification (H49): the new face lands on the first
// plate and the closest enrolled one is beside it, each ringed by its 128 values; between them the products of the two
// rings are swept around their own ring while their running sum is counted, and the figure it reaches is the score, the
// cosine similarity, against the threshold on the rail; the verdict follows. Identification (H50): who leads, the score on
// its rail, the leading candidates anonymous but the caller (H18), and the caller's own pair as in 1:1 when it is among
// them. What only explains is behind the info control; the save is a toast.
import { AnimatePresence } from 'motion/react'
import { useEffect, useRef, useState, ViewTransition, type ReactNode, type Ref } from 'react'
import type { FaceIdentificationResult, FaceSource, FaceVerificationResult } from '../../../shared/bridge'
import { PillMenu } from '../embedding/controls'
import { ProductRing, ValueRing } from '../embedding/rings'
import { similarityText } from '../embedding/values'
import { IconButton, InfoRows, InfoTip, Toast } from '../motion/parts'
import { D, ms } from '../motion/time'
import { useSession } from '../session'
import { cardThreshold } from '../thresholdOrigin'
import { Tag } from '../ui/Tag'
import { withRatios } from '../ui/ratios'
import { FACE_CAPTURE } from './FaceCapture'

const SAVED_AFTER = 1200

function useSavedToast() {
  const [toast, setToast] = useState<number | null>(null)
  useEffect(() => {
    const shown = window.setTimeout(() => setToast(Date.now()), ms(SAVED_AFTER))
    return () => window.clearTimeout(shown)
  }, [])
  useEffect(() => {
    if (toast === null) return
    const timer = window.setTimeout(() => setToast(null), ms(D.toastStay))
    return () => window.clearTimeout(timer)
  }, [toast])
  return toast
}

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

/** The rail of a similarity, 0 to 1, with the threshold's tick; its fill is written by the moment. */
function SimilarityRail({ threshold, provisional, fill }: { threshold: number; provisional: boolean; fill: Ref<HTMLElement> }) {
  const { t } = useSession()
  return (
    <div className="match-rail similarity-rail" aria-hidden="true">
      <div className="match-track">
        <div className="match-groove"><i ref={fill} /></div>
        <b style={{ insetInlineStart: `${threshold * 100}%` }} />
      </div>
      <div className="match-ends">
        <span>0</span>
        <span style={{ insetInlineStart: `max(${threshold * 100}%, 6rem)` }}>
          {t.matchAbove(threshold)}
          {provisional && <Tag>{t.fingerprint.provisional}</Tag>}
        </span>
      </div>
    </div>
  )
}

/** The pair and its moment: the two rings, the products swept between them, the verdict when they are summed. */
function PairMoment({ probe, reference, values, score, threshold, provisional, accepted, verdict, explanation, labels, compact = false }: {
  probe: string
  reference: string
  values: { probe: number[]; reference: number[] }
  score: number
  threshold: number
  provisional: boolean
  accepted: boolean
  verdict: ReactNode
  explanation: string
  labels: { probe: string; reference: string }
  /** In 1:N the page's own headline says the verdict; the pair keeps only its figure. */
  compact?: boolean | undefined
}) {
  const { t } = useSession()
  const r = t.face.result
  const figure = useRef<HTMLElement>(null)
  const fill = useRef<HTMLElement>(null)
  const [done, setDone] = useState(false)
  return (
    <div className={['match-result pair-result', accepted ? '' : 'below', compact ? 'is-compact' : ''].filter(Boolean).join(' ')}>
      <div className="match-headline">
        {!compact && <h2 className={done ? 'shown' : undefined}>{verdict}</h2>}
        <p className="match-count" aria-hidden="true">
          <strong ref={figure} dir="ltr">0.000</strong>
          <span>{r.similarity}</span>
        </p>
      </div>
      <p className="visually-hidden" role="status">{done ? `${typeof verdict === 'string' ? verdict : ''} ${explanation}` : ''}</p>
      <div className="pair-stage" dir="ltr" data-done={done ? 'yes' : undefined}>
        <FacePlate image={probe} values={values.probe} label={labels.probe} shared={FACE_CAPTURE} />
        <ProductRing probe={values.probe} reference={values.reference} score={score}
          onSum={(sum) => {
            if (figure.current) figure.current.textContent = similarityText(sum)
            if (fill.current) fill.current.style.transform = `scaleX(${Math.max(0, Math.min(1, sum))})`
          }}
          onDone={() => setDone(true)}>
          <span className="product-ring__label" dir="auto">{r.features(values.probe.length)}</span>
        </ProductRing>
        <FacePlate image={reference} values={values.reference} label={labels.reference} />
      </div>
      <SimilarityRail threshold={threshold} provisional={provisional} fill={fill} />
    </div>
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
    [r.time, v.time(result.duration_ms)],
    [r.source, sourceLine(result.source, result.size, t)],
    [r.threshold, cardThreshold(result, f, t)],
  ]

  return (
    <section className="flow-result face-result">
      <div className="flow-result__top">
        <IconButton icon="back" label={f.back} className="icon-btn--back" onClick={onLeave} />
        <p className="eyebrow">{withRatios(r.verifyEyebrow)} · {t.modalities.face}</p>
      </div>
      <h1 ref={heading} tabIndex={-1} className="visually-hidden">{v.title}</h1>
      {values ? (
        <PairMoment probe={result.view.probe} reference={result.view.reference} values={values} score={result.score}
          threshold={result.threshold} provisional={result.threshold_provisional} accepted={result.accepted}
          verdict={result.accepted ? v.match : v.noMatch} explanation={v.score(result.score, result.threshold)}
          labels={{ probe: v.newImage, reference: v.enrolledImage(result.view.placement) }} />
      ) : (
        <p className="face-result__plain" role="status">{result.accepted ? v.match : v.noMatch} · {similarityText(result.score)}</p>
      )}
      <div className="flow__actions">
        <PillMenu className="primary" label={v.again} items={sources} onChoose={(key) => onAgain(key as FaceSource)} />
        <button type="button" className="quiet" onClick={onLeave}>{f.back}</button>
        <InfoTip label={r.about} floating>
          <InfoRows rows={rows} />
          {values && <p className="popover__text">{r.ringNote(values.probe.length)}</p>}
          <p className="popover__text">{f.alignedNote}</p>
        </InfoTip>
      </div>
      <AnimatePresence>{toast !== null && <Toast key={toast} text={r.saved} />}</AnimatePresence>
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
  const toast = useSavedToast()
  const sources = useSources()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  const leader = result.candidates[0]
  const who = !result.accepted ? r.nobodyAbove
    : result.tied_leaders > 1 ? n.tie(result.tied_leaders)
    : leader?.own ? r.leadsYou : r.leadsOther
  const view = result.view
  const rows: Array<[ReactNode, ReactNode]> = [
    [r.gallery, n.gallery(result.enrolments, result.gallery_size)],
    [r.time, v.time(result.duration_ms)],
    [r.source, sourceLine(result.source, result.size, t)],
    [r.threshold, cardThreshold(result, f, t)],
  ]

  return (
    <section className="flow-result search-result face-result">
      <div className="flow-result__top">
        <IconButton icon="back" label={f.back} className="icon-btn--back" onClick={onLeave} />
        <p className="eyebrow">{withRatios(r.identifyEyebrow)} · {t.modalities.face}</p>
      </div>
      <h1 ref={heading} tabIndex={-1} className="search-result__head">{result.accepted ? r.found : r.notFound}</h1>
      <p className="search-result__who">{who} · <bdi dir="ltr">{similarityText(result.score)}</bdi></p>
      <meter className="visually-hidden" min={-1} max={1} value={result.score} aria-label={v.scoreLabel} />
      <div className="search-result__body">
        <div className="search-result__stage">
          {view?.values ? (
            <PairMoment probe={view.probe} reference={view.reference} values={view.values} score={ownScore(result)}
              threshold={result.threshold} provisional={result.threshold_provisional} accepted={(result.candidates.find((c) => c.own)?.accepted) ?? false}
              verdict={r.yourRank(view.rank)} explanation={n.shownBeside(view.rank)}
              labels={{ probe: v.newImage, reference: n.yourImage(view.placement) }} compact />
          ) : (
            <>
              <div className="face-gallery is-done" aria-hidden="true">
                <div className="gallery">
                  {Array.from({ length: Math.min(result.enrolments, 30) }, (_, index) => (
                    <span key={index} className={index === 0 ? 'gallery__plate is-done is-leader' : 'gallery__plate is-done'} />
                  ))}
                </div>
              </div>
              <p className="search-result__caption">{r.notAmong}</p>
            </>
          )}
        </div>
        <ol className="ranking" aria-label={n.ranking(result.candidates.length, result.enrolments)}>
          {result.candidates.map((candidate) => (
            <li key={candidate.rank} className={[candidate.own ? 'is-own' : '', candidate.accepted ? 'is-above' : ''].filter(Boolean).join(' ') || undefined}>
              <span className="ranking__rank">{candidate.rank}</span>
              <span className="ranking__who">{candidate.own ? n.you : r.otherShort}</span>
              <span className="ranking__score">{similarityText(candidate.score)}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="flow__actions">
        <PillMenu className="primary" label={n.again} items={sources} onChoose={(key) => onAgain(key as FaceSource)} />
        <button type="button" className="quiet" onClick={onLeave}>{f.back}</button>
        <InfoTip label={r.about} floating>
          <InfoRows rows={rows} />
          {view?.values && <p className="popover__text">{r.ringNote(view.values.probe.length)}</p>}
          <p className="popover__text">{n.privacy}</p>
        </InfoTip>
      </div>
      <AnimatePresence>{toast !== null && <Toast key={toast} text={r.saved} />}</AnimatePresence>
    </section>
  )
}

// The caller's own candidate's score, which its pair's products sum to.
function ownScore(result: FaceIdentificationResult): number {
  return result.candidates.find((candidate) => candidate.own)?.score ?? result.score
}
