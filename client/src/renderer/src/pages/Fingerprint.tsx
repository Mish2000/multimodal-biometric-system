// The fingerprint screen (H15, H33): choose a finger, enrol it from the scanner with live guidance, then see
// how its template is stored, or verify it with a new capture (H35).
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Check, EnrolmentEvent, Pair, SavedEnrolment, FingerprintAlgorithm, FingerprintMethod } from '../../../shared/bridge'
import { CaptureCard, useFreshCapture, type LastCapture } from '../fingerprint/capture'
import { Checks, Journey, Pairs, type Captured } from '../fingerprint/Journey'
import { Verification } from '../fingerprint/Verification'
import { Identification } from '../fingerprint/Identification'
import { MethodChoices } from '../fingerprint/MethodChoices'
import { errorText, type Texts } from '../texts'
import { useSession } from '../session'
import { Notice, type Tone } from '../ui/Notice'
import { Plate } from '../ui/Plate'

type FingerprintState = { enrolled: boolean; fingers?: number[] }

const HANDS: Array<{ hand: 'right' | 'left'; fingers: number[] }> = [
  { hand: 'right', fingers: [1, 2, 3, 4, 5] },
  { hand: 'left', fingers: [6, 7, 8, 9, 10] },
]

export function Fingerprint() {
  const { call, t } = useSession()
  const f = t.fingerprint
  const [enrolled, setEnrolled] = useState<number[] | null>(null)
  const [chosen, setChosen] = useState<number | null>(null)
  const [running, setRunning] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [identifying, setIdentifying] = useState(false)
  const [choosingMethod, setChoosingMethod] = useState(false)
  const methodHeading = useRef<HTMLHeadingElement>(null)
  const [methods, setMethods] = useState<FingerprintMethod[]>([])
  const [methodError, setMethodError] = useState('')
  const [algorithm, setAlgorithm] = useState<FingerprintAlgorithm>('opencv-sift')
  const [result, setResult] = useState<{ saved: SavedEnrolment; captures: Record<number, Captured> } | null>(null)
  // H34: deleting the chosen finger's enrolment, after a confirmation.
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  // H59: the capture of the last verification result, which another method may compare again, and whether the
  // next verification does so instead of scanning.
  const [last, setLast] = useState<{ finger: number; capture: LastCapture } | null>(null)
  const [reuse, setReuse] = useState(false)
  const fresh = useFreshCapture(last?.capture ?? null)

  function choose(position: number) {
    setChosen(position)
    setConfirming(false)
    setMessage(null)
  }

  async function remove(position: number) {
    setDeleting(true)
    const answer = await call('deleteFingerprint', undefined, String(position))
    setDeleting(false)
    setConfirming(false)
    if (answer.ok) setMessage({ kind: 'ok', text: f.deleted(f.fingers[position] ?? '') })
    else setMessage({ kind: 'error', text: f.errors[answer.error] ?? errorText(answer, t) })
    load()
  }

  const load = useCallback(() => {
    void call<{ modalities: Record<string, FingerprintState> | null }>('me').then((answer) => {
      if (answer.ok) setEnrolled(answer.data.modalities?.fingerprint?.fingers ?? [])
      else setMessage({ kind: 'error', text: errorText(answer, t) })
    })
  }, [call, t])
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
  useEffect(() => { if (choosingMethod) methodHeading.current?.focus() }, [choosingMethod])

  if (identifying)
    return <Identification enrolled={(enrolled?.length ?? 0) > 0} methods={methods}
      methodError={methodError} onReloadMethods={loadMethods} onLeave={() => {
      setIdentifying(false)
      load()
    }} />

  if (choosingMethod && chosen !== null) {
    const capture = fresh && last?.finger === chosen ? last.capture : null
    // H59: another method than those the capture was compared with may compare it again, or scan anew.
    const again = capture !== null && !capture.compared.includes(algorithm)
    const start = (fromCapture: boolean) => {
      setReuse(fromCapture)
      setChoosingMethod(false)
      setVerifying(true)
    }
    const leave = () => {
      setLast(null)
      setChoosingMethod(false)
    }
    return (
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
          <button type="button" className="quiet" onClick={leave}>{f.back}</button>
        </div>
      </section>
    )
  }

  if (verifying && chosen !== null)
    return (
      <Verification
        finger={chosen}
        enrolled={enrolled?.includes(chosen) ?? false}
        algorithm={algorithm}
        reuse={reuse && fresh && last?.finger === chosen ? last.capture : null}
        onChangeMethod={(capture) => {
          // H40: retain the chosen finger and wait for an explicit start with the next method. H59: keep the
          // result's capture, which another method may compare again.
          setLast(capture === null ? null : { finger: chosen, capture })
          setReuse(false)
          setVerifying(false)
          setChoosingMethod(true)
          loadMethods()
        }}
        onLeave={() => {
          setLast(null)
          setVerifying(false)
          load()
        }}
        onEnrol={() => {
          setVerifying(false)
          setRunning(true)
        }}
      />
    )

  if (result !== null && chosen !== null)
    return (
      <Journey
        saved={result.saved}
        captures={result.captures}
        finger={chosen}
        onDone={() => {
          setResult(null)
          load()
        }}
      />
    )
  if (running && chosen !== null)
    return (
      <Enrolment
        finger={chosen}
        onSaved={(saved, captures) => {
          setRunning(false)
          setResult({ saved, captures })
        }}
        onLeave={() => {
          setRunning(false)
          load()
        }}
      />
    )

  return (
    <section>
      <h1>{t.modalities.fingerprint}</h1>
      <p className="lead">{f.lead}</p>
      {enrolled === null ? (
        message?.kind === 'error' ? (
          <>
            <Notice tone="alert" role="alert">{message.text}</Notice>
            <button type="button" className="primary" onClick={load}>{f.tryAgain}</button>
          </>
        ) : <p className="aside">{t.loading}</p>
      ) : (
        <>
          <div className="hands">
            {HANDS.map(({ hand, fingers }) => (
              <fieldset key={hand} className="hand">
                <legend>{f.hands[hand]}</legend>
                {fingers.map((position) => (
                  <button
                    key={position}
                    type="button"
                    className={chosen === position ? 'finger current' : 'finger secondary'}
                    aria-pressed={chosen === position}
                    disabled={deleting}
                    onClick={() => choose(position)}
                  >
                    {f.shortFingers[position > 5 ? position - 5 : position]}
                    {/* An enrolled finger carries the mark's dot; its word is for assistive technology. */}
                    {enrolled.includes(position) && <><span className="badge" aria-hidden="true" /><span className="visually-hidden">{f.enrolledMark}</span></>}
                  </button>
                ))}
              </fieldset>
            ))}
          </div>
          {chosen === null && <p className="aside">{f.verification.choose}</p>}
          {chosen !== null && (
            <div className="setting">
              <p>
                {f.chosen}
                <strong>
                  <bdi>{f.fingers[chosen]}</bdi>
                </strong>
              </p>
              {enrolled.includes(chosen) && <p className="aside">{f.replaces}</p>}
              <p className="aside">{f.enrolmentRole}</p>
              {confirming ? (
                <Notice tone="alert" role="alertdialog" label={f.deleteEnrolment} className="confirm" actions={<>
                  <button type="button" className="danger" disabled={deleting} onClick={() => void remove(chosen)}>
                    {deleting ? f.deleting : f.deleteConfirm}
                  </button>
                  <button type="button" className="quiet" disabled={deleting} onClick={() => setConfirming(false)}>
                    {t.cancel}
                  </button>
                </>}>
                  <p>{f.deleteAsk(f.fingers[chosen] ?? '')}</p>
                </Notice>
              ) : (
                <div className="actions">
                  {enrolled.includes(chosen) && (
                    <button type="button" className="primary" onClick={() => setChoosingMethod(true)}>{f.verification.start}</button>
                  )}
                  <button type="button" className={enrolled.includes(chosen) ? 'secondary' : 'primary'} onClick={() => setRunning(true)}>
                    {enrolled.includes(chosen) ? f.enrolAgain : f.enrol}
                  </button>
                  {!enrolled.includes(chosen) && (
                    <button type="button" className="secondary" onClick={() => setVerifying(true)}>{f.verification.start}</button>
                  )}
                  {enrolled.includes(chosen) && (
                    <button type="button" className="danger" onClick={() => setConfirming(true)}>
                      {f.deleteEnrolment}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {message !== null && (
            <Notice tone={message.kind === 'error' ? 'alert' : 'done'} role={message.kind === 'error' ? 'alert' : 'status'}>
              {message.text}
            </Notice>
          )}
          <div className="setting identification-entry">
            <h2>{f.identification.entryTitle}</h2>
            <p>{f.identification.entryText}</p>
            <button type="button" className="secondary" disabled={deleting} onClick={() => setIdentifying(true)}><span>{f.identification.open} <bdi dir="ltr">(1:N)</bdi></span></button>
          </div>
        </>
      )}
    </section>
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
