// The one-capture verification flow (H15, H35). Progress follows real server events; a result appears only after
// persistence. A fresh run id prevents a cancelled operation from updating the next one. In Light Table 3 (flow 2,
// 2026-11-30) the scan is a column beside the scanner's glass, and the result is the stage the capture flies to; every
// change between them is a change of screen, and what only explains is behind info controls.
import { AnimatePresence } from 'motion/react'
import { useEffect, useRef, useState, ViewTransition, type ReactNode } from 'react'
import type { Check, VerificationEvent, VerificationResult, FingerprintAlgorithm } from '../../../shared/bridge'
import { countsPoints } from '../../../shared/bridge'
import { IconButton, InfoRows, InfoTip, Toast } from '../motion/parts'
import { D, ms } from '../motion/time'
import { useSession } from '../session'
import { errorText } from '../texts'
import { provisionalText } from '../thresholdOrigin'
import { Notice } from '../ui/Notice'
import { ScoreMeter } from '../ui/ScoreMeter'
import { Tag } from '../ui/Tag'
import { withRatios } from '../ui/ratios'
import { captureOf, captureTime, type LastCapture } from './capture'
import { move } from './flow'
import { Checks } from './checks'
import { MatchResult } from './MatchResult'
import { MatchView } from './MatchView'
import { decodedCapture } from './relief'
import { Quality, ScanHead, ScanLayout, ScanPlate, qualityOf } from './Scan'
import { stageSupported } from './stage'

type Phase = 'starting' | 'preparing' | 'place' | 'checking' | 'lift' | 'comparing' | 'saving' | 'verified' | 'failed' | 'cancelled'
interface Run {
  phase: Phase
  latest: { image: string; checks: Check[] } | null
  /** The capture on the glass came from the scanner in this run, so it develops there. */
  fresh: boolean
  refused: boolean
  rejection: string
  completed: number
  total: number
  minimum: number
  error: string
  result: VerificationResult | null
}
const START: Run = { phase: 'starting', latest: null, fresh: false, refused: false, rejection: '', completed: 0, total: 3, minimum: 35, error: '', result: null }
/** H59: a capture compared again is on the glass from the start, as it was when it was taken. */
const startOf = (reuse: LastCapture | null): Run => reuse === null ? START : { ...START, latest: { image: reuse.image, checks: reuse.checks } }

export function Verification({ finger, enrolled, algorithm, reuse = null, onLeave, onEnrol, onChangeMethod }: {
  finger: number
  enrolled: boolean
  algorithm: FingerprintAlgorithm
  /** H59: the earlier capture this screen's first run compares again instead of scanning. */
  reuse?: LastCapture | null
  onLeave: () => void
  onEnrol: () => void
  /** H40, H59: back to the methods, with the capture of the result for another method to compare again. */
  onChangeMethod: (capture: LastCapture | null) => void
}) {
  const { t, language, call } = useSession()
  const f = t.fingerprint
  const v = f.verification
  const s = f.scan
  const c = f.capture
  const [run, setRun] = useState<Run>(() => startOf(reuse))
  const [attempt, setAttempt] = useState(0)
  // H22: once a result has been shown on this screen, the next one starts from the reliefs and skips the tilt.
  const [earlier, setEarlier] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [toast, setToast] = useState<number | null>(null)
  const control = useRef<string | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  const verified = run.phase === 'verified'
  const failed = run.phase === 'failed'
  const cancelled = run.phase === 'cancelled'
  useEffect(() => {
    heading.current?.focus()
  }, [verified, failed, cancelled])
  useEffect(() => {
    if (toast === null) return
    const timer = window.setTimeout(() => setToast(null), ms(D.toastStay))
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (!enrolled) return
    const runId = crypto.randomUUID()
    control.current = runId
    // H59: only the screen's first run compares the earlier capture; "Verify again" scans.
    const reusing = attempt === 0 ? reuse : null
    const captureFrom = reusing?.attemptId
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
    const stop = window.mbs.onVerification(runId, (event: VerificationEvent) => {
      if (!active || finished) return
      switch (event.type) {
        case 'started':
          setRun((current) => ({ ...current, total: event.references, minimum: event.quality_minimum }))
          break
        case 'preparing_templates':
          setRun((current) => ({ ...current, phase: 'preparing', completed: event.completed, total: event.total }))
          break
        case 'place':
        case 'checking':
        case 'lift':
        case 'saving':
          setRun((current) => ({ ...current, phase: event.type }))
          break
        case 'rejected':
          image = event.image
          setRun((current) => ({ ...current, latest: event, fresh: true, refused: true, rejection: f.rejected(event.score, event.minimum) }))
          break
        case 'captured':
          // H59: a capture compared again keeps the checks it passed when it was taken.
          image = event.image
          setRun((current) => ({ ...current, rejection: '', refused: false,
            fresh: !event.reused, latest: event.reused && reusing ? { image: event.image, checks: reusing.checks } : event }))
          break
        case 'comparing':
          setRun((current) => ({ ...current, phase: 'comparing', completed: event.completed, total: event.total }))
          break
        case 'verified': {
          finished = true
          setStopping(false)
          // The capture flies to the result's stage, so both captures are decoded before the change of screen starts.
          const land = () => {
            if (!active) return
            move('forward', () => setRun((current) => ({ ...current, phase: 'verified', result: event })))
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
    // React's development check mounts, cleans up and mounts the effect again. Wait until that
    // synchronous check finishes before starting the physical operation (H35).
    queueMicrotask(() => {
      if (!active) return
      started = true
      void window.mbs.verifyFingerprint(finger, runId, algorithm, captureFrom).then((answer) => {
        if (!active || finished || answer.ok) return
        fail(answer.error)
        if (answer.status === 401) void call('me') // keep the normal expired-session navigation
      })
    })
    return () => {
      active = false
      window.clearTimeout(saved)
      stop()
      if (started && !finished) window.mbs.cancelVerification(runId)
      control.current = null
    }
    // A language or theme update must not start another capture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finger, enrolled, algorithm, attempt])

  const reusing = attempt === 0 && reuse !== null
  const methodName = f.methodNames[algorithm] ?? algorithm
  const fingerName = f.fingers[finger] ?? ''
  const result = run.result
  const ended = result !== null || failed || cancelled
  const error = run.error === 'server_unreachable'
    ? v.networkError
    : v.errors[run.error] ?? f.errors[run.error] ?? errorText({ ok: false, status: 0, error: run.error }, t)
  const needsEnrolment = ['not_enrolled', 'templates_unavailable', 'template_version_mismatch'].includes(run.error)
  const again = () => move('side', () => {
    if (result) setEarlier(true)
    setToast(null)
    setRun(START)
    setAttempt((value) => value + 1)
  })

  // The result's details, behind its info control: the decision, the three comparisons, the time, the threshold's
  // origin, and the capture with its checks.
  const details = (result: VerificationResult): Array<[ReactNode, ReactNode]> => {
    const comparisons = (
      <ul className="popover__list">
        {result.comparisons.map((comparison) => (
          <li key={comparison.placement}>
            <span>{f.placementTab(comparison.placement)}</span>
            <span className="number">{comparison.computed ? comparison.score : v.noFeatures}</span>
            {comparison.score === result.score && <Tag tone="ink">{v.highest}</Tag>}
          </li>
        ))}
      </ul>
    )
    const origin = <><bdi>{result.threshold_origin}</bdi>{result.threshold_provisional ? <> {provisionalText(result, t)}</> : null}</>
    const rows: Array<[ReactNode, ReactNode]> = [
      [f.result.decision, v.explanation(result.score, result.threshold)],
      [v.comparisons, comparisons],
      [v.duration, v.seconds(result.duration_ms)],
      [v.origin, origin],
      [v.at, new Date(result.at).toLocaleString(language === 'he' ? 'he-IL' : 'en-GB')],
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

  let screen
  if (!enrolled) {
    screen = (
      <ScanLayout column={<>
        <p className="eyebrow">{withRatios(v.eyebrow)}</p>
        <h1 ref={heading} tabIndex={-1} className="scan__title">{fingerName}</h1>
        <Notice still>{v.enrolFirst}</Notice>
        <div className="flow__actions">
          <button type="button" className="primary" onClick={onEnrol}>{f.enrol}</button>
          <button type="button" className="quiet" onClick={onLeave}>{f.back}</button>
        </div>
      </>} stage={null} />
    )
  } else if (result !== null) {
    const staged = stageSupported() && result.match_view !== undefined && run.latest !== null
    screen = (
      <section className="flow-result">
        <div className="flow-result__top">
          <IconButton icon="back" label={f.back} className="icon-btn--back" onClick={onLeave} />
          <p className="eyebrow">{withRatios(v.eyebrow)} · <bdi>{fingerName}</bdi> · <span className="latin">{methodName}</span></p>
        </div>
        <h1 ref={heading} tabIndex={-1} className="visually-hidden">{v.title}</h1>
        {staged && result.match_view && run.latest ? (
          <MatchResult key={result.attempt_id} result={result} view={result.match_view} image={run.latest.image} tilted={earlier} shared />
        ) : (
          <div className="verification-result" role="status">
            <ScoreMeter score={result.score} threshold={result.threshold} scale="count"
              label={countsPoints(algorithm) ? v.score : v.pores} thresholdLabel={v.threshold(result.threshold)}
              accepted={result.accepted} verdict={<h2>{result.accepted ? v.accepted : v.rejected}</h2>}
              explanation={v.explanation(result.score, result.threshold)} />
            {result.match_view && run.latest && <MatchView view={result.match_view} image={run.latest.image} algorithm={result.algorithm} />}
            {!result.accepted && <p>{result.press ? v.pressHint[result.press.advice] : v.retryHint}</p>}
          </div>
        )}
        <div className="flow__actions">
          <button type="button" className="primary" onClick={again}>{v.again}</button>
          <button type="button" className="secondary" onClick={() => {
            onChangeMethod(run.latest ? captureOf(result, run.latest, reuse) : null)
          }}>{v.changeMethod}</button>
          <InfoTip label={f.result.about} floating>
            <InfoRows rows={details(result)} />
          </InfoTip>
        </div>
        <AnimatePresence>{toast !== null && <Toast key={toast} text={v.saved} />}</AnimatePresence>
      </section>
    )
  } else {
    const phase = run.phase
    const title = stopping ? s.stopping
      : phase === 'failed' ? v.title
      : phase === 'cancelled' ? v.cancelled.replace(/\.$/, '')
      : phase === 'starting' ? (reusing ? s.same : s.starting)
      : phase === 'preparing' ? s.preparing(methodName)
      : phase === 'place' ? s.place(fingerName)
      : phase === 'checking' ? s.checking
      : phase === 'lift' ? s.lift
      : phase === 'comparing' ? s.comparing(run.completed, run.total)
      : s.saving
    const line = phase === 'preparing' ? s.preparingLine(run.completed, run.total)
      : reusing && reuse && (phase === 'starting' || phase === 'comparing' || phase === 'saving') ? c.title(captureTime(reuse.takenAt, language))
      : undefined
    const stages: Record<Phase, number> = {
      starting: reusing ? 2 : 0, preparing: -1, place: 0, lift: 0, checking: 1, comparing: 2, saving: 3, verified: 3, failed: -1, cancelled: -1,
    }
    const comparing = phase === 'comparing' || phase === 'saving'
    screen = (
      <ScanLayout column={<>
        <ScanHead ref={heading} eyebrow={`${v.eyebrow} · ${methodName}`} steps={v.stages} label={v.title} current={ended ? -1 : stages[phase]}
          reached={(index) => index < stages[phase]} title={title} line={line} refusal={run.rejection || undefined} />
        <Quality score={qualityOf(run.latest?.checks)} minimum={run.minimum} />
        {failed && <Notice tone="alert" role="alert">{error}</Notice>}
        <div className="flow__actions">
          {ended ? (
            <>
              {needsEnrolment ? (
                <button type="button" className="primary" onClick={onEnrol}>{f.enrolAgain}</button>
              ) : (
                <button type="button" className="primary" onClick={again}>{f.tryAgain}</button>
              )}
              <button type="button" className="quiet" onClick={onLeave}>{f.back}</button>
            </>
          ) : (
            <button type="button" className="secondary" disabled={stopping || phase === 'saving'} onClick={() => {
              if (control.current !== null) {
                setStopping(true)
                window.mbs.cancelVerification(control.current)
              }
            }}>{f.cancel}</button>
          )}
        </div>
      </>} stage={
        <ScanPlate image={run.latest?.image ?? null} refused={run.refused} develop={run.fresh} checks={run.latest?.checks}
          sensing={!stopping && (phase === 'place' || phase === 'lift')} shared
          marks={comparing ? { done: phase === 'saving' ? run.total : run.completed, total: run.total } : null} />
      } />
    )
  }

  return (
    <ViewTransition key={result !== null ? `result-${result.attempt_id}` : `scan-${attempt}`} enter="vt-route-in" exit="vt-route-out" default="none">
      <div className="view">{screen}</div>
    </ViewTransition>
  )
}
