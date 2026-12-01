// The voice screen (H15, H54 to H57) in Light Table 3, flow 4 (H22, 2026-12-01), as the face's is: the voice's page is a
// column beside a stage. The column says whether the voice is enrolled and offers what can be done with it as pills;
// Verify and Identify open a glass menu of the microphone or a recording file (H53, H57). The stage holds the voice's
// ring, the one the home's tile shows, which flies in from the tile and grows into the microphone's glass. Every change
// between this screen's views is a view transition, forward when it goes deeper and back when it returns.
import { AnimatePresence } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useState, ViewTransition, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import type { VoiceIdentificationResult, VoiceMethod, VoiceSaved, VoiceSource, VoiceVerificationResult } from '../../../shared/bridge'
import { DeletePopover, PillMenu } from '../embedding/controls'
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
import { VOICE_GLASS } from '../voice/MicrophoneGlass'
import { VoiceCapture, type VoiceMode, type VoiceOutcome } from '../voice/VoiceCapture'
import { VoiceEnrol, type KeptRecording } from '../voice/VoiceEnrol'
import { VoiceIdentifyResult, VoiceVerifyResult, useVoiceSources } from '../voice/VoiceResults'
import { VoiceStored } from '../voice/VoiceStored'

type View = 'voice' | 'enrol' | 'stored' | 'capture' | 'result'
interface Capture { mode: VoiceMode; source: VoiceSource; run: number }

export function Voice() {
  const { account, call, t } = useSession()
  const v = t.voice
  // What the screens last heard draws the page at once, so the ring the home hands over lands on it.
  const [state, setState] = useState<{ enrolled: boolean; enrolled_at?: string } | null>(() => knownModalities(account?.id)?.voice ?? null)
  const [method, setMethod] = useState<VoiceMethod | null>(null)
  const [loadError, setLoadError] = useState('')
  const [view, setView] = useState<View>('voice')
  const [capture, setCapture] = useState<Capture>({ mode: 'verify', source: 'device', run: 0 })
  const [outcome, setOutcome] = useState<{ mode: VoiceMode; outcome: VoiceOutcome } | null>(null)
  const [saved, setSaved] = useState<{ saved: VoiceSaved; kept: KeptRecording[] } | null>(null)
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
        setState(answered.data.modalities?.voice ?? { enrolled: false })
        setLoadError('')
      } else setLoadError(errorText(answered, t))
    })
    void call<VoiceMethod>('voiceMethod').then((answered) => {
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
    const answered = await call('deleteVoice')
    if (answered.ok) {
      setToast({ id: Date.now(), text: v.page.deleted })
      setProblem('')
    } else setProblem(v.errors[answered.error] ?? errorText(answered, t))
    load()
    return answered.ok
  }

  const start = (mode: VoiceMode, source: VoiceSource, direction: Move = 'forward') =>
    go('capture', direction, () => setCapture((before) => ({ mode, source, run: before.run + 1 })))
  const back = () => go('voice', 'back', () => {
    setOutcome(null)
    setSaved(null)
    load()
  })

  let screen: ReactNode
  if (view === 'enrol' && method !== null)
    screen = <VoiceEnrol method={method} onLeave={back} onSaved={(enrolment, kept) => go('stored', 'forward', () => setSaved({ saved: enrolment, kept }))} />
  else if (view === 'stored' && saved !== null && method !== null)
    screen = <VoiceStored saved={saved.saved} kept={saved.kept} rate={method.sample_rate} onDone={back} />
  else if (view === 'capture' && method !== null)
    screen = (
      <VoiceCapture key={capture.run} mode={capture.mode} source={capture.source} method={method} onLeave={back}
        onEnrol={() => go('enrol', 'forward')} onAgain={() => start(capture.mode, capture.source, 'side')}
        onResult={(result) => go('result', 'forward', () => setOutcome({ mode: capture.mode, outcome: result }))} />
    )
  else if (view === 'result' && outcome !== null && method !== null)
    screen = outcome.mode === 'verify'
      ? <VoiceVerifyResult result={outcome.outcome.result as VoiceVerificationResult} probe={outcome.outcome.probe} rate={method.sample_rate}
          onLeave={back} onAgain={(source) => start('verify', source, 'back')} />
      : <VoiceIdentifyResult result={outcome.outcome.result as VoiceIdentificationResult} probe={outcome.outcome.probe} rate={method.sample_rate}
          onLeave={back} onAgain={(source) => start('identify', source, 'back')} />
  else
    screen = (
      <VoicePage state={state} method={method} loadError={loadError} onReload={load} problem={problem} toast={toast}
        onRemove={remove} onEnrol={() => go('enrol', 'forward')} onStart={(mode, source) => start(mode, source)} />
    )

  return (
    <ViewTransition key={view === 'capture' ? `capture-${capture.run}` : view} enter="vt-route-in" exit="vt-route-out" default="none">
      <div className="view">{screen}</div>
    </ViewTransition>
  )
}

function VoicePage({ state, method, loadError, onReload, problem, toast, onRemove, onEnrol, onStart }: {
  state: { enrolled: boolean; enrolled_at?: string } | null
  method: VoiceMethod | null
  loadError: string
  onReload(): void
  problem: string
  toast: { id: number; text: string } | null
  onRemove(): Promise<boolean>
  onEnrol(): void
  onStart(mode: VoiceMode, source: VoiceSource): void
}) {
  const { t } = useSession()
  const v = t.voice
  const p = v.page
  const navigate = useNavigate()
  const sources = useVoiceSources()
  const enrolled = state?.enrolled ?? false
  const when = state?.enrolled_at ? new Date(state.enrolled_at).toLocaleString(t.dateLocale, { dateStyle: 'long', timeStyle: 'short' }) : ''
  const usable = method?.available ?? true

  return (
    <section className="modality">
      <div className="modality__column">
        <div className="flow__back">
          <IconButton icon="back" label={t.backHome} className="icon-btn--back" onClick={() => navigate('/')} />
        </div>
        <p className="eyebrow">{t.modalities.voice}</p>
        <h1 className="flow__title"><TextSwap text={state === null ? ' ' : enrolled ? p.enrolled : p.notEnrolled} /></h1>
        <p className="lead flow__line"><TextSwap text={state === null ? ' ' : enrolled ? p.since(when) : p.needs} /></p>
        {loadError !== '' && state === null ? (
          <Arriving>
            <Notice tone="alert" role="alert" still>{loadError}</Notice>
            <div className="flow__actions"><button type="button" className="primary" onClick={onReload}>{v.tryAgain}</button></div>
          </Arriving>
        ) : (
          <div className="flow__actions">
            {enrolled ? (
              <>
                <PillMenu className="primary" label={withRatios(p.verify)} items={sources} disabled={!usable}
                  onChoose={(key) => onStart('verify', key as VoiceSource)} />
                <PillMenu className="secondary" label={withRatios(p.identify)} items={sources} disabled={!usable}
                  onChoose={(key) => onStart('identify', key as VoiceSource)} />
                <button type="button" className="secondary" disabled={!usable || method === null} onClick={onEnrol}>{p.enrolAgain}</button>
              </>
            ) : (
              <button type="button" className="primary" disabled={!usable || method === null} onClick={onEnrol}>{p.enrol}</button>
            )}
            <InfoTip label={p.about}>
              <p className="popover__text">{v.methodText}</p>
              {method !== null && <p className="popover__text">{cardThreshold(method, v, t)}</p>}
              <p className="popover__text">{v.methodAccuracy}</p>
              <p className="popover__text">{v.identify.privacy}</p>
              {enrolled && <p className="popover__text">{v.replaces}</p>}
            </InfoTip>
            {enrolled && (
              <DeletePopover label={v.deleteEnrolment} title={p.deleteTitle} text={p.deleteText} confirm={v.deleteConfirm}
                busyText={v.deleting} onConfirm={onRemove} />
            )}
          </div>
        )}
        {!usable && <Notice tone="alert" role="alert" still>{v.unavailable}</Notice>}
        <AnimatePresence initial={false}>
          {problem !== '' && (
            <Arriving key={problem}><Notice tone="alert" role="alert" still>{problem}</Notice></Arriving>
          )}
        </AnimatePresence>
      </div>
      <div className="modality__stage">
        <ViewTransition name={VOICE_GLASS} share="vt-plate" enter="vt-fade" exit="vt-fade" default="none">
          <div className={enrolled ? 'modality__plate' : 'modality__plate is-empty'} aria-hidden="true">
            {enrolled && <Ring kind="voice" />}
          </div>
        </ViewTransition>
      </div>
      <AnimatePresence>{toast !== null && <Toast key={toast.id} text={toast.text} />}</AnimatePresence>
    </section>
  )
}
