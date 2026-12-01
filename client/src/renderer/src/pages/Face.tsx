// The face screen (H15, H48 to H53) in Light Table 3, flow 4 (H22, 2026-12-01): the face's page is a column beside a
// stage, as the fingers' screen is (flow 1). The column says whether the face is enrolled and offers what can be done
// with it as pills; Verify and Identify open a glass menu of the camera or an image file (H53). The stage holds the
// face's ring, the one the home's tile shows, which flies in from the tile and grows into the camera's glass. Every
// change between this screen's views is a view transition, forward when it goes deeper and back when it returns.
import { AnimatePresence } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useState, ViewTransition, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import type { FaceMethod, FaceSaved, FaceSource } from '../../../shared/bridge'
import { DeletePopover, PillMenu } from '../embedding/controls'
import { FACE_GLASS } from '../face/CameraGlass'
import { FaceCapture, type FaceAnswer, type FaceMode } from '../face/FaceCapture'
import { FaceEnrol } from '../face/FaceEnrol'
import { FaceIdentifyResult, FaceVerifyResult, useSources } from '../face/FaceResults'
import { FaceStored } from '../face/FaceStored'
import { move, type Move } from '../fingerprint/flow'
import { Ring } from '../frame/Emblems'
import { knownModalities, rememberModalities, type Modalities } from '../frame/known'
import { Arriving, IconButton, InfoTip, TextSwap, Toast } from '../motion/parts'
import { D, ms } from '../motion/time'
import { errorText } from '../texts'
import { cardThreshold } from '../thresholdOrigin'
import { useSession } from '../session'
import { Notice } from '../ui/Notice'
import { withRatios } from '../ui/ratios'

type View = 'face' | 'enrol' | 'stored' | 'capture' | 'result'
interface Capture { mode: FaceMode; source: FaceSource; run: number }

export function Face() {
  const { account, call, t } = useSession()
  const f = t.face
  // What the screens last heard draws the page at once, so the ring the home hands over lands on it.
  const [state, setState] = useState<{ enrolled: boolean; enrolled_at?: string } | null>(() => knownModalities(account?.id)?.face ?? null)
  const [method, setMethod] = useState<FaceMethod | null>(null)
  const [loadError, setLoadError] = useState('')
  const [view, setView] = useState<View>('face')
  const [capture, setCapture] = useState<Capture>({ mode: 'verify', source: 'device', run: 0 })
  const [answer, setAnswer] = useState<{ mode: FaceMode; answer: FaceAnswer } | null>(null)
  const [saved, setSaved] = useState<FaceSaved | null>(null)
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null)
  const [problem, setProblem] = useState('')
  const go = (to: View, direction: Move, also?: () => void) => move(direction, () => {
    also?.()
    setView(to)
  })

  const load = useCallback(() => {
    void call<{ modalities: Modalities | null }>('me').then((answered) => {
      if (answered.ok) {
        rememberModalities(account?.id, answered.data.modalities ?? {})
        setState(answered.data.modalities?.face ?? { enrolled: false })
        setLoadError('')
      } else setLoadError(errorText(answered, t))
    })
    void call<FaceMethod>('faceMethod').then((answered) => {
      if (answered.ok) setMethod(answered.data)
      else setLoadError(errorText(answered, t))
    })
  }, [call, t, account?.id])
  // Asked for as the screen is placed, not after its change of screen ends (frame/route.ts).
  useLayoutEffect(load, [load])
  useEffect(() => {
    if (toast === null) return
    const timer = window.setTimeout(() => setToast(null), ms(D.toastStay))
    return () => window.clearTimeout(timer)
  }, [toast])

  async function remove(): Promise<boolean> {
    const answered = await call('deleteFace')
    if (answered.ok) {
      setToast({ id: Date.now(), text: f.page.deleted })
      setProblem('')
    } else setProblem(f.errors[answered.error] ?? errorText(answered, t))
    load()
    return answered.ok
  }

  const start = (mode: FaceMode, source: FaceSource, direction: Move = 'forward') =>
    go('capture', direction, () => setCapture((before) => ({ mode, source, run: before.run + 1 })))
  const back = () => go('face', 'back', () => {
    setAnswer(null)
    setSaved(null)
    load()
  })

  let screen: ReactNode
  if (view === 'enrol' && method !== null)
    screen = <FaceEnrol method={method} onLeave={back} onSaved={(enrolment) => go('stored', 'forward', () => setSaved(enrolment))} />
  else if (view === 'stored' && saved !== null)
    screen = <FaceStored saved={saved} onDone={back} />
  else if (view === 'capture' && method !== null)
    screen = (
      <FaceCapture key={capture.run} mode={capture.mode} source={capture.source} method={method} onLeave={back}
        onEnrol={() => go('enrol', 'forward')} onAgain={() => start(capture.mode, capture.source, 'side')}
        onResult={(result) => go('result', 'forward', () => setAnswer({ mode: capture.mode, answer: result }))} />
    )
  else if (view === 'result' && answer !== null && method !== null)
    screen = answer.mode === 'verify'
      ? <FaceVerifyResult result={answer.answer as Parameters<typeof FaceVerifyResult>[0]['result']} onLeave={back}
          onAgain={(source) => start('verify', source, 'back')} />
      : <FaceIdentifyResult result={answer.answer as Parameters<typeof FaceIdentifyResult>[0]['result']} onLeave={back}
          onAgain={(source) => start('identify', source, 'back')} />
  else
    screen = (
      <FacePage state={state} method={method} loadError={loadError} onReload={load} problem={problem} toast={toast}
        onRemove={remove} onEnrol={() => go('enrol', 'forward')} onStart={(mode, source) => start(mode, source)} />
    )

  return (
    <ViewTransition key={view === 'capture' ? `capture-${capture.run}` : view} enter="vt-route-in" exit="vt-route-out" default="none">
      <div className="view">{screen}</div>
    </ViewTransition>
  )
}

function FacePage({ state, method, loadError, onReload, problem, toast, onRemove, onEnrol, onStart }: {
  state: { enrolled: boolean; enrolled_at?: string } | null
  method: FaceMethod | null
  loadError: string
  onReload(): void
  problem: string
  toast: { id: number; text: string } | null
  onRemove(): Promise<boolean>
  onEnrol(): void
  onStart(mode: FaceMode, source: FaceSource): void
}) {
  const { t } = useSession()
  const f = t.face
  const p = f.page
  const navigate = useNavigate()
  const sources = useSources()
  const enrolled = state?.enrolled ?? false
  const when = state?.enrolled_at ? new Date(state.enrolled_at).toLocaleString(t.dateLocale, { dateStyle: 'long', timeStyle: 'short' }) : ''
  const usable = method?.available ?? true

  return (
    <section className="modality">
      <div className="modality__column">
        <div className="flow__back">
          <IconButton icon="back" label={t.backHome} className="icon-btn--back" onClick={() => navigate('/')} />
        </div>
        <p className="eyebrow">{t.modalities.face}</p>
        <h1 className="flow__title"><TextSwap text={state === null ? ' ' : enrolled ? p.enrolled : p.notEnrolled} /></h1>
        <p className="lead flow__line"><TextSwap text={state === null ? ' ' : enrolled ? p.since(when) : p.needs} /></p>
        {loadError !== '' && state === null ? (
          <Arriving>
            <Notice tone="alert" role="alert" still>{loadError}</Notice>
            <div className="flow__actions"><button type="button" className="primary" onClick={onReload}>{f.tryAgain}</button></div>
          </Arriving>
        ) : (
          <div className="flow__actions">
            {enrolled ? (
              <>
                <PillMenu className="primary" label={withRatios(p.verify)} items={sources} disabled={!usable}
                  onChoose={(key) => onStart('verify', key as FaceSource)} />
                <PillMenu className="secondary" label={withRatios(p.identify)} items={sources} disabled={!usable}
                  onChoose={(key) => onStart('identify', key as FaceSource)} />
                <button type="button" className="secondary" disabled={!usable || method === null} onClick={onEnrol}>{p.enrolAgain}</button>
              </>
            ) : (
              <button type="button" className="primary" disabled={!usable || method === null} onClick={onEnrol}>{p.enrol}</button>
            )}
            <InfoTip label={p.about}>
              <p className="popover__text">{f.methodText}</p>
              {method !== null && <p className="popover__text">{cardThreshold(method, f, t)}</p>}
              <p className="popover__text">{f.methodAccuracy}</p>
              <p className="popover__text">{f.identify.privacy}</p>
              {enrolled && <p className="popover__text">{f.replaces}</p>}
            </InfoTip>
            {enrolled && (
              <DeletePopover label={f.deleteEnrolment} title={p.deleteTitle} text={p.deleteText} confirm={f.deleteConfirm}
                busyText={f.deleting} onConfirm={onRemove} />
            )}
          </div>
        )}
        {!usable && <Notice tone="alert" role="alert" still>{f.unavailable}</Notice>}
        <AnimatePresence initial={false}>
          {problem !== '' && (
            <Arriving key={problem}><Notice tone="alert" role="alert" still>{problem}</Notice></Arriving>
          )}
        </AnimatePresence>
      </div>
      <div className="modality__stage">
        <ViewTransition name={FACE_GLASS} share="vt-plate" enter="vt-fade" exit="vt-fade" default="none">
          <div className={enrolled ? 'modality__plate' : 'modality__plate is-empty'} aria-hidden="true">
            {enrolled && <Ring kind="face" />}
          </div>
        </ViewTransition>
      </div>
      <AnimatePresence>{toast !== null && <Toast key={toast.id} text={toast.text} />}</AnimatePresence>
    </section>
  )
}
