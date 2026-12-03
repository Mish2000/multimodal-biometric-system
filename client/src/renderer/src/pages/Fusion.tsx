// The combined test (H60) in Light Table 3, flow 5 (H22, 2026-12-02). The page is a column beside the combined test's
// plate: the home tile's three arcs, flown in from the tile, each as long as its modality's share of the 100 points,
// inked when enrolled. Verify (a glass menu of the enrolled fingers) and Identify start a test whose samples are
// sub-screens (fusion/FusionSteps.tsx): the face before the camera's glass, the voice before the microphone's, then the
// scan; the glass grows from the page's plate and passes from device to device, while a tray under it keeps what has
// been taken. The result (fusion/FusionResult.tsx) shows the samples and how their points add up to the score. Every
// change between the views is a view transition, forward when it goes deeper and back when it returns.
import { useCallback, useLayoutEffect, useState, ViewTransition, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import type { Check, FaceMethod, FusionMethod, FusionModality, FusionResult, VoiceMethod } from '../../../shared/bridge'
import { PillMenu } from '../embedding/controls'
import { refusalOf as faceRefusal } from '../face/checks'
import { move, type Move } from '../fingerprint/flow'
import { Arcs, arcsOf } from '../frame/Emblems'
import { knownModalities, knownWeights, rememberModalities, rememberWeights, type Modalities, type Weights } from '../frame/known'
import { FusionResultView } from '../fusion/FusionResult'
import { FaceStep, ScanStep, VoiceStep, type Taken } from '../fusion/FusionSteps'
import { capital, FUSION_GLASS, ratioOf, ratioText } from '../fusion/shared'
import { Arriving, IconButton, InfoTip, TextSwap } from '../motion/parts'
import { errorText } from '../texts'
import { useSession } from '../session'
import { Notice } from '../ui/Notice'
import { withRatios } from '../ui/ratios'
import { refusalOf as voiceRefusal } from '../voice/checks'

type Mode = 'verify' | 'identify'
type Other = 'face' | 'voice'
type View = 'page' | Other | 'fingerprint' | 'result'
interface Test { mode: Mode; finger: number | null; run: number }

const OTHERS: readonly Other[] = ['face', 'voice']

export function Fusion() {
  const { account, call, t } = useSession()
  const fu = t.fusion
  // What the screens last heard draws the page at once, so the arcs the home hands over land on it.
  const [modalities, setModalities] = useState<Modalities | null>(() => knownModalities(account?.id))
  const [method, setMethod] = useState<FusionMethod | null>(null)
  const [face, setFace] = useState<FaceMethod | null>(null)
  const [voice, setVoice] = useState<VoiceMethod | null>(null)
  const [loadError, setLoadError] = useState('')
  const [view, setView] = useState<View>('page')
  const [test, setTest] = useState<Test>({ mode: 'verify', finger: null, run: 0 })
  const [taken, setTaken] = useState<Taken>({})
  const [refusal, setRefusal] = useState<{ modality: Other; text: string } | null>(null)
  const [result, setResult] = useState<FusionResult | null>(null)
  const [lastFinger, setLastFinger] = useState<number | null>(null)
  const go = (to: View, direction: Move, also?: () => void) => move(direction, () => {
    also?.()
    setView(to)
  })

  const load = useCallback(() => {
    void call<{ modalities: Modalities | null }>('me').then((answered) => {
      if (answered.ok) {
        rememberModalities(account?.id, answered.data.modalities ?? {})
        setModalities(answered.data.modalities ?? {})
        setLoadError('')
      } else setLoadError(errorText(answered, t))
    })
    void call<FusionMethod>('fusionMethod').then((answered) => {
      if (answered.ok) {
        rememberWeights(answered.data.policy.weights)
        setMethod(answered.data)
      } else setLoadError(errorText(answered, t))
    })
    void call<FaceMethod>('faceMethod').then((answered) => setFace(answered.ok ? answered.data : null))
    void call<VoiceMethod>('voiceMethod').then((answered) => setVoice(answered.ok ? answered.data : null))
  }, [call, t, account?.id])
  // Asked for as the screen is placed, not after its change of screen ends (frame/route.ts).
  useLayoutEffect(load, [load])

  const fingers = modalities?.fingerprint?.fingers ?? []
  const inTest: FusionModality[] = ['fingerprint', ...OTHERS.filter((name) => modalities?.[name]?.enrolled)]
  const steps: View[] = [...OTHERS.filter((name) => inTest.includes(name)), 'fingerprint']
  const stepNames = [...steps.map((step) => fu.steps[step] ?? ''), fu.steps.result ?? '']
  const weights: Weights = method?.policy.weights ?? knownWeights()

  const start = (mode: Mode, finger: number | null, direction: Move = 'forward') => {
    if (finger !== null) setLastFinger(finger)
    go(steps[0] ?? 'fingerprint', direction, () => {
      setTest((before) => ({ mode, finger, run: before.run + 1 }))
      setTaken({})
      setRefusal(null)
      setResult(null)
    })
  }
  const back = () => go('page', 'back', () => {
    setTaken({})
    setRefusal(null)
    setResult(null)
    load()
  })
  const after = (step: View) => steps[steps.indexOf(step) + 1] ?? 'fingerprint'
  const head = { mode: test.mode, finger: test.finger, inTest, steps: stepNames, taken, onLeave: back }

  let screen: ReactNode
  if (view === 'face' && face !== null)
    screen = (
      <FaceStep {...head} current={steps.indexOf('face')} method={face} refusedBefore={refusal?.modality === 'face' ? refusal.text : ''}
        onTaken={(sample) => setTaken((before) => ({ ...before, face: sample }))}
        onNext={() => go(after('face'), 'forward', () => setRefusal(null))} />
    )
  else if (view === 'voice' && voice !== null)
    screen = (
      <VoiceStep {...head} current={steps.indexOf('voice')} method={voice} refusedBefore={refusal?.modality === 'voice' ? refusal.text : ''}
        onTaken={(sample) => setTaken((before) => ({ ...before, voice: sample }))}
        onNext={() => go(after('voice'), 'forward', () => setRefusal(null))} />
    )
  else if (view === 'fingerprint')
    screen = (
      <ScanStep {...head} current={steps.indexOf('fingerprint')} rate={voice?.sample_rate ?? 16000}
        onTaken={(print) => setTaken((before) => ({ ...before, print }))}
        onResult={(answer) => go('result', 'forward', () => setResult(answer))}
        onAgain={() => start(test.mode, test.finger, 'back')}
        onSampleRefused={(modality, checks: Check[]) => go(modality, 'back', () => {
          // The server checked the sample again and refused it: back to its step, the others kept (H60).
          const reason = !checks.some((check) => !check.passed) ? ''
            : modality === 'face' ? faceRefusal(checks as Parameters<typeof faceRefusal>[0], t)
            : voiceRefusal(checks as Parameters<typeof voiceRefusal>[0], t)
          setRefusal({ modality, text: reason || fu.sampleRefused[modality] || '' })
          setTaken((before) => {
            const kept = { ...before }
            delete kept[modality]
            delete kept.print
            return kept
          })
        })} />
    )
  else if (view === 'result' && result !== null)
    screen = (
      <FusionResultView result={result} taken={taken} weights={weights} rate={voice?.sample_rate ?? 16000} fingers={fingers}
        onAgain={(finger) => start(result.mode, finger, 'back')} onLeave={back} />
    )
  else
    screen = (
      <FusionPage modalities={modalities} method={method} face={face} voice={voice} weights={weights} loadError={loadError}
        onReload={load} lastFinger={lastFinger} onStart={(mode, finger) => start(mode, finger)} />
    )

  const key = view === 'page' || view === 'result' ? view : `${view}-${test.run}`
  return (
    <ViewTransition key={key} enter="vt-route-in" exit="vt-route-out" default="none">
      <div className="view">{screen}</div>
    </ViewTransition>
  )
}

function FusionPage({ modalities, method, face, voice, weights, loadError, onReload, lastFinger, onStart }: {
  modalities: Modalities | null
  method: FusionMethod | null
  face: FaceMethod | null
  voice: VoiceMethod | null
  weights: Weights
  loadError: string
  onReload(): void
  lastFinger: number | null
  onStart(mode: Mode, finger: number | null): void
}) {
  const { t } = useSession()
  const fu = t.fusion
  const p = fu.page
  const navigate = useNavigate()
  const fingers = modalities?.fingerprint?.fingers ?? []
  const enrolled = { fingerprint: fingers.length > 0, face: modalities?.face?.enrolled ?? false, voice: modalities?.voice?.enrolled ?? false }
  const ready = enrolled.fingerprint && (enrolled.face || enrolled.voice)
  const names = (['fingerprint', 'face', 'voice'] as const).filter((modality) => enrolled[modality]).map((modality, index) => (index === 0 ? t.modalities[modality] ?? modality : (t.modalities[modality] ?? modality).toLocaleLowerCase(t.dateLocale)))
  const list = new Intl.ListFormat(t.dateLocale, { type: 'conjunction' }).format(names)
  // An engine the test needs and the server cannot run now: its words, and no test until it can.
  const missing = method === null || !ready ? [] : (['fingerprint', 'face', 'voice'] as const).filter((modality) =>
    (modality === 'fingerprint' || enrolled[modality]) && (!method.available[modality] || (modality === 'face' && face === null) || (modality === 'voice' && voice === null)))
  const usable = method !== null && missing.length === 0
  const ordered = lastFinger !== null && fingers.includes(lastFinger) ? [lastFinger, ...fingers.filter((each) => each !== lastFinger)] : fingers
  const needed = (['fingerprint', 'face', 'voice'] as const).filter((modality) =>
    modality === 'fingerprint' ? !enrolled.fingerprint : !enrolled.face && !enrolled.voice)
  const pages = { fingerprint: '/fingerprint', face: '/face', voice: '/voice' }
  const parts = arcsOf(weights)

  return (
    <section className="modality fusion-page">
      <div className="modality__column">
        <div className="flow__back">
          <IconButton icon="back" label={t.backHome} className="icon-btn--back" onClick={() => navigate('/')} />
        </div>
        <p className="eyebrow">{fu.name}</p>
        <h1 className="flow__title"><TextSwap text={modalities === null ? ' ' : ready ? p.ready : p.notReady} /></h1>
        <p className="lead flow__line"><TextSwap text={modalities === null ? ' ' : ready ? p.line(list) : p.needs} /></p>
        {loadError !== '' && modalities === null ? (
          <Arriving>
            <Notice tone="alert" role="alert" still>{loadError}</Notice>
            <div className="flow__actions"><button type="button" className="primary" onClick={onReload}>{fu.tryAgain}</button></div>
          </Arriving>
        ) : (
          <div className="flow__actions">
            {modalities === null ? null : ready ? (
              <>
                {fingers.length > 1 ? (
                  <PillMenu className="primary" label={withRatios(p.verify)} disabled={!usable} ariaLabel={p.verifyWith}
                    items={ordered.map((finger) => ({ key: String(finger), label: capital(t.fingerprint.fingers[finger] ?? '', t.dateLocale), current: finger === lastFinger }))}
                    onChoose={(key) => onStart('verify', Number(key))} />
                ) : (
                  <button type="button" className="primary" disabled={!usable} onClick={() => onStart('verify', fingers[0] ?? null)}>
                    <span>{withRatios(p.verify)}</span>
                  </button>
                )}
                <button type="button" className="secondary" disabled={!usable} onClick={() => onStart('identify', null)}><span>{withRatios(p.identify)}</span></button>
              </>
            ) : (
              needed.map((modality, index) => (
                <button key={modality} type="button" className={index === 0 ? 'primary' : 'secondary'} onClick={() => navigate(pages[modality])}>
                  {p.enrol[modality]}
                </button>
              ))
            )}
            <InfoTip label={p.about}>
              {p.rules(weights, (method?.policy.threshold ?? 75).toLocaleString(t.dateLocale),
                ratioText(ratioOf(method?.policy.threshold ?? 75, method?.policy.budget ?? 6), t.dateLocale, true))
                .map((rule) => <p key={rule} className="popover__text">{rule}</p>)}
            </InfoTip>
          </div>
        )}
        {missing.map((modality) => <Notice key={modality} tone="alert" role="alert" still>{fu.errors[`${modality}_unavailable`] ?? t.unexpected}</Notice>)}
      </div>
      <div className="modality__stage">
        <ViewTransition name={FUSION_GLASS} share="vt-plate" enter="vt-fade" exit="vt-fade" default="none">
          <div className="modality__plate fusion-plate" role="img" aria-label={p.arcs(parts.map((part) =>
            `${t.modalities[part.modality] ?? ''} ${weights[part.modality]}${enrolled[part.modality] ? '' : `, ${p.notEnrolled}`}`).join('; '))}>
            <Arcs enrolled={enrolled} weights={weights} />
            {parts.map((part) => {
              const middle = (((part.from + part.to) / 2) * Math.PI) / 180
              const x = Math.sin(middle)
              const side = x > 0.2 ? 'is-right' : x < -0.2 ? 'is-left' : 'is-middle'
              return (
                <span key={part.modality} className={`arc-label ${side}`} data-on={enrolled[part.modality] ? 'yes' : undefined} aria-hidden="true"
                  style={{ left: `${50 + 25 * x}%`, top: `${50 - 31.25 * Math.cos(middle)}%` }}>
                  <b dir="ltr">{weights[part.modality]}</b>
                  <span>{t.modalities[part.modality]}</span>
                </span>
              )
            })}
          </div>
        </ViewTransition>
      </div>
    </section>
  )
}
