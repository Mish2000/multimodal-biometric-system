// The combined test's result (H60) in Light Table 3, flow 5 (H22, 2026-12-02), as the face's and the voice's results
// are: a top line, the verdict as the headline with one line under it, the figure, and the object in the middle. The
// test's samples land on their plates from the tray (the face and the recording inside the rings of their values), and
// their points add up on one rail of 100: each modality in turn pours its points into the rail where the last one
// ended, the figure counts the sum, the threshold's tick lights once the sum passes it, and the verdict follows. A
// modality not in the test says nothing either way, half of its weight (H60), and shows so. In 1:N the leading people
// follow as short rails of their own, others without a name (H18). The details are behind the info control.
import { animate, AnimatePresence } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, ViewTransition, type ReactNode, type RefObject } from 'react'
import type { FusionModality, FusionPart, FusionResult } from '../../../shared/bridge'
import { PillMenu } from '../embedding/controls'
import { useSavedToast } from '../embedding/Pair'
import { ValueRing } from '../embedding/rings'
import { viewTransitionDone } from '../fingerprint/flow'
import type { Weights } from '../frame/known'
import { IconButton, InfoRows, InfoTip, Toast } from '../motion/parts'
import { EASE, ms, useReduced } from '../motion/time'
import { useSession } from '../session'
import type { Texts } from '../texts'
import { Plate } from '../ui/Plate'
import { Tag } from '../ui/Tag'
import { withRatios } from '../ui/ratios'
import { VoicePlate } from '../voice/VoicePlate'
import type { Taken } from './FusionSteps'
import { bezier, capital, ORDER, sampleName } from './shared'

const PIECE = 300 // each modality pours its points into the rail
const BETWEEN = 80 // the next one follows
const FINISH = 150 // a press or Escape plays out the rest
const pour = bezier(EASE.out)

export interface Piece {
  modality: FusionModality
  points: number
  weight: number
  /** Not in the test: it says nothing either way, half of its weight (H60). */
  neutral: boolean
  part: FusionPart | null
}

/** Every modality of the policy in the rail's order: the test's own with their points, the others as saying nothing. */
export function piecesOf(parts: FusionPart[], weights: Weights, points?: Partial<Record<FusionModality, number>>): Piece[] {
  return ORDER.map((modality) => {
    const part = parts.find((each) => each.modality === modality) ?? null
    const weight = part?.weight ?? weights[modality]
    const own = points ? points[modality] : part?.points
    return { modality, points: part === null || own === undefined ? weight / 2 : own, weight, neutral: part === null, part }
  })
}

export function figureText(value: number, t: Texts, digits = 1): string {
  return value.toLocaleString(t.dateLocale, { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

function factorText(log10: number, t: Texts): string {
  const x = 10 ** log10
  const shown = x >= 1000 ? Number(x.toPrecision(2)) : x >= 10 ? Math.round(x) : Math.round(x * 10) / 10
  return shown.toLocaleString(t.dateLocale)
}

export function FusionResultView({ result, taken, weights, rate, fingers, onAgain, onLeave }: {
  result: FusionResult
  taken: Taken
  weights: Weights
  rate: number
  /** The enrolled fingers, for "Test again" in 1:1, the test's own first. */
  fingers: number[]
  onAgain(finger: number | null): void
  onLeave(): void
}) {
  const { t } = useSession()
  const fu = t.fusion
  const r = fu.result
  const reduced = useReduced()
  const toast = useSavedToast()
  const heading = useRef<HTMLHeadingElement>(null)
  const figure = useRef<HTMLElement>(null)
  const tick = useRef<HTMLElement>(null)
  const fills = useRef<Array<HTMLElement | null>>([])
  const shares = useRef<Array<HTMLElement | null>>([])
  const [done, setDone] = useState(false)
  const identify = result.mode === 'identify'
  const pieces = piecesOf(result.parts, weights)
  const fingerprint = result.parts.find((part) => part.modality === 'fingerprint')
  const people = result.people ?? 0
  const candidates = result.candidates ?? []

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])

  // The moment: written straight to the elements, frame by frame, as the 1:1 stages are; React keeps only the end.
  useLayoutEffect(() => {
    const starts = pieces.map((_, index) => index * (PIECE + BETWEEN))
    const length = (starts[starts.length - 1] ?? 0) + PIECE
    const show = (now: number) => {
      let sum = 0
      pieces.forEach((piece, index) => {
        const progress = pour(Math.min(1, Math.max(0, (now - (starts[index] ?? 0)) / PIECE)))
        sum += piece.points * progress
        fills.current[index]?.style.setProperty('transform', `scaleX(${progress})`)
        const share = shares.current[index]
        if (share) share.textContent = figureText(piece.points * progress, t)
      })
      const shown = now >= length ? result.score : sum
      if (figure.current) figure.current.textContent = figureText(shown, t)
      tick.current?.classList.toggle('is-passed', shown > result.threshold)
    }
    let active = true
    let running: { stop(): void } | null = null
    let current = 0
    const end = () => {
      if (!active) return
      show(length)
      setDone(true)
    }
    if (reduced) {
      end()
      return () => {
        active = false
      }
    }
    show(0)
    const play = (from: number, duration: number) => {
      running?.stop()
      running = animate(from, length, {
        duration: ms(duration) / 1000,
        ease: 'linear',
        onUpdate: (value) => {
          current = value
          show(value)
        },
        onComplete: end,
      })
    }
    // The pour starts once the samples have landed; a press or Escape plays out the rest within 150 ms.
    void viewTransitionDone().then(() => {
      if (active) play(0, length)
    })
    const skip = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return
      if (current < length) play(current, FINISH)
    }
    window.addEventListener('keydown', skip)
    window.addEventListener('pointerdown', skip)
    return () => {
      active = false
      running?.stop()
      window.removeEventListener('keydown', skip)
      window.removeEventListener('pointerdown', skip)
    }
    // One moment per result; the language changes only the words.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced])

  const verdict = identify
    ? result.accepted ? (result.leader?.own ? r.found : r.foundOther) : r.notFound
    : result.accepted ? r.accepted : r.rejected
  const factor = factorText(result.evidence, t)
  const explanation = identify
    ? result.accepted ? (result.leader?.own ? r.leadYou(people) : r.leadOther(people)) : r.leadNone(people, result.threshold)
    : result.accepted ? r.explain(result.threshold) : r.explainLow(result.threshold)
  const rescued = fingerprint !== undefined && result.accepted && !fingerprint.accepted
  const stopped = fingerprint !== undefined && !result.accepted && fingerprint.accepted
  const tied = identify && (result.tied_leaders ?? 1) > 1
  const eyebrow = identify || !result.finger ? fu.modes[result.mode] : `${fu.modes[result.mode]} · ${t.fingerprint.fingers[result.finger] ?? ''}`
  const thresholdOf = (part: FusionPart) => part.threshold.toLocaleString(t.dateLocale, { maximumFractionDigits: 3 })

  const rows: Array<[ReactNode, ReactNode]> = [
    ...pieces.map((piece): [ReactNode, ReactNode] => [
      t.modalities[piece.modality],
      piece.part === null ? r.neutralLine(figureText(piece.points, t), piece.weight) : (
        <span key={piece.modality}>
          {r.own[piece.modality]!(piece.modality === 'fingerprint' ? figureText(piece.part.score, t, 0) : figureText(piece.part.score, t, 3),
            piece.part.accepted, thresholdOf(piece.part))}
          {' · '}{r.pointsLine(figureText(piece.points, t), piece.weight)}
          {piece.part.provisional && <> <Tag>{r.provisional}</Tag></>}
        </span>
      ),
    ]),
    [r.together, r.togetherLine(factor)],
    [r.time, r.seconds(figureText(result.duration_ms / 1000, t, 2))],
    [r.policy, r.version(result.policy)],
    ...(identify ? [[r.people, r.peopleLine(people)] as [ReactNode, ReactNode]] : []),
  ]
  const notes = [
    rescued && fingerprint ? r.rescuedText(thresholdOf(fingerprint)) : '',
    stopped && fingerprint ? r.stoppedText(thresholdOf(fingerprint)) : '',
    !result.accepted && fingerprint !== undefined && fingerprint.evidence <= 0 && result.parts.some((part) => part.modality !== 'fingerprint' && part.evidence > 0)
      ? r.rejectedWhy : '',
    tied ? r.tieText : '',
  ].filter(Boolean)

  const ordered = result.finger && fingers.includes(result.finger) ? [result.finger, ...fingers.filter((each) => each !== result.finger)] : fingers
  const again = identify ? (
    <button type="button" className="primary" onClick={() => onAgain(null)}><span>{withRatios(r.identifyAgain)}</span></button>
  ) : ordered.length > 1 ? (
    <PillMenu className="primary" label={r.again} items={ordered.map((finger) => ({
      key: String(finger), label: capital(t.fingerprint.fingers[finger] ?? '', t.dateLocale), current: finger === result.finger,
    }))} onChoose={(key) => onAgain(Number(key))} />
  ) : (
    <button type="button" className="primary" onClick={() => onAgain(result.finger ?? ordered[0] ?? null)}>{r.again}</button>
  )

  return (
    <section className={identify ? 'flow-result fusion-result is-search' : 'flow-result fusion-result'}>
      <div className="flow-result__top">
        <IconButton icon="back" label={fu.back} className="icon-btn--back" onClick={onLeave} />
        <p className="eyebrow">{withRatios(eyebrow)}</p>
      </div>
      <h1 ref={heading} tabIndex={-1} className="visually-hidden">{r.title}</h1>
      <div className={result.accepted ? 'match-result fusion-moment' : 'match-result fusion-moment below'} data-done={done ? 'yes' : undefined}>
        <div className="match-headline">
          <div className="fusion-moment__words">
            <h2 className={done ? 'shown' : undefined}>{verdict}</h2>
            <p className={done ? 'match-later shown' : 'match-later'}>
              <span>{explanation}</span>
              {rescued && <Tag>{r.rescued}</Tag>}
              {stopped && <Tag>{r.stopped}</Tag>}
              {tied && <Tag>{r.tie}</Tag>}
            </p>
          </div>
          <p className="match-count" aria-hidden="true">
            <strong ref={figure} dir="ltr">{figureText(result.score, t)}</strong>
            <span>{r.of100}</span>
          </p>
        </div>
        <p className="visually-hidden" role="status">{done ? `${verdict}. ${figureText(result.score, t)} ${r.of100}. ${explanation}` : ''}</p>
        <div className="fusion-body">
          <div className="fusion-main">
            <div className="fusion-samples">
              {pieces.map((piece, index) => (
                <Sample key={piece.modality} piece={piece} taken={taken} rate={rate} share={(element) => { shares.current[index] = element }} />
              ))}
            </div>
            <ScoreRail pieces={pieces} threshold={result.threshold} fills={fills} tick={tick} />
          </div>
          {identify && candidates.length > 0 && (
            <ol className="ranking fusion-ranking" aria-label={r.ranking(candidates.length)}>
              {candidates.map((candidate) => (
                <li key={candidate.rank} className={[candidate.own ? 'is-own' : '', candidate.accepted ? 'is-above' : ''].filter(Boolean).join(' ') || undefined}>
                  <span className="ranking__rank">{candidate.rank}</span>
                  <span className="ranking__who">
                    {candidate.own ? (candidate.finger ? `${r.you} · ${t.fingerprint.fingers[candidate.finger] ?? ''}` : r.you) : r.other}
                  </span>
                  <span className="ranking__score">{figureText(candidate.score, t)}</span>
                  <MiniRail pieces={piecesOf(result.parts, weights, candidate.points)} threshold={result.threshold} below={!candidate.accepted} />
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
      <div className="flow__actions">
        {again}
        <button type="button" className="quiet" onClick={onLeave}>{fu.back}</button>
        <InfoTip label={r.about} floating>
          <InfoRows rows={rows} />
          {notes.map((note) => <p key={note} className="popover__text">{note}</p>)}
        </InfoTip>
      </div>
      <AnimatePresence>{toast !== null && <Toast key={toast} text={r.saved} />}</AnimatePresence>
    </section>
  )
}

/** A sample of the test on its plate: the face and the recording inside the rings of their values, the print on its
 * own; under it, the points it gave of its weight. A modality not in the test is an empty plate saying nothing. */
function Sample({ piece, taken, rate, share }: { piece: Piece; taken: Taken; rate: number; share: (element: HTMLElement | null) => void }) {
  const { t } = useSession()
  const r = t.fusion.result
  const name = t.modalities[piece.modality] ?? ''
  const values = piece.part?.values
  let plate: ReactNode = null
  if (!piece.neutral) {
    if (piece.modality === 'fingerprint' && taken.print) plate = <span className="fusion-sample__print"><Plate image={taken.print} size={240} fill label={r.sample.fingerprint} /></span>
    else if (piece.modality === 'face' && taken.face) plate = <img className="face-plate pair-plate__face" src={`data:image/png;base64,${taken.face.aligned}`} alt={r.sample.face} />
    else if (piece.modality === 'voice' && taken.voice) plate = <VoicePlate pcm={taken.voice.pcm} rate={rate} label={r.sample.voice} playable className="pair-plate__voice" />
  }
  return (
    <figure className="fusion-sample" data-modality={piece.modality} data-neutral={piece.neutral ? 'yes' : undefined}>
      <span className="pair-plate__ring">
        {values && values.length > 0 && <ValueRing values={values} className="is-shown" />}
        {plate === null ? <span className="fusion-sample__empty" aria-hidden="true" />
          : <ViewTransition name={sampleName(piece.modality)} share="vt-plate" default="none">{plate}</ViewTransition>}
      </span>
      <figcaption>
        <span className="fusion-sample__name">{piece.neutral ? r.notInTest(name) : name}</span>
        <span className="fusion-sample__points">
          <b ref={share} dir="ltr">{figureText(piece.points, t)}</b> {r.ofWeight(piece.weight)}
        </span>
      </figcaption>
    </figure>
  )
}

/** The rail of 100: the modalities' points one after another, a neutral one dashed, and the threshold's tick. */
function ScoreRail({ pieces, threshold, fills, tick }: {
  pieces: Piece[]
  threshold: number
  fills: RefObject<Array<HTMLElement | null>>
  tick: RefObject<HTMLElement | null>
}) {
  const { t } = useSession()
  const starts = pieces.map((_, index) => pieces.slice(0, index).reduce((sum, piece) => sum + piece.points, 0))
  return (
    <div className="match-rail fusion-rail" aria-hidden="true">
      <div className="match-track">
        <div className="match-groove">
          {pieces.map((piece, index) => (
            <span key={piece.modality} ref={(element) => { fills.current[index] = element }} className="fusion-rail__piece"
              data-modality={piece.modality} data-neutral={piece.neutral ? 'yes' : undefined}
              style={{ insetInlineStart: `${starts[index]}%`, width: `${piece.points}%` }} />
          ))}
        </div>
        <b ref={tick} style={{ insetInlineStart: `${threshold}%` }} />
      </div>
      <div className="match-ends">
        <span>0</span>
        <span style={{ insetInlineStart: `${threshold}%` }}>{t.fusion.result.accept(threshold)}</span>
        <span className="fusion-rail__end">100</span>
      </div>
    </div>
  )
}

/** A leading person's points as a short rail against the threshold (1:N), drawn at once. */
function MiniRail({ pieces, threshold, below }: { pieces: Piece[]; threshold: number; below: boolean }) {
  const starts = pieces.map((_, index) => pieces.slice(0, index).reduce((sum, piece) => sum + piece.points, 0))
  return (
    <span className={below ? 'mini-rail below' : 'mini-rail'} aria-hidden="true">
      {pieces.map((piece, index) => (
        <span key={piece.modality} className="fusion-rail__piece" data-modality={piece.modality} data-neutral={piece.neutral ? 'yes' : undefined}
          style={{ insetInlineStart: `${starts[index]}%`, width: `${piece.points}%` }} />
      ))}
      <b style={{ insetInlineStart: `${threshold}%` }} />
    </span>
  )
}
