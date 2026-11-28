// H63: a method's threshold changed in its own report, in Light Table 3 (H22, 2026-11-28): the editor grows out of the
// threshold's handle as glass and holds both steps, the second sliding in over the first. First the new value (typed,
// stepped, or dragged on the rail), where it comes from (one of a few answers, or the administrator's own words; it is
// required, H16) and whether it is provisional, with how many stored attempts it would have decided otherwise (each
// keeps its own decision; the details behind the info control); then the password, with the change in one line.
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import type { MethodReport, ThresholdPreview } from '../../../shared/bridge'
import { Chip, IconButton, InfoTip, NumberRoll } from '../motion/parts'
import { D, EASE, tween, useReduced } from '../motion/time'
import { PasswordField } from '../PasswordField'
import { useSession } from '../session'
import { Icon } from '../ui/Icon'
import { Tag } from '../ui/Tag'
import { snapped } from './ReportCharts'

// Where a new value comes from: one of these, or the administrator's own words.
export const ORIGINS = ['measured', 'research', 'published'] as const
export type OriginChoice = (typeof ORIGINS)[number] | 'other'

export interface Editing {
  code: MethodReport['code']
  from: number // the threshold the administrator saw; the server refuses the change if another one changed it since
  value: number
  origin: string // as it is stored: the answer's words, or the administrator's own
  choice: OriginChoice | null
  provisional: boolean
  step: 'edit' | 'confirm'
  open: boolean // the handle grew into the editor; before that only the handle moves
}

// Each scale's values: whole pairs from 1 to 10,000, or a similarity from 0.001 to 0.999 in thousandths.
export const BOUNDS = {
  pairs: { min: 1, max: 10_000, step: 1 },
  similarity: { min: 0.001, max: 0.999, step: 0.001 },
} as const
export const ORIGIN_LONGEST = 120

const MODES = ['verify', 'identify'] as const

// What the new value would have decided otherwise, in each mode and each direction.
export function changedOf(preview: ThresholdPreview): number {
  return MODES.reduce((sum, mode) => sum + preview[mode].to_rejected + preview[mode].to_accepted, 0)
}

// The value typed in the field, if it is one the method's scale takes: whole pairs, or a similarity with a decimal
// point or comma (never a thousands separator, which would read 10,000 pairs as 10).
function parsed(raw: string, scale: 'pairs' | 'similarity'): number | null {
  const text = raw.trim()
  if (!(scale === 'pairs' ? /^\d+$/ : /^\d*[.,]?\d+$/).test(text)) return null
  const value = Number(text.replace(',', '.'))
  const bounds = BOUNDS[scale]
  return Number.isFinite(value) && value >= bounds.min && value <= bounds.max && snapped(value, bounds) === value ? value : null
}

// A value as the field shows it: whole pairs, or a similarity in thousandths, without grouping.
const fieldText = (value: number, scale: 'pairs' | 'similarity') => (scale === 'pairs' ? String(Math.round(value)) : value.toFixed(3))

// The answers a method offers for where its value comes from: the research's for the fingerprint, the model's own for
// the face and the voice.
export const originsOf = (report: MethodReport) =>
  ORIGINS.filter((origin) => origin === 'measured' || (report.modality === 'fingerprint' ? origin === 'research' : origin === 'published'))

export function ThresholdEditor({ report, editing, preview, name, shown, onChange, onNext, onBack, onCancel, onSave }: {
  report: MethodReport
  editing: Editing
  preview: ThresholdPreview | null
  name: string
  shown(value: number): string // a value as the report writes it
  onChange(change: Partial<Editing>): void
  onNext(): void
  onBack(): void
  onCancel(): void
  onSave(password: string): Promise<string | null> // the problem to show, if the change was refused
}) {
  const { t, language } = useSession()
  const reduced = useReduced()
  const e = t.reports.edit
  const confirming = editing.step === 'confirm'
  // Forward slides with the reading direction, back against it.
  const along = (language === 'he' ? -1 : 1) * (confirming ? 1 : -1)
  return (
    // Escape anywhere in the editor ends the change, as its close button does.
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
            ? <Confirm report={report} editing={editing} name={name} shown={shown} onBack={onBack} onCancel={onCancel} onSave={onSave} />
            : <Edit report={report} editing={editing} preview={preview} name={name} onChange={onChange} onNext={onNext} onCancel={onCancel} />}
        </motion.div>
      </AnimatePresence>
      <p className="visually-hidden" aria-live="polite">{confirming ? e.confirmTitle : ''}</p>
    </div>
  )
}

function Edit({ report, editing, preview, name, onChange, onNext, onCancel }: {
  report: MethodReport
  editing: Editing
  preview: ThresholdPreview | null
  name: string
  onChange(change: Partial<Editing>): void
  onNext(): void
  onCancel(): void
}) {
  const { t } = useSession()
  const e = t.reports.edit
  const scale = report.scale
  const ids = useId()
  // The field's text while it is typed in, with the value it stood for: once the value moves on the rail or by the
  // buttons, the field shows that value instead.
  const [typed, setTyped] = useState<{ text: string; at: number } | null>(null)
  const valueField = useRef<HTMLInputElement>(null)
  const otherField = useRef<HTMLInputElement>(null)

  // The change starts in the value's field.
  useEffect(() => {
    valueField.current?.focus({ preventScroll: true })
  }, [])

  const int = (n: number) => n.toLocaleString(t.dateLocale)
  const typing = typed !== null && typed.at === editing.value ? typed.text : null
  const valid = typing === null || parsed(typing, scale) !== null
  const origin = editing.origin.trim()
  const current = preview !== null && preview.threshold === editing.value
  const same = editing.value === report.threshold && origin === (report.origin ?? '') && editing.provisional === report.provisional
  const ready = valid && current && origin.length >= 1 && origin.length <= ORIGIN_LONGEST && !same
  const changed = preview === null ? 0 : changedOf(preview)
  const bounds = BOUNDS[scale]

  function stepBy(direction: number, event: MouseEvent) {
    onChange({ value: snapped(editing.value + direction * (event.shiftKey ? 10 : 1) * bounds.step, bounds) })
  }

  function chooseOrigin(choice: OriginChoice) {
    if (choice === 'other') {
      onChange({ choice, origin: '' })
      requestAnimationFrame(() => otherField.current?.focus({ preventScroll: true }))
    } else onChange({ choice, origin: e.origins[choice] })
  }

  const lines = preview === null ? [] : MODES.flatMap((mode) => [
    preview[mode].to_rejected > 0 ? e.toRejected[mode](preview[mode].to_rejected, int(preview[mode].to_rejected)) : null,
    preview[mode].to_accepted > 0 ? e.toAccepted[mode](preview[mode].to_accepted, int(preview[mode].to_accepted)) : null,
  ]).filter((line): line is string => line !== null)

  return (
    <div className="tedit">
      <div className="tedit__top">
        <p className="tedit__title">{e.title}<bdi className="latin">{name}</bdi></p>
        <IconButton icon="close" label={e.cancel} onClick={onCancel} tip={false} />
      </div>
      <div className="tedit__value" dir="ltr">
        <IconButton icon="minus" label={e.lower} onClick={(event) => stepBy(-1, event)} disabled={editing.value <= bounds.min} />
        <input id={`${ids}-value`} ref={valueField} className="tedit__figure" type="text" inputMode="decimal" dir="ltr" aria-label={e.value}
          autoComplete="off" spellCheck={false} aria-invalid={!valid || undefined}
          value={typing ?? fieldText(editing.value, scale)}
          onChange={(event) => {
            const value = parsed(event.target.value, scale)
            setTyped({ text: event.target.value, at: value ?? editing.value })
            if (value !== null) onChange({ value })
          }}
          onBlur={() => setTyped(null)} />
        {e.unit[scale] !== '' && <span className="tedit__unit">{e.unit[scale]}</span>}
        <IconButton icon="plus" label={e.raise} onClick={(event) => stepBy(1, event)} disabled={editing.value >= bounds.max} />
      </div>
      <div className="tedit__origin">
        <p className="tedit__label" id={`${ids}-origin`}>{e.originShort}</p>
        <div className="tedit__chips" role="group" aria-labelledby={`${ids}-origin`}>
          {[...originsOf(report), 'other' as const].map((choice) => (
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
      <div className="tedit__row">
        <Chip on={editing.provisional} aria-pressed={editing.provisional} onClick={() => onChange({ provisional: !editing.provisional })}>
          {e.provisional}
        </Chip>
      </div>
      <div className="tedit__preview" aria-busy={!current}>
        <p aria-live="polite">
          {preview === null ? '' : changed > 0 ? (
            <>
              <span className="tedit__changed"><NumberRoll value={changed} format={int} /></span>
              {' '}{e.of(int(preview.n))} {e.changed(changed)}
            </>
          ) : e.none}
        </p>
        {preview !== null && (
          <InfoTip label={e.previewAbout} align="end">
            {lines.map((line) => <p key={line} className="popover__text">{line}</p>)}
            <p className="popover__text">{e.keep}</p>
            <p className="popover__text">{e.follow}</p>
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

function Confirm({ report, editing, name, shown, onBack, onCancel, onSave }: {
  report: MethodReport
  editing: Editing
  name: string
  shown(value: number): string
  onBack(): void
  onCancel(): void
  onSave(password: string): Promise<string | null>
}) {
  const { t } = useSession()
  const e = t.reports.edit
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  // The password's step starts in its own field, and returns to it after a refusal.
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
          <bdi className="latin">{name}</bdi>
          {editing.value === report.threshold
            ? e.stays(shown(editing.value), e.unit[report.scale])
            : e.change(shown(report.threshold), shown(editing.value), e.unit[report.scale])}
        </p>
        <p className="tedit__origin-line">
          <bdi>{editing.origin.trim()}</bdi>
          {editing.provisional && <Tag>{e.provisionalTag}</Tag>}
        </p>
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
