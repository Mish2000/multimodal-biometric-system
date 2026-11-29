// The fingerprint screen (H15, H33): choose a finger, enrol it from the scanner with live guidance, then see how its
// template is stored, verify it with a new capture (H35) or search every enrolled finger (H41). In Light Table 3 (H22,
// 2026-11-30) the fingers' screen is a column beside a stage of the two hands: the chosen finger is the headline, its
// actions are pills, and what only explains is behind info controls. Every change between this screen's views is a view
// transition, forward when it goes deeper and back when it returns, as a change of screen is (frame/route.ts).
import { AnimatePresence, motion } from 'motion/react'
import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState, ViewTransition, type ReactNode, type Ref } from 'react'
import { useNavigate } from 'react-router'
import type { Check, EnrolmentEvent, Pair, SavedEnrolment, FingerprintAlgorithm, FingerprintMethod } from '../../../shared/bridge'
import { CaptureCard, useFreshCapture, type LastCapture } from '../fingerprint/capture'
import { knownModalities, rememberModalities, type Modalities } from '../frame/known'
import { Hands } from '../fingerprint/Hands'
import { Checks, Journey, Pairs, type Captured } from '../fingerprint/Journey'
import { Verification } from '../fingerprint/Verification'
import { Identification } from '../fingerprint/Identification'
import { MethodChoices } from '../fingerprint/MethodChoices'
import { Arriving, IconButton, InfoTip, TextSwap, Toast, useDismiss, useFloating } from '../motion/parts'
import { D, ms, tween } from '../motion/time'
import { errorText, type Texts } from '../texts'
import { useSession } from '../session'
import { Notice, type Tone } from '../ui/Notice'
import { Plate } from '../ui/Plate'
import { withRatios } from '../ui/ratios'

type View = 'fingers' | 'method' | 'verify' | 'enrol' | 'journey' | 'identify'

// A change of view inside the screen moves as a change of screen does: deeper is forward, returning is back.
function move(direction: 'forward' | 'back', update: () => void) {
  document.documentElement.dataset.route = direction
  startTransition(update)
}

export function Fingerprint() {
  const { account, call, t } = useSession()
  const f = t.fingerprint
  // What the screens last heard of the enrolled fingers, so the hands the home hands over land with their marks at once;
  // the screen asks the server again as it is placed.
  const [enrolled, setEnrolled] = useState<number[] | null>(() => knownModalities(account?.id)?.fingerprint?.fingers ?? null)
  const [loadError, setLoadError] = useState('')
  const [view, setView] = useState<View>('fingers')
  const [chosen, setChosen] = useState<number | null>(null)
  const [via, setVia] = useState<'pointer' | 'keyboard'>('pointer')
  const methodHeading = useRef<HTMLHeadingElement>(null)
  const [methods, setMethods] = useState<FingerprintMethod[]>([])
  const [methodError, setMethodError] = useState('')
  const [algorithm, setAlgorithm] = useState<FingerprintAlgorithm>('opencv-sift')
  const [result, setResult] = useState<{ saved: SavedEnrolment; captures: Record<number, Captured> } | null>(null)
  // H34: a finger's enrolment deleted after a confirmation; a toast says so, a refusal stays in the column.
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null)
  const [problem, setProblem] = useState('')
  // H59: the capture of the last verification result, which another method may compare again, and whether the
  // next verification does so instead of scanning.
  const [last, setLast] = useState<{ finger: number; capture: LastCapture } | null>(null)
  const [reuse, setReuse] = useState(false)
  const fresh = useFreshCapture(last?.capture ?? null)
  const go = (to: View, direction: 'forward' | 'back', also?: () => void) => move(direction, () => {
    also?.()
    setView(to)
  })

  const load = useCallback(() => {
    void call<{ modalities: Modalities | null }>('me').then((answer) => {
      if (answer.ok) {
        rememberModalities(account?.id, answer.data.modalities ?? {})
        setEnrolled(answer.data.modalities?.fingerprint?.fingers ?? [])
        setLoadError('')
      } else setLoadError(errorText(answer, t))
    })
  }, [call, t, account?.id])
  // Asked for as the screen is placed, not after its change of screen ends (frame/route.ts).
  useLayoutEffect(load, [load])
  // The methods' cards: asked for when the screen opens, and again on a retry or a change of method (H40), which
  // clears the earlier error at once.
  const askMethods = useCallback(() => {
    void call<{ methods: FingerprintMethod[] }>('fingerprintMethods').then((answer) => {
      if (answer.ok) {
        setMethods(answer.data.methods)
        setMethodError('')
      } else setMethodError(errorText(answer, t))
    })
  }, [call, t])
  useLayoutEffect(askMethods, [askMethods])
  const loadMethods = useCallback(() => {
    setMethodError('')
    askMethods()
  }, [askMethods])
  const selectedMethod = methods.find((method) => method.code === algorithm)
  useEffect(() => { if (view === 'method') methodHeading.current?.focus() }, [view])
  useEffect(() => {
    if (toast === null) return
    const timer = window.setTimeout(() => setToast(null), ms(D.toastStay))
    return () => window.clearTimeout(timer)
  }, [toast])

  function choose(position: number, how: 'pointer' | 'keyboard') {
    setVia(how)
    setChosen(position)
    setProblem('')
  }

  async function remove(position: number): Promise<boolean> {
    const answer = await call('deleteFingerprint', undefined, String(position))
    if (answer.ok) {
      setToast({ id: Date.now(), text: f.deletedShort(f.fingers[position] ?? '') })
      setProblem('')
    } else setProblem(f.errors[answer.error] ?? errorText(answer, t))
    load()
    return answer.ok
  }

  let screen: ReactNode
  if (view === 'identify')
    screen = <Identification enrolled={(enrolled?.length ?? 0) > 0} methods={methods}
      methodError={methodError} onReloadMethods={loadMethods} onLeave={() => go('fingers', 'back', load)} />
  else if (view === 'method' && chosen !== null) {
    const capture = fresh && last?.finger === chosen ? last.capture : null
    // H59: another method than those the capture was compared with may compare it again, or scan anew.
    const again = capture !== null && !capture.compared.includes(algorithm)
    const start = (fromCapture: boolean) => go('verify', 'forward', () => setReuse(fromCapture))
    screen = (
      <section className="method-selection">
        <div className={capture !== null ? 'again-head' : undefined}>
          <div>
            <h1 ref={methodHeading} tabIndex={-1}>{f.verification.title}</h1>
            <p className="lead"><bdi>{f.fingers[chosen]}</bdi></p>
            <p>{capture !== null ? f.capture.lead : f.methodLead}</p>
          </div>
          {capture !== null && <CaptureCard capture={capture} mode="verify" />}
        </div>
        <MethodChoices methods={methods} algorithm={algorithm} onChoose={setAlgorithm}
          error={methodError} onRetry={loadMethods} compared={capture?.compared} />
        <div className="actions">
          {again ? (
            <>
              <button type="button" className="primary" disabled={!selectedMethod?.available}
                onClick={() => start(true)}>{f.capture.reuse}</button>
              <button type="button" className="secondary" disabled={!selectedMethod?.available}
                onClick={() => start(false)}>{f.capture.rescan}</button>
            </>
          ) : (
            <button type="button" className="primary" disabled={!selectedMethod?.available}
              onClick={() => start(false)}>{f.verification.begin}</button>
          )}
          <button type="button" className="quiet" onClick={() => go('fingers', 'back', () => setLast(null))}>{f.back}</button>
        </div>
      </section>
    )
  } else if (view === 'verify' && chosen !== null)
    screen = (
      <Verification
        finger={chosen}
        enrolled={enrolled?.includes(chosen) ?? false}
        algorithm={algorithm}
        reuse={reuse && fresh && last?.finger === chosen ? last.capture : null}
        onChangeMethod={(capture) => {
          // H40: retain the chosen finger and wait for an explicit start with the next method. H59: keep the
          // result's capture, which another method may compare again.
          go('method', 'back', () => {
            setLast(capture === null ? null : { finger: chosen, capture })
            setReuse(false)
          })
          loadMethods()
        }}
        onLeave={() => go('fingers', 'back', () => {
          setLast(null)
          load()
        })}
        onEnrol={() => go('enrol', 'forward')}
      />
    )
  else if (view === 'journey' && result !== null && chosen !== null)
    screen = (
      <Journey
        saved={result.saved}
        captures={result.captures}
        finger={chosen}
        onDone={() => go('fingers', 'back', () => {
          setResult(null)
          load()
        })}
      />
    )
  else if (view === 'enrol' && chosen !== null)
    screen = (
      <Enrolment
        finger={chosen}
        onSaved={(saved, captures) => go('journey', 'forward', () => setResult({ saved, captures }))}
        onLeave={() => go('fingers', 'back', load)}
      />
    )
  else
    screen = (
      <Fingers
        enrolled={enrolled}
        loadError={loadError}
        onReload={load}
        chosen={chosen}
        via={via}
        onChoose={choose}
        problem={problem}
        toast={toast}
        onRemove={remove}
        onVerify={() => go('method', 'forward')}
        onEnrol={() => go('enrol', 'forward')}
        onIdentify={() => go('identify', 'forward')}
      />
    )

  return (
    <ViewTransition key={view} enter="vt-route-in" exit="vt-route-out" default="none">
      <div className="view">{screen}</div>
    </ViewTransition>
  )
}

// The fingers' screen: the column says which finger is chosen and what can be done with it; the stage holds the hands.
// Choosing another finger moves the ink ring to it, swaps the headline and its line in place, and lets the pills that
// change leave and arrive while those that stay keep still.
function Fingers({ enrolled, loadError, onReload, chosen, via, onChoose, problem, toast, onRemove, onVerify, onEnrol, onIdentify }: {
  enrolled: number[] | null
  loadError: string
  onReload(): void
  chosen: number | null
  via: 'pointer' | 'keyboard'
  onChoose(position: number, via: 'pointer' | 'keyboard'): void
  problem: string
  toast: { id: number; text: string } | null
  onRemove(position: number): Promise<boolean>
  onVerify(): void
  onEnrol(): void
  onIdentify(): void
}) {
  const { t } = useSession()
  const f = t.fingerprint
  const navigate = useNavigate()
  const isEnrolled = chosen !== null && (enrolled?.includes(chosen) ?? false)
  const title = chosen === null ? f.choose : (f.fingers[chosen] ?? '')
  const state = chosen === null
    ? (enrolled === null ? ' ' : f.fingersEnrolled(enrolled.length))
    : (isEnrolled ? f.fingerState.enrolled : f.fingerState.notEnrolled)

  return (
    <section className="fingers">
      <div className="fingers__column">
        <div className="fingers__back">
          <IconButton icon="back" label={t.backHome} className="icon-btn--back" onClick={() => navigate('/')} />
        </div>
        <p className="eyebrow">{t.modalities.fingerprint}</p>
        <h1 className="fingers__title"><TextSwap text={title} className="fingers__name" /></h1>
        <p className="lead fingers__state"><TextSwap text={state} /></p>
        {loadError !== '' && enrolled === null ? (
          <Arriving>
            <Notice tone="alert" role="alert" still>{loadError}</Notice>
            <div className="fingers__actions">
              <button type="button" className="primary" onClick={onReload}>{f.tryAgain}</button>
            </div>
          </Arriving>
        ) : (
          <div className="fingers__actions">
            <AnimatePresence initial={false} mode="popLayout">
              {chosen !== null && isEnrolled && (
                <Pill key="verify" className="primary" onClick={onVerify}><span>{withRatios(f.verify)}</span></Pill>
              )}
              {chosen !== null && isEnrolled && (
                <Pill key="again" className="secondary" onClick={onEnrol}>{f.enrolAgainShort}</Pill>
              )}
              {chosen !== null && !isEnrolled && (
                <Pill key="enrol" className="primary" onClick={onEnrol}>{f.enrol}</Pill>
              )}
              {chosen !== null && (
                <motion.span key="about" className="fingers__about" layout="position" initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: tween(D.enter, undefined, 40) }} exit={{ opacity: 0, transition: tween(D.exit) }}>
                  <InfoTip label={f.enrolAbout}>
                    <p className="popover__text">{f.enrolmentRole}</p>
                    <p className="popover__text">{f.replaces}</p>
                  </InfoTip>
                </motion.span>
              )}
              {chosen !== null && isEnrolled && (
                <motion.span key={`delete-${chosen}`} className="fingers__delete" layout="position" initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: tween(D.enter, undefined, 40) }} exit={{ opacity: 0, transition: tween(D.exit) }}>
                  <DeleteFinger finger={chosen} onRemove={onRemove} />
                </motion.span>
              )}
            </AnimatePresence>
          </div>
        )}
        <AnimatePresence initial={false}>
          {problem !== '' && (
            <Arriving key={problem}>
              <Notice tone="alert" role="alert" still>{problem}</Notice>
            </Arriving>
          )}
        </AnimatePresence>
        <div className="fingers__search">
          <button type="button" className="secondary" onClick={onIdentify}><span>{withRatios(f.identify)}</span></button>
          <InfoTip label={f.identifyAbout}>
            <p className="popover__text">{f.identification.entryText}</p>
            <p className="popover__text">{f.identification.privacy}</p>
          </InfoTip>
        </div>
      </div>
      <div className="fingers__stage">
        <Hands enrolled={enrolled} chosen={chosen} via={via} onChoose={onChoose} />
      </div>
      <AnimatePresence>{toast !== null && <Toast key={toast.id} text={toast.text} />}</AnimatePresence>
    </section>
  )
}

// A pill that leaves and arrives with the finger's state, while the pills that stay keep their place.
function Pill({ className, onClick, children, ref }: { className: string; onClick(): void; children: ReactNode; ref?: Ref<HTMLButtonElement> }) {
  return (
    <motion.button ref={ref} type="button" className={className} onClick={onClick} layout="position"
      initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0, transition: tween(D.enter, undefined, 40) }}
      exit={{ opacity: 0, transition: tween(D.exit) }}>
      {children}
    </motion.button>
  )
}

// H34: a finger's enrolment is deleted after a confirmation, in a glass popover that grows out of its icon button.
function DeleteFinger({ finger, onRemove }: { finger: number; onRemove(position: number): Promise<boolean> }) {
  const { t } = useSession()
  const f = t.fingerprint
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const anchor = useRef<HTMLSpanElement>(null)
  const pop = useFloating(open, anchor, 'start')
  const name = f.fingers[finger] ?? ''
  useDismiss(open && !busy, () => setOpen(false), box)
  // The popover opens on its harmless choice; after a deletion the focus goes back to the finger on the hands.
  useEffect(() => {
    if (open) pop.current?.querySelector<HTMLButtonElement>('button.quiet')?.focus({ preventScroll: true })
  }, [open, pop])

  async function confirm() {
    setBusy(true)
    const done = await onRemove(finger)
    setBusy(false)
    if (!done) return
    setOpen(false)
    document.querySelector<HTMLButtonElement>(`.fingertip[data-finger="${finger}"]`)?.focus({ preventScroll: true })
  }

  return (
    <span className="delete" ref={box}>
      <span ref={anchor} className="delete__anchor">
        <IconButton icon="trash" label={f.deleteEnrolment} active={open} aria-haspopup="dialog" aria-expanded={open}
          onClick={() => setOpen((before) => !before)} />
      </span>
      <AnimatePresence>
        {open && (
          <motion.div
            ref={pop}
            role="alertdialog"
            aria-label={f.deleteTitle(name)}
            className="pop pop--floating glass"
            initial={{ opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: tween(D.menuIn) }}
            exit={{ opacity: 0, scale: 0.98, transition: tween(D.menuOut) }}
          >
            <p className="pop__title"><span>{f.deleteTitle(name)}</span></p>
            <p className="pop__text">{f.deleteText}</p>
            <div className="pop__actions">
              <button type="button" className="quiet small" disabled={busy} onClick={() => setOpen(false)}>{t.cancel}</button>
              <button type="button" className="danger small" disabled={busy} onClick={() => void confirm()}>
                {busy ? f.deleting : f.deleteConfirm}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  )
}

interface Run {
  phase: 'starting' | 'place' | 'lift' | 'templates' | 'saving' | 'failed'
  placement: number
  placements: number
  minimum: number
  threshold: number
  message: string
  latest: Captured | null
  /** The latest capture was refused (its quality), so its plate shows it faded. */
  latestRejected: boolean
  kept: Array<{ placement: number; image: string; checks: Check[]; keypoints: number }>
  pairs: Pair[]
  error: string
}

const START: Run = { phase: 'starting', placement: 1, placements: 3, minimum: 35, threshold: 57, message: '', latest: null, latestRejected: false, kept: [], pairs: [], error: '' }

function Enrolment({ finger, onSaved, onLeave }: { finger: number; onSaved: (saved: SavedEnrolment, captures: Record<number, Captured>) => void; onLeave: () => void }) {
  const { t } = useSession()
  const f = t.fingerprint
  const [run, setRun] = useState<Run>(START)
  const [attempt, setAttempt] = useState(0)
  const captures = useRef<Record<number, Captured>>({})
  const done = useRef(false)

  useEffect(() => {
    let active = true
    let started = false
    done.current = false
    captures.current = {}
    setRun(START)
    const stop = window.mbs.onEnrolment((event: EnrolmentEvent) => {
      if (!active || done.current) return
      setRun((current) => next(current, event, t))
      if (event.type === 'kept') captures.current[event.placement] = { image: event.image, checks: event.checks }
      if (event.type === 'saved') {
        done.current = true
        onSaved(event, captures.current)
      }
      if (event.type === 'failed') done.current = true
    })
    // H35: start only after React's synchronous development effect check has finished.
    queueMicrotask(() => {
      if (!active) return
      started = true
      void window.mbs.enrolFingerprint(finger).then((answer) => {
        if (active && !answer.ok && !done.current) {
          done.current = true
          setRun((current) => ({ ...current, phase: 'failed', error: f.errors[answer.error] ?? errorText(answer, t) }))
        }
      })
    })
    return () => {
      active = false
      stop()
      if (started && !done.current) window.mbs.cancelEnrolment() // leaving the screen stops the scanner too
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finger, attempt])

  const prompt =
    run.phase === 'starting' ? f.starting : run.phase === 'lift' ? f.lift : run.phase === 'saving' ? f.saving : run.phase === 'place' ? f.place : ''
  // The scanner's red dot while it waits for a finger or for its lift; a turning ring while the system works.
  const tone: Tone = run.phase === 'place' || run.phase === 'lift' ? 'live' : 'busy'

  return (
    <section className="enrolment">
      <h1>
        {f.enrolling}
        <bdi>{f.fingers[finger]}</bdi>
      </h1>
      <p className="lead">{f.placementOf(Math.min(run.placement, run.placements), run.placements)}</p>
      <p className="aside">{f.enrolmentRole}</p>
      <ol className="placements" aria-label={f.keptTitle}>
        {Array.from({ length: Math.max(run.placements, run.kept.length) }, (_, i) => (
          <li key={i} className={i < run.kept.length ? 'kept' : i === run.kept.length ? 'now' : ''} />
        ))}
      </ol>
      {run.phase === 'failed' ? (
        <>
          <Notice tone="alert" role="alert">
            {run.error}
          </Notice>
          <div className="actions">
            <button type="button" className="primary" onClick={() => setAttempt(attempt + 1)}>
              {f.tryAgain}
            </button>
            <button type="button" className="quiet" onClick={onLeave}>
              {f.back}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="prompt" role="status" aria-live="polite">
            {(run.message || prompt) && (
              <Notice tone={tone}>
                <p>
                  {run.message && <span>{run.message} </span>}
                  {prompt && <strong>{prompt}</strong>}
                </p>
              </Notice>
            )}
          </div>
          <button type="button" className="secondary" onClick={() => window.mbs.cancelEnrolment()}>
            {f.cancel}
          </button>
        </>
      )}
      {run.latest !== null && (
        <div className="beside">
          <Plate image={run.latest.image} size={280} state={run.latestRejected ? 'rejected' : 'captured'} />
          <div>
            <h2>{f.checksTitle}</h2>
            <Checks checks={run.latest.checks} />
          </div>
        </div>
      )}
      {run.kept.length > 0 && (
        <>
          <h2>{f.keptTitle}</h2>
          <ul className="thumbs">
            {run.kept.map((kept) => (
              <li key={kept.placement}>
                <Plate image={kept.image} size={96} />
                <span>{f.placementTab(kept.placement)}</span>
                <span className="aside">{f.keypoints(kept.keypoints)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {run.pairs.length > 0 && (
        <>
          <h2>{f.pairsTitle}</h2>
          <Pairs pairs={run.pairs} threshold={run.threshold} />
        </>
      )}
    </section>
  )
}

function next(run: Run, event: EnrolmentEvent, t: Texts): Run {
  const f = t.fingerprint
  switch (event.type) {
    case 'started':
      return { ...run, placements: event.placements, minimum: event.quality_minimum, threshold: event.threshold }
    case 'place':
      return { ...run, phase: 'place', placement: event.placement }
    case 'rejected':
      return { ...run, latest: { image: event.image, checks: event.checks }, latestRejected: true, message: f.rejected(event.score, event.minimum) }
    case 'kept': {
      const kept = [...run.kept, { placement: event.placement, image: event.image, checks: event.checks, keypoints: event.keypoints }]
      const enough = kept.length >= run.placements
      return {
        ...run,
        kept,
        latest: { image: event.image, checks: event.checks },
        latestRejected: false,
        pairs: [...run.pairs, ...event.pairs],
        message: f.kept(event.placement),
        phase: enough ? 'saving' : run.phase,
      }
    }
    case 'another_placement':
      return { ...run, message: f.another, placements: run.kept.length + 1 }
    case 'lift':
      return { ...run, phase: 'lift' }
    case 'templates':
      return { ...run, phase: 'templates', message: f.preparingTemplates(f.methodNames[event.algorithm] ?? event.algorithm, event.completed, event.total) }
    case 'failed':
      return { ...run, phase: 'failed', error: f.errors[event.error] ?? t.errors[event.error] ?? t.unexpected }
    default:
      return run
  }
}
