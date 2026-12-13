// The fingerprint screen (H15, H33): choose a finger, enrol it from the scanner with live guidance, then see how its
// template is stored, verify it with a new capture (H35) or search every enrolled finger (H41). In Light Table 3 (H22,
// 2026-11-30) the fingers' screen is a column beside a stage of the two hands: the chosen finger is the headline, its
// actions are pills, and what only explains is behind info controls. Every change between this screen's views is a view
// transition, forward when it goes deeper and back when it returns, as a change of screen is (frame/route.ts).
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, ViewTransition, type ReactNode, type Ref } from 'react'
import { useNavigate } from 'react-router'
import type { SavedEnrolment, FingerprintAlgorithm, FingerprintMethod } from '../../../shared/bridge'
import { countsPoints } from '../../../shared/bridge'
import { useFreshCapture, type LastCapture } from '../fingerprint/capture'
import { move, type Move } from '../fingerprint/flow'
import { knownModalities, rememberModalities, type Modalities } from '../frame/known'
import { Hands } from '../fingerprint/Hands'
import type { Captured } from '../fingerprint/checks'
import { Enrolment } from '../fingerprint/Enrolment'
import { Template } from '../fingerprint/Template'
import { FINGER_TITLE, Methods } from '../fingerprint/Methods'
import { Verification } from '../fingerprint/Verification'
import { Identification } from '../fingerprint/Identification'
import { StoryScreen, type ServerThreshold } from '../stories/StoryScreen'
import { ownFrom, SIBLING } from '../stories/story'
import type { MethodCode as StoryMethod } from '../stories/scene'
import { Arriving, IconButton, InfoTip, TextSwap, Toast, useDismiss, useFloating } from '../motion/parts'
import { D, ms, tween } from '../motion/time'
import { errorText } from '../texts'
import { useSession } from '../session'
import { Notice } from '../ui/Notice'
import { withRatios } from '../ui/ratios'

// The views of the fingerprint screen: the fingers; verification's method and its scan and result; enrolment and its
// template; identification's method and its search and result (flow 2, 2026-11-30).
type View = 'fingers' | 'method' | 'verify' | 'enrol' | 'journey' | 'identify' | 'search' | 'story'

/** H78: the methods whose story opens from their card (stage 1: OpenCV SIFT and SIFT + geometry; stage 2: the pore
 * methods). */
const STORY_CODES = new Set<string>(['opencv-sift', 'sift-geometry', 'pore-sift', 'learned-pore'])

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
  // Identification's own method and capture (H41, H59), apart from verification's.
  const [searchAlgorithm, setSearchAlgorithm] = useState<FingerprintAlgorithm>('opencv-sift')
  // H71: SIFT + geometry, the method that holds across sittings on the HiScan PRO, is chosen once the server offers it,
  // unless a method was already chosen by hand on that screen.
  const chosenByHand = useRef({ verify: false, identify: false })
  const chooseAlgorithm = useCallback((code: FingerprintAlgorithm) => {
    chosenByHand.current.verify = true
    setAlgorithm(code)
  }, [])
  const chooseSearchAlgorithm = useCallback((code: FingerprintAlgorithm) => {
    chosenByHand.current.identify = true
    setSearchAlgorithm(code)
  }, [])
  const [searchLast, setSearchLast] = useState<LastCapture | null>(null)
  const [searchReuse, setSearchReuse] = useState(false)
  const searchFresh = useFreshCapture(searchLast)
  // H78: a method's story opens from its card's info and returns to the view it came from, the focus on that card's
  // info control again.
  const [storyFrom, setStoryFrom] = useState<View | null>(null)
  const storyReturn = useRef<StoryMethod | null>(null)
  const [story, setStory] = useState<{ method: StoryMethod; start: number } | null>(null)
  const openStory = (from: View) => (method: FingerprintMethod) => {
    if (!STORY_CODES.has(method.code)) return
    const code = method.code as StoryMethod
    go('story', 'forward', () => {
      setStoryFrom(from)
      setStory({ method: code, start: 0 })
    })
  }
  const go = (to: View, direction: Move, also?: () => void) => move(direction, () => {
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
        // H74: Dense CNN is chosen first when it is available, then SIFT + geometry (H71), unless chosen by hand.
        const preferred = (['dense-cnn', 'sift-geometry'] as const).find((code) =>
          answer.data.methods.some((method) => method.code === code && method.available))
        if (preferred) {
          if (!chosenByHand.current.verify) setAlgorithm(preferred)
          if (!chosenByHand.current.identify) setSearchAlgorithm(preferred)
        }
        setMethodError('')
      } else setMethodError(errorText(answer, t))
    })
  }, [call, t])
  useLayoutEffect(askMethods, [askMethods])
  const loadMethods = useCallback(() => {
    setMethodError('')
    askMethods()
  }, [askMethods])
  useEffect(() => {
    if (toast === null) return
    const timer = window.setTimeout(() => setToast(null), ms(D.toastStay))
    return () => window.clearTimeout(timer)
  }, [toast])
  // H78: back from a story, the focus returns to the info control of the method's card (the screen has settled by now:
  // React runs this after the view transition)
  useEffect(() => {
    const code = storyReturn.current
    if (view === 'story' || code === null) return
    storyReturn.current = null
    document.querySelector<HTMLButtonElement>(`.method-option:has(input[value="${code}"]) .method-info button`)?.focus({ preventScroll: true })
  }, [view])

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
    screen = (
      <Methods mode="identify" finger={null} methods={methods} methodError={methodError} onRetry={loadMethods}
        algorithm={searchAlgorithm} onChoose={chooseSearchAlgorithm} capture={searchFresh ? searchLast : null}
        blocked={enrolled !== null && enrolled.length === 0 ? f.identification.enrolFirst : undefined}
        onStart={(fromCapture) => go('search', 'forward', () => setSearchReuse(fromCapture))} onStory={openStory('identify')}
        onBack={() => go('fingers', 'back', () => {
          setSearchLast(null)
          load()
        })} />
    )
  else if (view === 'search')
    screen = (
      <Identification enrolled={(enrolled?.length ?? 0) > 0} algorithm={searchAlgorithm}
        reuse={searchReuse && searchFresh ? searchLast : null}
        onLeave={() => go('fingers', 'back', () => {
          setSearchLast(null)
          load()
        })}
        onChangeMethod={(capture) => {
          // H59: keep the result's capture, which another method may search again.
          go('identify', 'back', () => {
            setSearchLast(capture)
            setSearchReuse(false)
          })
          loadMethods()
        }} />
    )
  else if (view === 'story' && storyFrom !== null && story !== null) {
    // each count in a story is said against its method's current threshold (H63: the administrator may change it)
    const thresholds: Partial<Record<StoryMethod, ServerThreshold>> = {}
    for (const method of methods) {
      if (STORY_CODES.has(method.code)) thresholds[method.code as StoryMethod] = { value: method.threshold, provisional: method.threshold_provisional }
    }
    screen = (
      <StoryScreen key={`${story.method}-${story.start}`} method={story.method} startScene={story.start} thresholds={thresholds}
        onClose={() => {
          storyReturn.current = story.method
          go(storyFrom, 'back')
        }}
        onSibling={() => go('story', 'forward', () => setStory({ method: SIBLING[story.method], start: ownFrom(SIBLING[story.method]) }))} />
    )
  } else if (view === 'method' && chosen !== null)
    screen = (
      <Methods mode="verify" finger={chosen} methods={methods} methodError={methodError} onRetry={loadMethods}
        algorithm={algorithm} onChoose={chooseAlgorithm} capture={fresh && last?.finger === chosen ? last.capture : null}
        onStart={(fromCapture) => go('verify', 'forward', () => setReuse(fromCapture))}
        onBack={() => go('fingers', 'back', () => setLast(null))} onStory={openStory('method')} />
    )
  else if (view === 'verify' && chosen !== null)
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
      <Template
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
        extraMethods={methods.filter((method) => method.available && !countsPoints(method.code)).map((method) => method.code)}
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
        {/* The chosen finger's name flies to the methods' headline (flow 2). */}
        <h1 className="fingers__title">
          <ViewTransition name={FINGER_TITLE} share="vt-title" default="none">
            <span className="fingers__title-text"><TextSwap text={title} className="fingers__name" /></span>
          </ViewTransition>
        </h1>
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

