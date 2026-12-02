// The scan of flow 2 (Light Table 3, 2026-11-30), for verification and identification alike: the column says in a
// few words what happens now, and the stage is the scanner's glass. While the scanner waits for the finger or its
// lift, the glass's rim is the sensor's red, the scanner's own light (H22); a capture develops on it in 480 ms, a
// refused one stays faded with its reason in the column, and the capture's checks are behind the info control on the
// glass. The glass is the capture that flies on to the result (CAPTURE).
import { ViewTransition, type ReactNode, type Ref } from 'react'
import type { Check } from '../../../shared/bridge'
import { InfoTip, NumberRoll, TextSwap } from '../motion/parts'
import { useSession } from '../session'
import { Plate } from '../ui/Plate'
import { Steps } from '../ui/Steps'
import { withRatios } from '../ui/ratios'
import { CAPTURE } from './flow'
import { Checks } from './checks'

/** The side, in CSS pixels, at which the glass's print is drawn; its box decides how large it shows. */
export const PRINT_SIDE = 560

/** The capture's quality as NFIQ 2 scored it, from its checks. */
export function qualityOf(checks: Check[] | null | undefined): number | null {
  const score = checks?.find((check) => check.name === 'quality')?.score
  return typeof score === 'number' ? score : null
}

export function ScanPlate({ image, refused = false, sensing, develop, checks, marks, shared, name, children }: {
  /** The capture on the glass, or null while the scanner waits for the first one. */
  image: string | null
  refused?: boolean
  /** The scanner waits for the finger or for its lift. */
  sensing: boolean
  /** The capture arrives from the scanner now, and develops on the glass; one compared again is simply there. */
  develop: boolean
  checks?: Check[] | null | undefined
  /** The comparisons with the stored templates, done of all, as dots under the glass. */
  marks?: { done: number; total: number } | null | undefined
  /** The glass is the capture that flies on (CAPTURE); a glass without a capture never flies. */
  shared: boolean
  /** The glass itself grows from and into another element of this name (the combined test's glass, flow 5). */
  name?: string | undefined
  /** What lies over the glass: the capture kept, before it flies (flow 5). */
  children?: ReactNode
}) {
  const { t } = useSession()
  const f = t.fingerprint
  const glass = (
    <div className="scan-plate__glass" role="img" aria-label={image === null ? f.scan.glass : f.verification.image}>
      {image !== null && (
        <Plate key={image} image={image} size={PRINT_SIDE} fill state={refused ? 'rejected' : 'captured'}
          className={develop ? 'scan-plate__print is-developing' : 'scan-plate__print'} />
      )}
      {children}
    </div>
  )
  return (
    <div className="scan-plate" data-sensing={sensing ? 'yes' : undefined} data-state={refused ? 'rejected' : image === null ? 'empty' : 'captured'}>
      {name !== undefined ? <ViewTransition name={name} share="vt-plate" enter="vt-fade" exit="vt-fade" default="none">{glass}</ViewTransition>
        : shared && image !== null ? <ViewTransition name={CAPTURE} share="vt-plate" default="none">{glass}</ViewTransition> : glass}
      {checks && checks.length > 0 && (
        <InfoTip label={f.scan.checks} align="end" className="scan-plate__info">
          <Checks checks={checks} />
        </InfoTip>
      )}
      {marks && (
        <ol className="scan-plate__marks" aria-hidden="true">
          {Array.from({ length: marks.total }, (_, index) => <li key={index} className={index < marks.done ? 'is-done' : undefined} />)}
        </ol>
      )}
    </div>
  )
}

/** The column's head: what the flow is, where it stands, and what happens now. */
export function ScanHead({ eyebrow, steps, label, current, reached, title, line, refusal, quote = false, ref }: {
  ref?: Ref<HTMLHeadingElement>
  /** The headline is a sentence to read aloud (the voice, flow 4), set smaller than a headline. */
  quote?: boolean | undefined
  eyebrow: string
  steps: string[]
  label: string
  current: number
  reached: (index: number) => boolean
  title: string
  line?: string | undefined
  refusal?: string | undefined
}) {
  return (
    <>
      <p className="eyebrow">{withRatios(eyebrow)}</p>
      <Steps label={label} steps={steps} current={current} reached={reached} />
      <h1 ref={ref} className={quote ? 'scan__title is-quote' : 'scan__title'} tabIndex={-1}><TextSwap text={title} /></h1>
      <p className="scan__line" role="status" aria-live="polite">{refusal || line ? <TextSwap text={refusal || line || ''} /> : null}</p>
    </>
  )
}

/** NFIQ 2's score of the capture on the glass, rolling to its value, with the minimum under it. */
export function Quality({ score, minimum }: { score: number | null; minimum: number }) {
  const { t } = useSession()
  return (
    <div className="scan__quality" data-shown={score === null ? undefined : 'yes'}>
      <span className="scan__quality-value">{score === null ? '' : <NumberRoll value={score} format={(value) => String(value)} />}</span>
      <span className="scan__quality-label">{t.fingerprint.scan.quality(minimum)}</span>
    </div>
  )
}

/** The scan's layout: the column beside the stage. */
export function ScanLayout({ column, stage, className }: { column: ReactNode; stage: ReactNode; className?: string }) {
  return (
    <section className={className ? `flow scan ${className}` : 'flow scan'}>
      <div className="flow__column">{column}</div>
      <div className="flow__stage">{stage}</div>
    </section>
  )
}
