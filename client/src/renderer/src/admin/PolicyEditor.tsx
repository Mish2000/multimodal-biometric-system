// H64: a new version of the combined test's policy, changed in its own report as a method's threshold is (H63), in
// Light Table 3 (H22): the editor grows out of the threshold's handle on the 0 to 100 rail and holds both steps. First
// each part's share, set by the two dividers of one bar (whole numbers from 5 to 90 that sum to 100), and the threshold
// (whole points from 55 to 95, also dragged on the rail), with what the threshold means and how far a photo and a
// recording reach without a matching finger, which must stay below it; where the version comes from; and how many stored
// tests it would have decided otherwise, while the report's bars move to where the tests would stand. Then the password,
// with the version in one line.
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import type { HistoryModality, PolicyPreview } from '../../../shared/bridge'
import { ratioOf, ratioText } from '../fusion/shared'
import { Chip, IconButton, InfoTip, NumberRoll } from '../motion/parts'
import { D, EASE, tween, useReduced } from '../motion/time'
import { PasswordField } from '../PasswordField'
import { useSession } from '../session'
import { Icon } from '../ui/Icon'
import { ORIGIN_LONGEST, type OriginChoice } from './ThresholdEditor'

export type Weights = Record<HistoryModality, number>
export const PARTS = ['fingerprint', 'face', 'voice'] as const satisfies readonly HistoryModality[]
export const POLICY_BOUNDS = { min: 55, max: 95, step: 1 } as const
const SHARE = { min: 5, max: 90 } as const
const ORIGINS = ['measured', 'research'] as const
const MODES = ['verify', 'identify'] as const

export interface PolicyEditing {
  from: number // the version the administrator saw; the server refuses the save if another one saved a version since
  fromWeights: Weights
  fromThreshold: number
  budget: number // the evidence the parts share, copied to the new version: it gives the threshold's ratio
  weights: Weights
  threshold: number
  origin: string // as it is stored: the answer's words, or the administrator's own
  choice: OriginChoice | null
  step: 'edit' | 'confirm'
  open: boolean // the handle grew into the editor; before that only the handle moves
}

// How far a photo and a recording reach without a matching finger: both in full, the finger saying nothing.
export const withoutFinger = (weights: Weights) => 50 + (weights.face + weights.voice) / 2
export const safe = (weights: Weights, threshold: number) => withoutFinger(weights) < threshold
export const sameWeights = (a: Weights, b: Weights) => PARTS.every((part) => a[part] === b[part])

// What a version would have decided otherwise, in each mode and each direction, and what cannot be told.
export function changedOf(preview: PolicyPreview): number {
  return MODES.reduce((sum, mode) => sum + preview[mode].to_rejected + preview[mode].to_accepted, 0)
}

// The preview that answers this very version, if it has come.
export const answering = (preview: PolicyPreview | null, editing: PolicyEditing) =>
  preview !== null && preview.threshold === editing.threshold && sameWeights(preview.weights, editing.weights) ? preview : null

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

// A divider between two parts at a new place, the third part unchanged: the first divider moves the fingerprint's and
// the face's shares, the second the face's and the voice's.
function cutAt(weights: Weights, which: 0 | 1, at: number): Weights {
  const place = Math.round(at)
  if (which === 0) {
    const both = weights.fingerprint + weights.face
    const fingerprint = clamp(place, Math.max(SHARE.min, both - SHARE.max), Math.min(SHARE.max, both - SHARE.min))
    return { ...weights, fingerprint, face: both - fingerprint }
  }
  const start = weights.fingerprint
  const end = clamp(place, Math.max(start + SHARE.min, 100 - SHARE.max), Math.min(start + SHARE.max, 100 - SHARE.min))
  return { ...weights, face: end - start, voice: 100 - end }
}

export function PolicyEditor({ editing, preview, onChange, onNext, onBack, onCancel, onSave }: {
  editing: PolicyEditing
  preview: PolicyPreview | null
  onChange(change: Partial<PolicyEditing>): void
  onNext(): void
  onBack(): void
  onCancel(): void
  onSave(password: string): Promise<string | null> // the problem to show, if the version was refused
}) {
  const { t, language } = useSession()
  const reduced = useReduced()
  const confirming = editing.step === 'confirm'
  const along = (language === 'he' ? -1 : 1) * (confirming ? 1 : -1)
  return (
    <div className="tedit-steps" onKeyDown={(event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onCancel()
    }}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.div
          key={editing.step}
          className="tedit-step"
          initial={reduced ? { opacity: 0 } : { opacity: 0, x: 16 * along }}
          animate={{ opacity: 1, x: 0, transition: tween(D.routeIn, EASE.out, 40) }}
          exit={reduced ? { opacity: 0, transition: tween(D.routeOut) } : { opacity: 0, x: -12 * along, transition: tween(D.routeOut) }}
        >
          {confirming
            ? <Confirm editing={editing} onBack={onBack} onCancel={onCancel} onSave={onSave} />
            : <Edit editing={editing} preview={preview} onChange={onChange} onNext={onNext} onCancel={onCancel} />}
        </motion.div>
      </AnimatePresence>
      <p className="visually-hidden" aria-live="polite">{confirming ? t.reports.edit.confirmTitle : ''}</p>
    </div>
  )
}

function Edit({ editing, preview, onChange, onNext, onCancel }: {
  editing: PolicyEditing
  preview: PolicyPreview | null
  onChange(change: Partial<PolicyEditing>): void
  onNext(): void
  onCancel(): void
}) {
  const { t } = useSession()
  const e = t.reports.edit
  const pe = t.reports.policyEdit
  const ids = useId()
  const [typed, setTyped] = useState<{ text: string; at: number } | null>(null)
  const valueField = useRef<HTMLInputElement>(null)
  const otherField = useRef<HTMLInputElement>(null)

  // The change starts in the threshold's field, as a method's does.
  useEffect(() => {
    valueField.current?.focus({ preventScroll: true })
  }, [])

  const int = (n: number) => n.toLocaleString(t.dateLocale)
  const plain = (n: number) => n.toLocaleString(t.dateLocale, { maximumFractionDigits: 1 })
  const typing = typed !== null && typed.at === editing.threshold ? typed.text : null
  const parsedValue = (raw: string) => {
    const text = raw.trim()
    const value = /^\d+$/.test(text) ? Number(text) : NaN
    return value >= POLICY_BOUNDS.min && value <= POLICY_BOUNDS.max ? value : null
  }
  const valid = typing === null || parsedValue(typing) !== null
  const reach = withoutFinger(editing.weights)
  const allowed = safe(editing.weights, editing.threshold)
  const origin = editing.origin.trim()
  const shown = answering(preview, editing)
  const same = sameWeights(editing.weights, editing.fromWeights) && editing.threshold === editing.fromThreshold
  const ready = valid && allowed && shown !== null && origin.length >= 1 && origin.length <= ORIGIN_LONGEST && !same
  const changed = shown === null ? 0 : changedOf(shown)
  const unknown = shown === null ? 0 : shown.identify.unknown

  function stepBy(direction: number, event: MouseEvent) {
    onChange({ threshold: clamp(editing.threshold + direction * (event.shiftKey ? 10 : 1), POLICY_BOUNDS.min, POLICY_BOUNDS.max) })
  }

  function chooseOrigin(choice: OriginChoice) {
    if (choice === 'other') {
      onChange({ choice, origin: '' })
      requestAnimationFrame(() => otherField.current?.focus({ preventScroll: true }))
    } else onChange({ choice, origin: e.origins[choice] })
  }

  const lines = shown === null ? [] : MODES.flatMap((mode) => [
    shown[mode].to_rejected > 0 ? e.toRejected[mode](shown[mode].to_rejected, int(shown[mode].to_rejected)) : null,
    shown[mode].to_accepted > 0 ? e.toAccepted[mode](shown[mode].to_accepted, int(shown[mode].to_accepted)) : null,
  ]).filter((line): line is string => line !== null)
  if (unknown > 0) lines.push(pe.unknown(unknown, int(unknown)))

  return (
    <div className="tedit pedit">
      <div className="tedit__top">
        <p className="tedit__title">{pe.title}</p>
        <IconButton icon="close" label={e.cancel} onClick={onCancel} tip={false} />
      </div>
      <div className="pedit__weights">
        <p className="visually-hidden" id={`${ids}-weights`}>{pe.weights}</p>
        <ul className="pedit__legend" aria-hidden="true">
          {PARTS.map((part) => (
            <li key={part} data-modality={part}>
              <i className="pedit__swatch" />
              <span>{pe.modality[part]}</span>
              <b><NumberRoll value={editing.weights[part]} format={int} /></b>
            </li>
          ))}
        </ul>
        <WeightsBar weights={editing.weights} labelledBy={`${ids}-weights`} onChange={(weights) => onChange({ weights })} />
      </div>
      <div className="pedit__threshold">
        <div className="pedit__value">
          <p className="tedit__label" id={`${ids}-value`}>{pe.value}</p>
          <div className="tedit__value" dir="ltr">
            <IconButton icon="minus" label={e.lower} onClick={(event) => stepBy(-1, event)} disabled={editing.threshold <= POLICY_BOUNDS.min} />
            <input ref={valueField} className="tedit__figure" type="text" inputMode="numeric" dir="ltr" aria-labelledby={`${ids}-value`}
              autoComplete="off" spellCheck={false} aria-invalid={!valid || undefined}
              value={typing ?? String(editing.threshold)}
              onChange={(event) => {
                const value = parsedValue(event.target.value)
                setTyped({ text: event.target.value, at: value ?? editing.threshold })
                if (value !== null) onChange({ threshold: value })
              }}
              onBlur={() => setTyped(null)} />
            <span className="tedit__unit">{pe.unit}</span>
            <IconButton icon="plus" label={e.raise} onClick={(event) => stepBy(1, event)} disabled={editing.threshold >= POLICY_BOUNDS.max} />
          </div>
        </div>
        <p className="pedit__means">{pe.means(int(editing.threshold), ratioText(ratioOf(editing.threshold, editing.budget), t.dateLocale))}</p>
        <p className={allowed ? 'pedit__rule' : 'pedit__rule pedit__rule--broken'} role={allowed ? undefined : 'alert'}>
          {!allowed && <Icon name="alert" />}
          <span>{allowed ? pe.rule(plain(reach)) : pe.ruleBroken(plain(reach))}</span>
        </p>
      </div>
      <div className="tedit__origin">
        <p className="tedit__label" id={`${ids}-origin`}>{e.originShort}</p>
        <div className="tedit__chips" role="group" aria-labelledby={`${ids}-origin`}>
          {[...ORIGINS, 'other' as const].map((choice) => (
            <Chip key={choice} on={editing.choice === choice} aria-pressed={editing.choice === choice} onClick={() => chooseOrigin(choice)}>
              {choice === 'other' ? e.other : e.origins[choice]}
            </Chip>
          ))}
        </div>
        <AnimatePresence initial={false}>
          {editing.choice === 'other' && (
            <motion.input key="other" ref={otherField} className="tedit__other" type="text" dir="auto" autoComplete="off" maxLength={ORIGIN_LONGEST}
              aria-label={e.origin} placeholder={e.otherHint} value={editing.origin} onChange={(event) => onChange({ origin: event.target.value })}
              initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0, transition: tween(D.enter) }} exit={{ opacity: 0, transition: tween(D.exit) }} />
          )}
        </AnimatePresence>
      </div>
      <div className="tedit__preview" aria-busy={allowed && shown === null}>
        <p aria-live="polite">
          {!allowed || shown === null ? '' : changed > 0 ? (
            <>
              <span className="tedit__changed"><NumberRoll value={changed} format={int} /></span>
              {' '}{e.of(int(shown.n))} {e.changed(changed)}
            </>
          ) : same ? pe.same : e.none}
        </p>
        {allowed && shown !== null && (
          <InfoTip label={e.previewAbout} align="end">
            {lines.map((line) => <p key={line} className="popover__text">{line}</p>)}
            <p className="popover__text">{pe.keep}</p>
            <p className="popover__text">{pe.follow}</p>
          </InfoTip>
        )}
      </div>
      <div className="tedit__actions">
        <button type="button" className="quiet small" onClick={onCancel}>{e.cancel}</button>
        <button type="button" className="primary small" disabled={!ready} onClick={onNext}>{e.next}</button>
      </div>
    </div>
  )
}

// The parts' shares as one bar in the reading direction, the fingerprint first, with a divider between each two:
// dragged, or moved by the arrow keys (Shift for five), one share at a time against its neighbour.
function WeightsBar({ weights, labelledBy, onChange }: { weights: Weights; labelledBy: string; onChange(weights: Weights): void }) {
  const { t, language } = useSession()
  const pe = t.reports.policyEdit
  const bar = useRef<HTMLDivElement>(null)
  const held = useRef<0 | 1 | null>(null)
  const rtl = language === 'he'
  // The shares as the last move left them: moves that come faster than the screen is drawn (keys held, or sent
  // together by assistive technology) each start where the one before ended.
  const latest = useRef(weights)
  useLayoutEffect(() => {
    latest.current = weights
  }, [weights])
  const move = (next: Weights) => {
    if (sameWeights(next, latest.current)) return
    latest.current = next
    onChange(next)
  }
  const cutsOf = (shares: Weights) => [shares.fingerprint, shares.fingerprint + shares.face] as const
  const cuts = cutsOf(weights)

  const shareAt = (clientX: number) => {
    const box = bar.current?.getBoundingClientRect()
    if (box === undefined || box.width === 0) return null
    return ((rtl ? box.right - clientX : clientX - box.left) / box.width) * 100
  }
  const press = (which: 0 | 1) => (event: PointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    event.currentTarget.focus({ preventScroll: true })
    held.current = which
  }
  const drag = (event: PointerEvent<HTMLSpanElement>) => {
    if (held.current === null) return
    const at = shareAt(event.clientX)
    if (at === null) return
    move(cutAt(latest.current, held.current, at))
  }
  const release = () => {
    held.current = null
  }
  const keys = (which: 0 | 1) => (event: KeyboardEvent<HTMLSpanElement>) => {
    const by = event.shiftKey ? 5 : 1
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight'
    const backward = rtl ? 'ArrowRight' : 'ArrowLeft'
    const now = cutsOf(latest.current)[which]
    const moves: Record<string, number> = { [forward]: now + by, ArrowUp: now + by, [backward]: now - by, ArrowDown: now - by, Home: 0, End: 100 }
    const to = moves[event.key]
    if (to === undefined) return
    event.preventDefault()
    event.stopPropagation()
    move(cutAt(latest.current, which, to))
  }
  const names = [[pe.modality.fingerprint, pe.modality.face], [pe.modality.face, pe.modality.voice]] as const
  const parts = [['fingerprint', 'face'], ['face', 'voice']] as const

  return (
    <div ref={bar} className="wbar" role="group" aria-labelledby={labelledBy}>
      {PARTS.map((part) => <span key={part} className="wbar__part" data-modality={part} style={{ width: `${weights[part]}%` }} />)}
      {([0, 1] as const).map((which) => {
        const [before, after] = parts[which]
        return (
          <span
            key={which}
            className="wbar__cut"
            role="slider"
            tabIndex={0}
            style={{ insetInlineStart: `${cuts[which]}%` }}
            aria-label={pe.divider(names[which][0], names[which][1])}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={cuts[which]}
            aria-valuetext={`${names[which][0]} ${weights[before]}, ${names[which][1]} ${weights[after]}`}
            aria-orientation="horizontal"
            onPointerDown={press(which)}
            onPointerMove={drag}
            onPointerUp={release}
            onPointerCancel={release}
            onKeyDown={keys(which)}
          />
        )
      })}
    </div>
  )
}

function Confirm({ editing, onBack, onCancel, onSave }: {
  editing: PolicyEditing
  onBack(): void
  onCancel(): void
  onSave(password: string): Promise<string | null>
}) {
  const { t } = useSession()
  const e = t.reports.edit
  const pe = t.reports.policyEdit
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    box.current?.querySelector('input')?.focus({ preventScroll: true })
  }, [problem])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setProblem(null)
    const refused = await onSave(password)
    setSaving(false)
    setPassword('')
    setProblem(refused)
  }

  return (
    <form className="tedit tedit--confirm" onSubmit={submit} noValidate>
      <div className="tedit__top">
        <p className="tedit__title">{e.confirmTitle}</p>
        <IconButton icon="close" label={e.cancel} onClick={onCancel} tip={false} />
      </div>
      <div className="tedit__change">
        <p className="tedit__summary">
          {pe.summary(editing.from + 1, pe.weightsText(editing.weights), editing.threshold.toLocaleString(t.dateLocale))}
        </p>
        <p className="tedit__origin-line"><bdi>{editing.origin.trim()}</bdi></p>
        <p className="tedit__origin-line">{pe.kept}</p>
      </div>
      <div ref={box}>
        <PasswordField label={e.password} value={password} onChange={setPassword} autoComplete="current-password" />
      </div>
      <AnimatePresence initial={false}>
        {problem !== null && (
          <motion.p key="problem" className="inline-problem" role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0, transition: tween(D.enter) }}
            exit={{ opacity: 0, transition: tween(D.exit) }}>
            <Icon name="alert" />
            {problem}
          </motion.p>
        )}
      </AnimatePresence>
      <div className="tedit__actions">
        <button type="button" className="quiet small" onClick={onBack}>{e.back}</button>
        <button type="submit" className="primary small" disabled={!password || saving}>{e.confirm}</button>
      </div>
    </form>
  )
}
