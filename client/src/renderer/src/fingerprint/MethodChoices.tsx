// H38, H42: one method catalog for verification and gallery identification. In Light Table 3 (flow 2, 2026-11-30) each
// method is a card on the stage: its name, its threshold and the two figures people choose by, accuracy and speed; how
// it works and where the figures come from are behind info controls. An ink frame slides to the chosen card (a 0.3 s
// spring; from the keyboard at once). H74: with five cards, a provisional threshold is tagged in one word, and an
// unavailable method carries only its unavailable tag, so that the choice keeps to the words at rest.
import { motion } from 'motion/react'
import { useState } from 'react'
import type { FingerprintAlgorithm, FingerprintMethod } from '../../../shared/bridge'
import { InfoTip, Waiting } from '../motion/parts'
import { instant, spring } from '../motion/time'
import { useSession } from '../session'
import { Notice } from '../ui/Notice'
import { Tag } from '../ui/Tag'

// True accepts at a 0.1% false-accept target in SD302 pair comparisons on other scanners (RxJ, and QxJ in the card's
// details), and the processing after a capture estimated from H10 on this computer: with three comparisons for
// verification, for the new template alone for identification, whose details add the cost of each stored template.
const FIGURES: Record<FingerprintAlgorithm, { rxj: string; qxj: string; verification: string; identification: string }> = {
  'opencv-sift': { rxj: '70.8', qxj: '68.1', verification: '0.7', identification: '0.25' },
  // H71: at its threshold (10) on SD302's test pairs; the same templates; its comparison takes 0.26 s (the median of
  // live002's 435 pairs, one thread)
  'sift-geometry': { rxj: '96.9', qxj: '93.9', verification: '1.0', identification: '0.25' },
  // H74: the research's test pairs at FAR 0.1 % (its F7); through the engine, describing a capture takes 0.23 s on this
  // computer's GPU and a comparison 10 ms (medians of 12 of live002's captures). H77: the 128 window (F8) has the same
  // test results, and in the research's matcher a probe described at its 16 px grid takes 0.22 s (mean of live002's 30
  // captures)
  'dense-cnn': { rxj: '99.6', qxj: '96.9', verification: '0.3', identification: '0.2' },
  'pore-sift': { rxj: '77.9', qxj: '78.5', verification: '3.2', identification: '3.1' },
  'learned-pore': { rxj: '95.1', qxj: '93.4', verification: '3.2', identification: '3.2' },
}

/** H78: the methods whose story exists (stage 1, approved on 2026-12-12: OpenCV SIFT and SIFT + geometry; stage 2, approved
 * on 2026-12-13: Pore SIFT and Pore CNN). */
const STORIES = new Set<FingerprintAlgorithm>(['opencv-sift', 'sift-geometry', 'pore-sift', 'learned-pore'])

export function MethodChoices({ methods, algorithm, onChoose, error, onRetry, purpose = 'verification', compared = [], onStory }: {
  methods: FingerprintMethod[]
  algorithm: FingerprintAlgorithm
  onChoose: (algorithm: FingerprintAlgorithm) => void
  error: string
  onRetry: () => void
  purpose?: 'verification' | 'identification'
  /** H59: the methods the shown capture was already compared with. */
  compared?: FingerprintAlgorithm[] | undefined
  /** H78: opens a method's animated story, from its card's info. */
  onStory?: ((method: FingerprintMethod) => void) | undefined
}) {
  const { t } = useSession()
  const f = t.fingerprint
  const m = f.methods
  const identifying = purpose === 'identification'
  const [via, setVia] = useState<'pointer' | 'keyboard'>('pointer')
  return (
    <div className="methods__cards">
      <fieldset className="method-choices" onPointerDown={() => setVia('pointer')} onKeyDown={() => setVia('keyboard')}>
        <legend className="visually-hidden">{identifying ? f.identification.methodChoice : f.methodChoice}</legend>
        {methods.map((method) => {
          const figures = FIGURES[method.code]
          const name = f.methodNames[method.code] ?? method.code
          const chosen = algorithm === method.code
          return (
            <div key={method.code} className={chosen ? "method-option is-chosen" : "method-option"}>
              <label className={method.available ? 'method-choice' : 'method-choice unavailable'}>
                <input type="radio" name="fingerprint-method" value={method.code} checked={chosen}
                  aria-labelledby={`method-${purpose}-${method.code}`} disabled={!method.available} onChange={() => onChoose(method.code)} />
                {chosen && (
                  <motion.span className="method-frame" layoutId={`method-frame-${purpose}`} aria-hidden="true"
                    transition={via === 'keyboard' ? instant : spring('slide')} />
                )}
                <span className="method-main">
                  <span className="method-radio" aria-hidden="true" />
                  <strong className="method-name latin" id={`method-${purpose}-${method.code}`}>{name}</strong>
                  <span className="method-threshold">
                    <span>{f.verification.threshold(method.threshold)}</span>
                    {method.threshold_provisional && method.available && <Tag>{m.provisional}</Tag>}
                    {compared.includes(method.code) && <Tag tone="ink">{f.capture.compared}</Tag>}
                    {!method.available && <Tag tone="alert">{f.methodUnavailableShort}</Tag>}
                  </span>
                </span>
                <span className="method-figure">
                  <span className="figure-value">{figures.rxj}<span className="figure-unit">%</span></span>
                  <span className="figure-label">{m.accuracy}</span>
                </span>
                <span className="method-figure">
                  <span className="figure-value">
                    {identifying ? figures.identification : figures.verification}
                    {f.figureUnit && <span className="figure-unit">{f.figureUnit}</span>}
                  </span>
                  <span className="figure-label">{identifying ? m.speedIdentify : m.speed}</span>
                </span>
              </label>
              <InfoTip label={m.howItWorks(name)} align="end" className="method-info">
                {!method.available && <p className="popover__text">{f.methodUnavailable}</p>}
                <p className="popover__text">{f.methodDescriptions[method.code]}</p>
                <p className="popover__text">{m.qxj(figures.qxj)}</p>
                {identifying && <p className="popover__text">{f.identification.figureSpeed[method.code]}</p>}
                {onStory && STORIES.has(method.code) && (
                  <p className="popover__action">
                    <button type="button" className="small" onClick={() => onStory(method)}>{m.watch}</button>
                  </p>
                )}
              </InfoTip>
            </div>
          )
        })}
      </fieldset>
      {error ? (
        <div className="methods__problem">
          <Notice tone="alert" role="alert" still>{error}</Notice>
          <button type="button" className="secondary" onClick={onRetry}>{f.tryAgain}</button>
        </div>
      ) : methods.length === 0 && <Waiting text={t.loading} />}
    </div>
  )
}
