// The fingerprint's enrolment (H15, H33) in Light Table 3, flow 3 (H22, 2026-11-30), as flow 2's scan is: the column
// says in a few words what happens now, and the stage is the scanner's glass over a tray of the kept placements. The
// glass is the chosen fingertip, grown here from the fingers' screen. Each kept capture develops on the glass, then
// flies to its place in the tray; the check's pair scores (SIFT + geometry since H72) are arcs between the places, in
// the mark's colour above the threshold and in ink below it; the three that match each other light together, and a dot under each fills as the
// other methods make its templates. Progress follows the server's events; the stored template follows the save.
import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, ViewTransition, type ReactNode } from 'react'
import type { Check, EnrolmentEvent, Pair, SavedEnrolment } from '../../../shared/bridge'
import { InfoTip } from '../motion/parts'
import { EASE, instant, ms, tween, useReduced } from '../motion/time'
import { useSession } from '../session'
import type { Texts } from '../texts'
import { Notice } from '../ui/Notice'
import { Plate } from '../ui/Plate'
import { Checks, type Captured } from './checks'
import { move } from './flow'
import { PRINT_SIDE, Quality, ScanHead, ScanLayout, qualityOf } from './Scan'

/** The glass the chosen fingertip grows into, and shrinks back from (Hands.tsx). */
export const ENROL_GLASS = 'enrol-glass'
/** Where the three that match fly to the stored template: the first to its stack, the others to its own plates. */
export const templatePlate = (placement: number, first: boolean): string => (first ? 'template-base' : `template-plate-${placement}`)

type Phase = 'starting' | 'place' | 'checking' | 'lift' | 'matched' | 'templates' | 'saved' | 'failed' | 'cancelled'
interface Placement { placement: number; image: string; checks: Check[]; keypoints: number }
interface Glass { image: string; checks: Check[]; refused: boolean; placement: number | null }
interface Run {
  phase: Phase
  placement: number
  /** The tray's places: three, and one more each time no three match yet (at most six, H33). */
  slots: number
  minimum: number
  threshold: number
  /** What lies on the glass: the capture just taken, kept or refused. */
  glass: Glass | null
  /** A kept capture still on the glass, before it flies to its place. */
  landing: Placement | null
  /** The kept captures in their places, in the order they were kept. */
  kept: Placement[]
  pairs: Pair[]
  /** What the lift follows. */
  last: 'kept' | 'refused' | 'another' | null
  refusal: string
  matched: number[] | null
  method: string | null
  progress: Record<string, number>
  error: string
}
const START: Run = {
  phase: 'starting', placement: 1, slots: 3, minimum: 35, threshold: 10, glass: null, landing: null, kept: [], pairs: [],
  last: null, refusal: '', matched: null, method: null, progress: {}, error: '',
}
/** A kept capture develops on the glass, rests a moment, then flies to its place. */
const LAND_AFTER = 700
/** The three that match stay lit this long before the stored template takes over. */
const LIT_FOR = 700

// A capture still on its way lands at once when something newer needs the glass.
function land(run: Run): Run {
  if (run.landing === null) return run
  const glass = run.glass?.placement === run.landing.placement ? null : run.glass
  return { ...run, kept: [...run.kept, run.landing], landing: null, glass }
}

function next(run: Run, event: EnrolmentEvent, t: Texts): Run {
  const e = t.fingerprint.enrolment
  switch (event.type) {
    case 'started':
      return { ...run, slots: event.placements, minimum: event.quality_minimum, threshold: event.threshold }
    case 'place':
      return { ...run, phase: 'place', placement: event.placement }
    case 'checking':
      return { ...land(run), phase: 'checking', glass: null, refusal: '' }
    case 'rejected':
      return { ...run, glass: { image: event.image, checks: event.checks, refused: true, placement: null },
        refusal: event.reason === 'press' && event.press ? e.pressRefused[event.press]! : e.refused(event.score, event.minimum), last: 'refused' }
    case 'kept': {
      const placed = land(run)
      return {
        ...placed,
        glass: { image: event.image, checks: event.checks, refused: false, placement: event.placement },
        landing: { placement: event.placement, image: event.image, checks: event.checks, keypoints: event.keypoints },
        pairs: [...placed.pairs, ...event.pairs],
        refusal: '',
        last: 'kept',
      }
    }
    case 'another_placement':
      return { ...run, slots: Math.min(6, Math.max(run.slots, event.kept + 1)), last: 'another' }
    case 'lift':
      return { ...run, phase: 'lift' }
    case 'matched':
      return { ...run, phase: 'matched', matched: event.placements }
    case 'templates':
      return { ...run, phase: 'templates', method: event.algorithm, progress: { ...run.progress, [event.algorithm]: event.completed } }
    case 'saved':
      return { ...run, phase: 'saved', matched: run.matched ?? event.samples.map((sample) => sample.placement) }
    case 'failed':
      return { ...land(run), phase: event.error === 'cancelled' ? 'cancelled' : 'failed', error: event.error }
    default:
      return run
  }
}

export function Enrolment({ finger, extraMethods, onSaved, onLeave }: {
  finger: number
  /** The other methods whose templates this computer makes from the same captures (H38, H39). */
  extraMethods: string[]
  onSaved: (saved: SavedEnrolment, captures: Record<number, Captured>) => void
  onLeave: () => void
}) {
  const { t, language } = useSession()
  const f = t.fingerprint
  const e = f.enrolment
  const s = f.scan
  const reduced = useReduced()
  const [run, setRun] = useState<Run>(START)
  const [attempt, setAttempt] = useState(0)
  const [saved, setSaved] = useState<SavedEnrolment | null>(null)
  const [stopping, setStopping] = useState(false)
  const captures = useRef<Record<number, Captured>>({})
  const heading = useRef<HTMLHeadingElement>(null)
  const litAt = useRef<number | null>(null)
  const ended = run.phase === 'failed' || run.phase === 'cancelled'

  useEffect(() => {
    heading.current?.focus()
  }, [ended])

  useEffect(() => {
    let active = true
    let started = false
    let finished = false
    captures.current = {}
    litAt.current = null
    setRun(START)
    setSaved(null)
    setStopping(false)
    const stop = window.mbs.onEnrolment((event: EnrolmentEvent) => {
      if (!active || finished) return
      setRun((current) => next(current, event, t))
      if (event.type === 'kept') captures.current[event.placement] = { image: event.image, checks: event.checks }
      if (event.type === 'saved') {
        finished = true
        setSaved(event)
      }
      if (event.type === 'failed') {
        finished = true
        setStopping(false)
      }
    })
    // H35: start only after React's synchronous development effect check has finished.
    queueMicrotask(() => {
      if (!active) return
      started = true
      void window.mbs.enrolFingerprint(finger).then((answer) => {
        if (active && !answer.ok && !finished) {
          finished = true
          setRun((current) => ({ ...current, phase: 'failed', error: answer.error }))
        }
      })
    })
    return () => {
      active = false
      stop()
      if (started && !finished) window.mbs.cancelEnrolment() // leaving the screen stops the scanner too
    }
    // A language or theme update must not start another enrolment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finger, attempt])

  // A kept capture flies to its place once it has developed on the glass.
  useEffect(() => {
    if (run.landing === null) return
    const timer = window.setTimeout(() => setRun((current) => land(current)), ms(reduced ? 240 : LAND_AFTER))
    return () => window.clearTimeout(timer)
  }, [run.landing, reduced])

  const lit = run.matched !== null && run.matched.every((placement) => run.kept.some((kept) => kept.placement === placement))
  useLayoutEffect(() => {
    if (lit && litAt.current === null) litAt.current = performance.now()
  }, [lit])
  // The stored template takes over once the three that match have been seen lit.
  useEffect(() => {
    if (saved === null || !lit) return
    const wait = Math.max(0, (litAt.current ?? 0) + ms(LIT_FOR) - performance.now())
    const timer = window.setTimeout(() => onSaved(saved, captures.current), wait)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved, lit])

  const fingerName = f.fingers[finger] ?? ''
  const phase = run.phase
  const list = (placements: number[]) =>
    new Intl.ListFormat(language === 'he' ? 'he' : 'en-GB', { type: 'conjunction' }).format(placements.map(String))
  const lastKept = run.landing?.placement ?? run.kept.at(-1)?.placement ?? 0
  const completed = run.method === null ? 0 : run.progress[run.method] ?? 0
  const title = stopping ? s.stopping
    : phase === 'failed' ? e.stopped
    : phase === 'cancelled' ? e.cancelled
    : phase === 'starting' ? s.starting
    : phase === 'place' ? (run.placement === 1 && run.last === null ? s.place(fingerName) : e.again)
    : phase === 'checking' ? e.checking
    : phase === 'lift' ? s.lift
    : phase === 'matched' ? e.matched
    : phase === 'templates' ? s.preparing(f.methodNames[run.method ?? ''] ?? run.method ?? '')
    : e.saved
  const line = ended || stopping ? undefined
    : phase === 'lift' ? (run.last === 'refused' ? run.refusal : run.last === 'another' ? e.another : e.kept(lastKept))
    : phase === 'place' || phase === 'checking' ? run.refusal || e.placement(Math.min(run.placement, run.slots), run.slots)
    : phase === 'matched' ? e.matchedLine(list(run.matched ?? []))
    : phase === 'templates' ? e.templatesLine(completed, 3)
    : phase === 'saved' ? e.sealed
    : undefined
  const stage: Record<Phase, number> = { starting: 0, place: 0, checking: 0, lift: 0, matched: 1, templates: 2, saved: 3, failed: -1, cancelled: -1 }
  const shownChecks = run.glass?.checks ?? run.kept.at(-1)?.checks
  const sensing = !stopping && (phase === 'place' || phase === 'lift')
  const error = f.errors[run.error] ?? t.errors[run.error] ?? t.unexpected
  const again = () => move('side', () => setAttempt((value) => value + 1))

  return (
    <ViewTransition key={`enrol-${attempt}`} enter="vt-route-in" exit="vt-route-out" default="none">
      <div className="view">
        <ScanLayout className="enrol" column={<>
          <ScanHead ref={heading} eyebrow={`${e.eyebrow} · ${fingerName}`} steps={e.stages} label={e.eyebrow}
            current={stage[phase]} reached={(index) => index < stage[phase] || (index === 2 && extraMethods.length === 0 && stage[phase] > 1)}
            title={title} line={line} />
          <Quality score={qualityOf(shownChecks)} minimum={run.minimum} />
          {phase === 'failed' && <Notice tone="alert" role="alert">{error}</Notice>}
          <div className="flow__actions">
            {ended ? (
              <>
                <button type="button" className="primary" onClick={again}>{f.tryAgain}</button>
                <button type="button" className="quiet" onClick={onLeave}>{f.back}</button>
              </>
            ) : (
              <button type="button" className="secondary" disabled={stopping || phase === 'saved'} onClick={() => {
                setStopping(true)
                window.mbs.cancelEnrolment()
              }}>{f.cancel}</button>
            )}
            <InfoTip label={e.about}>
              <p className="popover__text">{f.enrolmentRole}</p>
              <p className="popover__text">{e.rule(run.threshold)}</p>
            </InfoTip>
          </div>
        </>} stage={
          <div className="enrol-stage" data-lit={lit ? 'yes' : undefined}>
            <div className="scan-plate" data-sensing={sensing ? 'yes' : undefined}
              data-state={run.glass === null ? 'empty' : run.glass.refused ? 'rejected' : 'captured'}>
              <ViewTransition name={ENROL_GLASS} share="vt-plate" default="none">
                <div className="scan-plate__glass" role="img" aria-label={run.glass === null ? s.glass : f.verification.image}>
                  {run.glass !== null && (
                    <motion.div key={run.glass.image.slice(-24)} className="scan-plate__print is-developing"
                      {...(run.glass.placement === null ? {} : { layoutId: `kept-${run.glass.placement}` })}
                      transition={reduced ? instant : tween(420, EASE.inOut)}>
                      <Plate image={run.glass.image} size={PRINT_SIDE} fill state={run.glass.refused ? 'rejected' : 'captured'} />
                    </motion.div>
                  )}
                </div>
              </ViewTransition>
              {shownChecks && shownChecks.length > 0 && (
                <InfoTip label={s.checks} align="end" className="scan-plate__info">
                  <Checks checks={shownChecks} />
                </InfoTip>
              )}
            </div>
            <Tray run={run} lit={lit} extraMethods={extraMethods} rtl={language === 'he'} reduced={reduced} />
          </div>
        } />
      </div>
    </ViewTransition>
  )
}

// The tray: a place per placement, the kept ones on their plates, the check's pair scores as arcs under them.
function Tray({ run, lit, extraMethods, rtl, reduced }: { run: Run; lit: boolean; extraMethods: string[]; rtl: boolean; reduced: boolean }) {
  const { t } = useSession()
  const e = t.fingerprint.enrolment
  const count = Math.max(run.slots, run.kept.length + (run.landing ? 1 : 0))
  const side = count <= 4 ? 76 : 64
  const gap = count <= 4 ? 40 : 26
  const width = count * side + (count - 1) * gap
  const x = (placement: number) => {
    const at = (placement - 1) * (side + gap) + side / 2
    return rtl ? width - at : at
  }
  const landed = new Set(run.kept.map((kept) => kept.placement))
  const newest = run.kept.at(-1)?.placement ?? 0
  const trio = new Set(run.matched ?? [])
  const arcs = run.pairs.filter((pair) => landed.has(pair.probe) && landed.has(pair.reference))
  const deepest = Math.max(1, ...arcs.map((pair) => Math.abs(pair.probe - pair.reference)))
  const depth = (span: number) => 14 + 13 * (span - 1)
  const height = depth(deepest) + 30
  const first = run.matched?.[0]

  return (
    <div className="tray" style={{ width, ['--slot' as string]: `${side}px`, ['--gap' as string]: `${gap}px` }}>
      <ol className="tray__slots" aria-label={e.tray}>
        {Array.from({ length: count }, (_, index) => {
          const placement = index + 1
          const kept = run.kept.find((each) => each.placement === placement)
          const chosen = lit && trio.has(placement)
          const state = kept === undefined ? (index === run.kept.length + (run.landing ? 1 : 0) && !run.matched ? 'next' : 'empty')
            : chosen ? 'chosen' : lit ? 'out' : 'kept'
          const name = kept && run.matched?.includes(placement) ? templatePlate(placement, placement === first) : null
          const plate = kept && (
            <motion.div className="tray__swell" animate={chosen && !reduced ? { scale: [1, 1.05, 1] } : { scale: 1 }}
              transition={tween(300, EASE.inOut)}>
              <Plate image={kept.image} size={240} fill />
            </motion.div>
          )
          return (
            <li key={placement} className="tray__slot" data-state={state}>
              <span className="visually-hidden">{kept ? e.slotKept(placement, kept.keypoints) : e.slot(placement)}</span>
              {kept && (
                <motion.div className="tray__plate" layoutId={`kept-${placement}`} transition={reduced ? instant : tween(420, EASE.inOut)}
                  initial={reduced ? { opacity: 0 } : false} animate={{ opacity: 1 }}>
                  {name === null ? plate : <ViewTransition name={name} share="vt-plate" default="none">{plate}</ViewTransition>}
                </motion.div>
              )}
              <span className="tray__number" aria-hidden="true">{placement}</span>
              {chosen && extraMethods.length > 0 && (
                <ol className="tray__marks" aria-hidden="true">
                  {extraMethods.map((method) => {
                    const order = run.matched?.indexOf(placement) ?? 0
                    return <li key={method} className={(run.progress[method] ?? 0) > order ? 'is-done' : undefined} />
                  })}
                </ol>
              )}
            </li>
          )
        })}
      </ol>
      <svg className="tray__arcs" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        {arcs.map((pair, index) => {
          const from = x(pair.reference)
          const to = x(pair.probe)
          const span = Math.abs(pair.probe - pair.reference)
          const down = depth(span)
          const inTrio = trio.has(pair.probe) && trio.has(pair.reference)
          const labelled = count <= 3 || pair.probe === newest || (lit && inTrio)
          const className = ['tray__arc', pair.accepted ? 'is-above' : 'is-below', lit ? (inTrio ? 'is-trio' : 'is-out') : ''].filter(Boolean).join(' ')
          const delay = pair.probe === newest ? 80 * (index - arcs.findIndex((each) => each.probe === newest)) : 0
          return (
            <g key={`${pair.probe}-${pair.reference}`} className={className}>
              <motion.path d={`M ${from} 0 Q ${(from + to) / 2} ${2 * down} ${to} 0`}
                initial={reduced ? { opacity: 0 } : { pathLength: 0 }} animate={reduced ? { opacity: 1 } : { pathLength: 1 }}
                transition={tween(reduced ? 160 : 300, EASE.out, reduced ? 0 : delay)} />
              {labelled && (
                <motion.text x={(from + to) / 2} y={down + 18} textAnchor="middle" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                  transition={tween(200, EASE.out, reduced ? 0 : delay + 120)}>
                  <Count value={pair.score ?? 0} reduced={reduced} delay={delay} />
                </motion.text>
              )}
            </g>
          )
        })}
      </svg>
      <ul className="visually-hidden">
        {arcs.map((pair) => (
          <li key={`${pair.probe}-${pair.reference}`}>{e.pair(pair.probe, pair.reference, pair.score ?? 0, pair.accepted)}</li>
        ))}
      </ul>
    </div>
  )
}

// A score that counts up to its value as its arc is drawn; with reduced motion it is simply there.
function Count({ value, reduced, delay }: { value: number; reduced: boolean; delay: number }): ReactNode {
  const shown = useMotionValue(reduced ? value : 0)
  const text = useTransform(shown, (now) => String(Math.round(now)))
  useEffect(() => {
    if (reduced) {
      shown.set(value)
      return
    }
    const run = animate(shown, value, { duration: ms(420) / 1000, ease: EASE.out as unknown as [number, number, number, number], delay: ms(delay + 60) / 1000 })
    return () => run.stop()
  }, [value, reduced, delay, shown])
  return <motion.tspan>{text}</motion.tspan>
}
