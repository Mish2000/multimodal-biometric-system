// H41: one fresh capture, a bounded gallery search and an anonymous ranked result. In Light Table 3 (flow 2,
// 2026-11-30) the scan is the column beside the scanner's glass; while the gallery is searched the glass moves aside
// and one small anonymous plate per enrolment lights as the search reaches it, by the server's own progress; the result
// names the verdict and who leads, lists the leading candidates, and draws the caller's own print when it is among them
// (H18, H45). What only explains is behind info controls.
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, ViewTransition, type ReactNode } from 'react'
import type { Check, FingerprintAlgorithm, IdentificationEvent, IdentificationResult } from '../../../shared/bridge'
import { countsPoints } from '../../../shared/bridge'
import { IconButton, InfoRows, InfoTip, Toast } from '../motion/parts'
import { D, ms, spring, tween } from '../motion/time'
import { useSession } from '../session'
import { errorText } from '../texts'
import { provisionalText } from '../thresholdOrigin'
import { Notice } from '../ui/Notice'
import { Tag } from '../ui/Tag'
import { withRatios } from '../ui/ratios'
import { captureOf, captureTime, type LastCapture } from './capture'
import { move } from './flow'
import { Checks } from './checks'
import { MatchStageView, railOf } from './MatchResult'
import { MatchView } from './MatchView'
import { decodedCapture } from './relief'
import { Quality, ScanHead, ScanLayout, ScanPlate, qualityOf } from './Scan'
import { stageSupported } from './stage'

type Phase = 'starting' | 'preparing' | 'place' | 'checking' | 'lift' | 'extracting' | 'searching' | 'saving' | 'identified' | 'failed' | 'cancelled'
interface Run {
  phase: Phase
  latest: { image: string; checks: Check[] } | null
  fresh: boolean
  refused: boolean
  rejection: string
  completed: number
  total: number
  enrolments: number
  prepared: number
  preparationTotal: number
  minimum: number
  error: string
  result: IdentificationResult | null
}
const START: Run = { phase: 'starting', latest: null, fresh: false, refused: false, rejection: '', completed: 0, total: 0, enrolments: 0,
  prepared: 0, preparationTotal: 0, minimum: 35, error: '', result: null }
const startOf = (reuse: LastCapture | null): Run => reuse === null ? START : { ...START, latest: { image: reuse.image, checks: reuse.checks } }
/** At most this many anonymous plates stand for the gallery's enrolments. */
const PLATES = 30

export function Identification({ enrolled, algorithm, reuse = null, onLeave, onChangeMethod }: {
  enrolled: boolean
  algorithm: FingerprintAlgorithm
  /** H59: the earlier capture this screen's first run searches again instead of scanning. */
  reuse?: LastCapture | null
  onLeave: () => void
  onChangeMethod: (capture: LastCapture | null) => void
}) {
  const { t, call, language } = useSession()
  const f = t.fingerprint
  const i = f.identification
  const s = f.scan
  const c = f.capture
  const [run, setRun] = useState<Run>(() => startOf(reuse))
  const [attempt, setAttempt] = useState(0)
  const [stopping, setStopping] = useState(false)
  const [toast, setToast] = useState<number | null>(null)
  const control = useRef<string | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  const identified = run.phase === 'identified'
  const failed = run.phase === 'failed'
  const cancelled = run.phase === 'cancelled'
  useEffect(() => {
    heading.current?.focus()
  }, [identified, failed, cancelled])
  useEffect(() => {
    if (toast === null) return
    const timer = window.setTimeout(() => setToast(null), ms(D.toastStay))
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (!enrolled) return
    const runId = crypto.randomUUID()
    control.current = runId
    const reusing = attempt === 0 ? reuse : null
    let active = true
    let finished = false
    let started = false
    let saved = 0
    let image = reusing?.image ?? null
    setRun(startOf(reusing))
    setStopping(false)
    const fail = (code: string) => {
      finished = true
      setStopping(false)
      move('side', () => setRun((current) => ({ ...current, phase: code === 'cancelled' ? 'cancelled' : 'failed', error: code })))
    }
    const stop = window.mbs.onIdentification(runId, (event: IdentificationEvent) => {
      if (!active || finished) return
      switch (event.type) {
        case 'started':
          setRun((current) => ({ ...current, total: event.gallery_size, enrolments: event.enrolments, minimum: event.quality_minimum }))
          break
        case 'preparing_templates':
          setRun((current) => ({ ...current, phase: 'preparing', prepared: event.completed, preparationTotal: event.total }))
          break
        case 'place':
        case 'checking':
        case 'lift':
        case 'extracting':
        case 'saving':
          setRun((current) => ({ ...current, phase: event.type }))
          break
        case 'rejected':
          image = event.image
          setRun((current) => ({ ...current, latest: event, fresh: true, refused: true, rejection: f.rejected(event.score, event.minimum) }))
          break
        case 'captured':
          // H59: a capture searched again keeps the checks it passed when it was taken.
          image = event.image
          setRun((current) => ({ ...current, rejection: '', refused: false, fresh: !event.reused,
            latest: event.reused && reusing ? { image: event.image, checks: reusing.checks } : event }))
          break
        case 'searching':
          setRun((current) => ({ ...current, phase: 'searching', completed: event.completed, total: event.total }))
          break
        case 'identified': {
          finished = true
          setStopping(false)
          const land = () => {
            if (!active) return
            move('forward', () => setRun((current) => ({ ...current, phase: 'identified', result: event })))
            saved = window.setTimeout(() => setToast(Date.now()), ms(1200))
          }
          const view = event.match_view
          if (view && image && stageSupported()) void Promise.all([decodedCapture(image), decodedCapture(view.reference_image)]).then(land, land)
          else land()
          break
        }
        case 'failed':
          fail(event.error)
          break
      }
    })
    // H35, H41: development effect replay must not start a second scan.
    queueMicrotask(() => {
      if (!active) return
      started = true
      void window.mbs.identifyFingerprint(runId, algorithm, reusing?.attemptId).then((answer) => {
        if (!active || finished || answer.ok) return
        fail(answer.error)
        if (answer.status === 401) void call('me')
      })
    })
    return () => {
      active = false
      window.clearTimeout(saved)
      stop()
      if (started && !finished) window.mbs.cancelIdentification(runId)
      control.current = null
    }
    // Language and theme changes do not restart capture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrolled, attempt, algorithm])

  const reusing = attempt === 0 && reuse !== null
  const methodName = f.methodNames[algorithm] ?? algorithm
  const scoreLabel = countsPoints(algorithm) ? f.verification.score : f.verification.pores
  const result = run.result
  const ended = result !== null || failed || cancelled
  const error = i.errors[run.error] ?? f.verification.errors[run.error] ?? f.errors[run.error]
    ?? errorText({ ok: false, status: 0, error: run.error }, t)
  const needsEnrolment = !enrolled || run.error === 'not_enrolled'
  const again = () => move('side', () => {
    setToast(null)
    setRun(START)
    setAttempt((value) => value + 1)
  })

  // The result's details, behind its info control: the decision, the gallery, the time, the threshold's origin, and
  // the capture with its checks.
  const details = (result: IdentificationResult): Array<[ReactNode, ReactNode]> => {
    const decision = <>{i.decision(result.score, result.threshold)}{result.tied_leaders > 1 ? <> {i.tie(result.tied_leaders)}</> : null}</>
    const gallery = <>{i.gallery(result.enrolments, result.gallery_size)} {i.privacy}</>
    const origin = <><bdi>{result.threshold_origin}</bdi>{result.threshold_provisional ? <> {provisionalText(result, t)}</> : null}</>
    const rows: Array<[ReactNode, ReactNode]> = [
      [f.result.decision, decision],
      [f.result.gallery, gallery],
      [f.verification.duration, f.verification.seconds(result.duration_ms)],
      [f.verification.origin, origin],
      [f.verification.at, new Date(result.at).toLocaleString(language === 'he' ? 'he-IL' : 'en-GB')],
    ]
    if (run.latest) {
      const capture = (
        <>
          <Checks checks={run.latest.checks} />
          {result.capture.reused && reuse && (
            <span className="capture-same">{c.same(captureTime(result.capture.at, language),
              f.methodNames[reuse.compared[0] ?? reuse.algorithm] ?? reuse.algorithm)}</span>
          )}
        </>
      )
      rows.push([f.result.capture, capture])
    }
    return rows
  }

  let screen: ReactNode
  if (result !== null) {
    const leader = result.candidates[0]
    const verdict = result.accepted ? i.foundShort : i.notFoundShort
    const who = result.tied_leaders > 1 ? i.tieShort(result.tied_leaders)
      : leader === undefined ? ''
      : leader.own ? i.yourFinger(f.fingers[leader.finger ?? 0] ?? '') : i.otherUser
    const view = result.match_view
    const drawing = stageSupported() && view !== undefined && run.latest !== null
    const rail = railOf(result.score, result.threshold)
    screen = (
      <section className="flow-result search-result">
        <div className="flow-result__top">
          <IconButton icon="back" label={f.back} className="icon-btn--back" onClick={onLeave} />
          <p className="eyebrow">{withRatios(i.eyebrow)} · <span className="latin">{methodName}</span></p>
        </div>
        <h1 ref={heading} tabIndex={-1} className="visually-hidden">{i.title}</h1>
        <div className={result.accepted ? 'match-result search-result__head' : 'match-result below search-result__head'}>
          <div className="match-headline">
            <div>
              <h2 className="shown">{verdict}</h2>
              {result.accepted && who && <p className="search-result__who">{who}</p>}
            </div>
            <p className="match-count" aria-hidden="true">
              <strong>{result.score}</strong>
              <span>{scoreLabel}</span>
            </p>
          </div>
          <meter className="visually-hidden" aria-label={scoreLabel} min={0} max={Math.round(rail)} value={result.score} />
          <p className="visually-hidden" role="status">{`${verdict}. ${result.accepted && who ? `${who}. ` : ''}${i.decision(result.score, result.threshold)}`}</p>
          <div className="match-rail" aria-hidden="true">
            <div className="match-track">
              <div className="match-groove"><i style={{ ['--fill' as string]: String(Math.min(1, result.score / rail)) }} /></div>
              <b style={{ insetInlineStart: `${(result.threshold / rail) * 100}%` }} />
            </div>
            <div className="match-ends">
              <span>0</span>
              <span style={{ insetInlineStart: `max(${(result.threshold / rail) * 100}%, 6rem)` }}>
                {f.verification.threshold(result.threshold)}
                {result.threshold_provisional && <Tag>{f.provisional}</Tag>}
              </span>
            </div>
          </div>
        </div>
        <div className="search-result__body">
          <div className="search-result__stage">
            {view && run.latest ? (
              <>
                {drawing ? (
                  <MatchStageView image={run.latest.image} view={view} threshold={result.threshold} accepted={result.accepted}
                    algorithm={result.algorithm} shared />
                ) : <MatchView view={view} image={run.latest.image} algorithm={result.algorithm} />}
                <p className="search-result__caption">{i.drawing(f.fingers[view.finger] ?? '', view.rank)}</p>
              </>
            ) : (
              <>
                <div className="search-stage is-done">
                  <div className="search-stage__probe">
                    <ScanPlate image={run.latest?.image ?? null} sensing={false} develop={false} shared />
                  </div>
                  <Gallery enrolments={result.enrolments} lit={PLATES} />
                </div>
                <p className="search-result__caption">{i.noDrawingShort}</p>
              </>
            )}
          </div>
          <ol className="ranking" aria-label={i.rankingTitle}>
            {result.candidates.map((candidate) => (
              <li key={candidate.rank} className={[candidate.own ? 'is-own' : '', candidate.accepted ? 'is-above' : ''].filter(Boolean).join(' ') || undefined}>
                <span className="ranking__rank">{candidate.rank}</span>
                <span className="ranking__who">{candidate.own ? i.yourFinger(f.fingers[candidate.finger ?? 0] ?? '') : i.otherUser}</span>
                <span className="ranking__score">{candidate.score}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="flow__actions">
          <button type="button" className="primary" onClick={again}>{i.again}</button>
          <button type="button" className="secondary" onClick={() => {
            // H59: keep the result's capture, which another method may search again.
            onChangeMethod(run.latest ? captureOf(result, run.latest, reuse) : null)
          }}>{f.verification.changeMethod}</button>
          <InfoTip label={f.result.about} floating>
            <InfoRows rows={details(result)} />
          </InfoTip>
        </div>
        <AnimatePresence>{toast !== null && <Toast key={toast} text={f.verification.saved} />}</AnimatePresence>
      </section>
    )
  } else {
    const phase = run.phase
    const title = needsEnrolment ? i.title
      : stopping ? s.stopping
      : phase === 'failed' ? i.title
      : phase === 'cancelled' ? i.cancelled.replace(/\.$/, '')
      : phase === 'starting' ? (reusing ? s.same : s.gallery)
      : phase === 'preparing' ? s.preparing(methodName)
      : phase === 'place' ? s.placeAny
      : phase === 'checking' ? s.checking
      : phase === 'lift' ? s.lift
      : phase === 'extracting' ? s.extracting
      : phase === 'searching' ? s.searching(run.completed, run.total)
      : s.saving
    const line = phase === 'preparing' ? s.preparingLine(run.prepared, run.preparationTotal)
      : reusing && reuse && !ended && phase !== 'searching' ? c.title(captureTime(reuse.takenAt, language))
      : undefined
    const stages: Record<Phase, number> = {
      starting: reusing ? 2 : 0, preparing: -1, place: 0, lift: 0, checking: 1, extracting: 2, searching: 2,
      saving: 3, identified: 3, failed: -1, cancelled: -1,
    }
    const searching = phase === 'extracting' || phase === 'searching' || phase === 'saving'
    const lit = phase === 'saving' ? PLATES : phase === 'searching' && run.total > 0 ? run.completed / run.total : 0
    screen = (
      <ScanLayout className="search" column={<>
        <ScanHead ref={heading} eyebrow={`${i.eyebrow} · ${methodName}`} steps={i.stages} label={i.title}
          current={ended ? -1 : stages[phase]} reached={(index) => index < stages[phase]} title={title} line={line}
          refusal={run.rejection || undefined} />
        <Quality score={qualityOf(run.latest?.checks)} minimum={run.minimum} />
        {/* The gallery's plates are a picture; its progress is read from these. */}
        {phase === 'preparing' && <progress className="visually-hidden" max={run.preparationTotal} value={run.prepared} aria-label={i.preparationProgress} />}
        {phase === 'searching' && run.total > 0 && <progress className="visually-hidden" max={run.total} value={run.completed} aria-label={i.progress} />}
        {needsEnrolment ? <Notice still>{i.enrolFirst}</Notice> : failed && <Notice tone="alert" role="alert">{error}</Notice>}
        <div className="flow__actions">
          {needsEnrolment ? (
            <button type="button" className="primary" onClick={onLeave}>{i.enrol}</button>
          ) : ended ? (
            <>
              <button type="button" className="primary" onClick={again}>{f.tryAgain}</button>
              <button type="button" className="quiet" onClick={onLeave}>{f.back}</button>
            </>
          ) : (
            <button type="button" className="secondary" disabled={stopping || phase === 'saving'} onClick={() => {
              if (control.current) {
                setStopping(true)
                window.mbs.cancelIdentification(control.current)
              }
            }}>{f.cancel}</button>
          )}
        </div>
      </>} stage={
        <div className={searching ? 'search-stage is-searching' : 'search-stage'}>
          <motion.div layout transition={spring('layout')} className="search-stage__probe">
            <ScanPlate image={run.latest?.image ?? null} refused={run.refused} develop={run.fresh} checks={run.latest?.checks}
              sensing={!stopping && (phase === 'place' || phase === 'lift')} shared />
          </motion.div>
          <AnimatePresence>
            {searching && run.enrolments > 0 && (
              <motion.div key="gallery" className="search-stage__gallery" initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: tween(D.enter, undefined, 120) }} exit={{ opacity: 0, transition: tween(D.exit) }}>
                <Gallery enrolments={run.enrolments} lit={lit <= 1 ? Math.round(lit * Math.min(run.enrolments, PLATES)) : lit} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      } />
    )
  }

  return (
    <ViewTransition key={result !== null ? `result-${result.attempt_id}` : `scan-${attempt}`} enter="vt-route-in" exit="vt-route-out" default="none">
      <div className="view">{screen}</div>
    </ViewTransition>
  )
}

/** The gallery: one small anonymous plate per enrolment, lit once the search has reached it (H18). */
function Gallery({ enrolments, lit }: { enrolments: number; lit: number }) {
  const shown = Math.min(enrolments, PLATES)
  return (
    <div className="gallery" aria-hidden="true">
      {Array.from({ length: shown }, (_, index) => (
        <span key={index} className={index < lit ? 'gallery__plate is-done' : 'gallery__plate'} />
      ))}
      {enrolments > PLATES && <span className="gallery__more">+{enrolments - PLATES}</span>}
    </div>
  )
}
