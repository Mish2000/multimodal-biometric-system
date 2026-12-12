// The method's choice of flow 2 (Light Table 3, 2026-11-30), for verification and identification alike (H38, H40, H42):
// the column names the mode and, for verification, the finger, which flies here from the fingers' headline; the stage
// holds the methods' cards. After a result the capture waits in the column on its own plate (H59), and the scan starts
// only on an explicit press (H40).
import { useEffect, useRef, ViewTransition } from 'react'
import type { FingerprintAlgorithm, FingerprintMethod } from '../../../shared/bridge'
import { IconButton, InfoTip } from '../motion/parts'
import { useSession } from '../session'
import { Notice } from '../ui/Notice'
import { withRatios } from '../ui/ratios'
import { CaptureCard, type LastCapture } from './capture'
import { MethodChoices } from './MethodChoices'

/** The finger's name, which flies between the fingers' headline and the methods' headline. */
export const FINGER_TITLE = 'finger-title'

export function Methods({ mode, finger, methods, methodError, onRetry, algorithm, onChoose, capture, blocked, onStart, onBack, onStory }: {
  mode: 'verify' | 'identify'
  /** Verification's finger, the headline. */
  finger: number | null
  methods: FingerprintMethod[]
  methodError: string
  onRetry: () => void
  algorithm: FingerprintAlgorithm
  onChoose: (algorithm: FingerprintAlgorithm) => void
  /** H59: the last result's capture, while another method may still compare it again. */
  capture: LastCapture | null
  /** Why nothing can start yet (H15: identification without an enrolled finger). */
  blocked?: string | undefined
  onStart: (fromCapture: boolean) => void
  onBack: () => void
  /** H78: opens a method's animated story (a development build, until its stage is approved). */
  onStory?: ((method: FingerprintMethod) => void) | undefined
}) {
  const { t } = useSession()
  const f = t.fingerprint
  const m = f.methods
  const verify = mode === 'verify'
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  const selected = methods.find((method) => method.code === algorithm)
  const methodName = f.methodNames[algorithm] ?? algorithm
  // H59: another method than those the capture was compared with may compare it again, or the finger is scanned anew.
  const again = capture !== null && !capture.compared.includes(algorithm)
  const disabled = !selected?.available

  return (
    <section className="flow methods">
      <div className="flow__column">
        <div className="flow__back">
          <IconButton icon="back" label={f.back} className="icon-btn--back" onClick={onBack} />
        </div>
        <p className="eyebrow">{withRatios(verify ? f.verification.eyebrow : f.identification.eyebrow)}</p>
        <h1 ref={heading} tabIndex={-1} className="flow__title">
          {verify && finger !== null ? (
            <ViewTransition name={FINGER_TITLE} share="vt-title" default="none">
              <span className="flow__name">{f.fingers[finger]}</span>
            </ViewTransition>
          ) : f.identification.headline}
        </h1>
        <p className="lead flow__line">
          <span>{verify ? m.line.verify : m.line.identify}</span>
          <InfoTip label={m.about}>
            <p className="popover__text">{verify ? f.methodLead : f.identification.explanation(methodName)}</p>
            {!verify && <p className="popover__text">{f.identification.privacy}</p>}
            {capture !== null && <p className="popover__text">{f.capture.window}</p>}
          </InfoTip>
        </p>
        {capture !== null && <CaptureCard capture={capture} mode={mode} />}
        {blocked ? (
          <>
            <Notice still>{blocked}</Notice>
            <div className="flow__actions">
              <button type="button" className="primary" onClick={onBack}>{f.identification.enrol}</button>
            </div>
          </>
        ) : (
          <div className="flow__actions">
            {again ? (
              <>
                <button type="button" className="primary" disabled={disabled} onClick={() => onStart(true)}>{f.capture.reuse}</button>
                <button type="button" className="secondary" disabled={disabled} onClick={() => onStart(false)}>{f.capture.rescan}</button>
              </>
            ) : (
              <button type="button" className="primary" disabled={disabled} onClick={() => onStart(false)}>
                {verify ? f.verification.begin : f.identification.begin}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="flow__stage">
        <MethodChoices methods={methods} algorithm={algorithm} onChoose={onChoose} error={methodError} onRetry={onRetry}
          purpose={verify ? 'verification' : 'identification'} compared={capture?.compared} onStory={onStory} />
        {methods.length > 0 && (
          <div className="methods__foot">
            <InfoTip label={m.figuresAbout} align="end">
              <p className="popover__text">{verify ? f.figuresNote : f.identification.figuresNote}</p>
            </InfoTip>
          </div>
        )}
      </div>
    </section>
  )
}
