// H62: the administration area's reports, one per method and one for the combined test (H60), in Light Table 3 (H22,
// approved on 2026-11-28): calm and motion. The six reports are listed beside the chosen one, whose head says where
// it is, its name as a light headline and, at its end, the attempts above the threshold as one light figure over a
// quiet strip of days; the scores stand on the results' rail as the one central object; each mode's figures follow
// without frames. What only explains (the threshold's origin, the notes, the timings) is behind an info control.
// Choosing another report moves the list's highlight, changes the words softly, rolls the figures and reshapes the
// chart; nothing remounts. Sums only, counted by the server in one snapshot, under the history's filters; each report
// leads to the history's same attempts. The page stays still.
// H63: a method's threshold is changed on its own rail (ReportCharts.tsx, ThresholdEditor.tsx), with the report's
// filters cleared while it changes, so the rail and the preview count every attempt.
// H64: the combined test's policy is changed the same way on its 0 to 100 rail (PolicyEditor.tsx): a new version's
// shares and threshold, while the bars move to where the stored tests would stand under it.
import { AnimatePresence, motion } from 'motion/react'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import type {
  CombinedReport,
  MethodReport,
  PolicyPreview,
  PolicyState,
  Report,
  ReportBar,
  ReportCode,
  ReportDates,
  ReportFilters,
  ReportRange,
  ReportsAnswer,
  ThresholdPreview,
  ThresholdState,
} from '../../../shared/bridge'
import { Arriving, IconButton, InfoRows, InfoTip, NumberRoll, TextSwap, Toast } from '../motion/parts'
import { D, instant, ms, spring, tween } from '../motion/time'
import { useSession } from '../session'
import { errorText, type Texts } from '../texts'
import { setOn } from '../thresholdOrigin'
import { Icon } from '../ui/Icon'
import { Notice } from '../ui/Notice'
import { withRatios } from '../ui/ratios'
import { Carry, FilterPill, type Choice } from './FilterPill'
import { METHODS, type HistoryPreset } from './History'
import { DaysStrip, ScoresChart, counted, type ChartEdit, type LegendItem } from './ReportCharts'
import { aimTabs } from './tabs'
import { answering, POLICY_BOUNDS, PolicyEditor, safe, type PolicyEditing } from './PolicyEditor'
import { BOUNDS, ThresholdEditor, type Editing } from './ThresholdEditor'

const PREVIEW_MS = 150 // the preview follows the new value within this

type Mode = 'verify' | 'identify'
interface Chosen {
  dates: ReportDates | null
  mode: Mode | null
  source: 'device' | 'file' | null
}
const NONE: Chosen = { dates: null, mode: null, source: null }
const GROUPS = [
  ['fingerprint', ['opencv-sift', 'sift-geometry', 'dense-cnn', 'pore-sift', 'learned-pore']],
  ['face', ['sface']],
  ['voice', ['ecapa-voxceleb']],
  ['combined', ['combined']],
] as const
const ORDER: ReportCode[] = GROUPS.flatMap(([, codes]) => [...codes])
const MODALITIES = ['fingerprint', 'face', 'voice'] as const
const DAY_MS = 86_400_000

function filtersOf(chosen: Chosen, zone: string): ReportFilters {
  const filters: ReportFilters = { zone }
  if (chosen.dates !== null) filters.dates = chosen.dates
  if (chosen.mode !== null) filters.mode = chosen.mode
  if (chosen.source !== null) filters.source = chosen.source
  return filters
}

// Numbers as the result screens write them.
function numbers(t: Texts) {
  const locale = t.dateLocale
  return {
    int: (n: number) => Math.round(n).toLocaleString(locale),
    plain: (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 3 }),
    third: (n: number) => n.toLocaleString(locale, { minimumFractionDigits: 3, maximumFractionDigits: 3 }),
    seconds: (ms: number) => (ms / 1000).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    factor: (x: number) => Number(x.toPrecision(2)).toLocaleString(locale),
  }
}

// The server's days are the PC's calendar days; written at noon UTC they keep their date in any zone.
const noon = (day: string) => Date.parse(`${day}T12:00:00Z`)
const after = (day: string, days: number) => new Date(noon(day) + days * DAY_MS)
const dayText = (at: Date, t: Texts, month: 'long' | 'short', year = false) =>
  at.toLocaleDateString(t.dateLocale, { day: 'numeric', month, ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' })

const aboveOf = (report: Report) => report.verify.accepted + report.identify.accepted
const nameOf = (report: Report, t: Texts) => (report.code === 'combined' ? t.reports.combined : METHODS[report.code])

export function Reports() {
  const { call, t } = useSession()
  const r = t.reports
  const h = t.history
  const e = r.edit
  const navigate = useNavigate()
  const [chosen, setChosen] = useState<Chosen>(NONE)
  const [code, setCode] = useState<ReportCode>('opencv-sift')
  const [answer, setAnswer] = useState<ReportsAnswer | null>(null)
  const [answered, setAnswered] = useState<ReportFilters | null>(null) // the filters the reports shown answer
  const [error, setError] = useState<Parameters<typeof errorText>[0] | null>(null)
  const [reload, setReload] = useState(0)
  const asked = useRef(0)
  // The PC's own time zone: the server starts each day at its midnight, as the history's dates do.
  const [zone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone)
  const filters = useMemo(() => filtersOf(chosen, zone), [chosen, zone])
  // H63: a threshold being changed, its preview, the toast of a change saved, and a refusal by the server.
  const [editing, setEditing] = useState<Editing | null>(null)
  const [preview, setPreview] = useState<ThresholdPreview | null>(null)
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null)
  const [refused, setRefused] = useState<Parameters<typeof errorText>[0] | null>(null) // another administrator was first
  const previewed = useRef(0)
  // H64: a new version of the combined test's policy being made, and its preview over the stored tests.
  const [policyEditing, setPolicyEditing] = useState<PolicyEditing | null>(null)
  const [policyPreview, setPolicyPreview] = useState<PolicyPreview | null>(null)
  const policyAsked = useRef(0)

  // Each change of the filters asks again; an older answer that arrives later is dropped. Asked for as the screen is
  // placed, not after its change of screen ends (frame/route.ts).
  useLayoutEffect(() => {
    const ask = ++asked.current
    void call<ReportsAnswer>('reports', filters).then((reply) => {
      if (ask !== asked.current) return
      setAnswered(filters)
      if (reply.ok) {
        setAnswer(reply.data)
        setError(null)
      } else setError(reply)
    })
  }, [call, filters, reload])

  // The preview follows the new value shortly after it stops moving; an older answer is dropped.
  const editingCode = editing?.code
  const editingValue = editing?.value
  useEffect(() => {
    if (editingCode === undefined || editingValue === undefined) return
    const ask = ++previewed.current
    const timer = setTimeout(() => {
      void call<ThresholdPreview>('thresholdPreview', { threshold: editingValue }, editingCode).then((reply) => {
        if (ask === previewed.current && reply.ok) setPreview(reply.data)
      })
    }, PREVIEW_MS)
    return () => clearTimeout(timer)
  }, [call, editingCode, editingValue])

  // A version's preview follows its shares and threshold in the same way; a version the finger's rule refuses has none.
  const policyWeights = policyEditing?.weights
  const policyThreshold = policyEditing?.threshold
  useEffect(() => {
    if (policyWeights === undefined || policyThreshold === undefined || !safe(policyWeights, policyThreshold)) return
    const ask = ++policyAsked.current
    const timer = setTimeout(() => {
      void call<PolicyPreview>('policyPreview', { weights: policyWeights, threshold: policyThreshold }).then((reply) => {
        if (ask === policyAsked.current && reply.ok) setPolicyPreview(reply.data)
      })
    }, PREVIEW_MS)
    return () => clearTimeout(timer)
  }, [call, policyWeights, policyThreshold])

  // A toast stays for a few seconds.
  useEffect(() => {
    if (toast === null) return
    const timer = window.setTimeout(() => setToast(null), ms(D.toastStay))
    return () => window.clearTimeout(timer)
  }, [toast])

  // The change starts with the report's filters cleared, so the rail and the preview count every attempt.
  function begin(shown: MethodReport, open: boolean, value = shown.threshold): Editing {
    setChosen(NONE)
    setRefused(null)
    setPreview(null)
    return { code: shown.code, from: shown.threshold, value, origin: '', choice: null, provisional: shown.provisional, step: 'edit', open }
  }
  function cancel() {
    setEditing(null)
    setPreview(null)
    setPolicyEditing(null)
    setPolicyPreview(null)
  }
  // H64: a new version starts from the current one, with the report's filters cleared as for a threshold.
  function beginPolicy(shown: CombinedReport, open: boolean, threshold = shown.policy.threshold): PolicyEditing {
    setChosen(NONE)
    setRefused(null)
    setPolicyPreview(null)
    const { id, weights, budget } = shown.policy
    return { from: id, fromWeights: weights, fromThreshold: shown.policy.threshold, budget, weights, threshold, origin: '', choice: null, step: 'edit', open }
  }

  async function savePolicy(password: string): Promise<string | null> {
    if (policyEditing === null) return null
    const reply = await call<{ policy: PolicyState }>('changePolicy', {
      password,
      expected: policyEditing.from,
      weights: policyEditing.weights,
      threshold: policyEditing.threshold,
      origin: policyEditing.origin.trim(),
    })
    if (reply.ok || reply.status === 409) {
      // Saved, or another administrator saved a version meanwhile: either way the report shows the version as it is now.
      if (reply.ok) setToast({ id: Date.now(), text: t.reports.policyEdit.saved(reply.data.policy.id, reply.data.policy.threshold.toLocaleString(t.dateLocale)) })
      else setRefused(reply)
      cancel()
      setReload((n) => n + 1)
      return null
    }
    return reply.error === 'nothing_changed' ? t.reports.policyEdit.same : errorText(reply, t)
  }

  async function saveThreshold(password: string): Promise<string | null> {
    if (editing === null) return null
    const reply = await call<{ method: ThresholdState }>('changeThreshold', {
      password, expected: editing.from, threshold: editing.value, origin: editing.origin.trim(), provisional: editing.provisional,
    }, editing.code)
    if (reply.ok || reply.status === 409) {
      // Saved, or another administrator changed it meanwhile: either way the report shows the threshold as it is now.
      const scale = answer?.reports.find((each) => each.code === editing.code)?.scale
      if (reply.ok) setToast({ id: Date.now(), text: e.saved[scale === 'similarity' ? 'similarity' : 'pairs'](handleText(editing.value, scale, t)) })
      else setRefused(reply)
      cancel()
      setReload((n) => n + 1)
      return null
    }
    return errorText(reply, t)
  }
  // Reports that answer other filters than the ones shown are marked busy until the new answer comes.
  const busy = answered !== filters

  const set = Object.values(chosen).filter((value) => value !== null).length
  const pick = <K extends keyof Chosen>(key: K) => (value: Chosen[K]) => setChosen((before) => ({ ...before, [key]: value }))
  const choices = <V extends string>(values: readonly V[], label: (value: V) => ReactNode): Array<Choice<V>> =>
    values.map((value) => ({ value, label: label(value) }))
  const report = answer?.reports.find((found) => found.code === code)
  const fingerprint = answer?.reports.find((found) => found.code === 'opencv-sift')
  const since = answer !== null && answer.reports.some((each) => each.n > 0) && chosen.dates === null
    ? r.placeholder.since(dayText(after(answer.range.from, 0), t, 'long'))
    : r.placeholder.dates

  // The history with the same filters lists exactly the attempts this report counts.
  function showInHistory(shown: Report) {
    const preset: HistoryPreset = {
      dates: chosen.dates,
      mode: chosen.mode,
      source: chosen.source,
      type: shown.code === 'combined' ? 'combined' : shown.modality,
      method: shown.code === 'combined' ? null : shown.code,
    }
    aimTabs('/admin/reports', '/admin/history')
    void navigate('/admin/history', { state: { preset } })
  }

  return (
    <section className="reports-page" aria-labelledby={report === undefined ? undefined : 'report-name'}>
      <div className="reports-top">
        <div className="filters" role="group" aria-label={h.filters} inert={editing !== null || policyEditing !== null}>
          <FilterPill name={r.filter.dates} placeholder={since} value={chosen.dates} shown={chosen.dates && r.dates[chosen.dates]} removeLabel={h.remove}
            choices={choices(['today', 'week', 'month'] as const, (value) => r.dates[value])} onChange={pick('dates')}
            carry={chosen.dates === null ? undefined : 'carry-dates'} />
          <FilterPill name={r.filter.mode} placeholder={withRatios(r.placeholder.mode)} value={chosen.mode} shown={chosen.mode && withRatios(r.modes[chosen.mode])}
            removeLabel={h.remove} choices={choices(['verify', 'identify'] as const, (value) => withRatios(r.modes[value]))} onChange={pick('mode')}
            carry={chosen.mode === null ? undefined : 'carry-mode'} />
          <FilterPill name={r.filter.source} placeholder={r.placeholder.source} value={chosen.source} shown={chosen.source && r.sources[chosen.source]}
            removeLabel={h.remove} choices={choices(['device', 'file'] as const, (value) => r.sources[value])} onChange={pick('source')}
            carry={chosen.source === null ? undefined : 'carry-source'} />
          <AnimatePresence initial={false}>
            {set > 1 && (
              <motion.button key="clear" type="button" className="quiet small filters__clear" onClick={() => setChosen(NONE)}
                initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1, transition: tween(D.enter) }} exit={{ opacity: 0, transition: tween(D.exit) }}>
                {h.clear}
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </div>
      <AnimatePresence initial={false}>
        {error !== null && (
          <Arriving key="error">
            <Notice tone="alert" role="alert" still actions={<button type="button" className="small" onClick={() => setReload((n) => n + 1)}>{r.again}</button>}>
              {errorText(error, t)}
            </Notice>
          </Arriving>
        )}
        {refused !== null && (
          <Arriving key="refused">
            <Notice tone="alert" role="alert" still className="notice--closable">
              <span>{errorText(refused, t)}</span>
              <IconButton icon="close" label={r.close} onClick={() => setRefused(null)} tip={false} />
            </Notice>
          </Arriving>
        )}
      </AnimatePresence>
      {answer === null ? (
        error === null && <p className="reports-loading" role="status">{t.loading}</p>
      ) : (
        <motion.div className="reports" aria-busy={busy} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0, transition: tween(D.enter) }}
          layout="position" transition={spring('layout')}>
          <ReportList answer={answer} code={code} inert={editing !== null || policyEditing !== null} onChoose={(next) => {
            setCode(next)
            cancel()
          }} />
          {report !== undefined && (
            <ReportView
              report={report}
              range={answer.range}
              mode={chosen.mode}
              filtered={set > 0}
              fingerprintThreshold={fingerprint?.threshold}
              onClear={() => setChosen(NONE)}
              onShow={showInHistory}
              change={{
                editing: editing !== null && editing.code === report.code ? editing : null,
                preview,
                onMove: (shown, value) => setEditing(editing === null ? begin(shown, false, value) : { ...editing, value }),
                onRelease: () => {
                  if (editing === null || editing.open) return
                  if (editing.value === editing.from) cancel()
                  else setEditing({ ...editing, open: true })
                },
                onOpen: (shown) => setEditing(editing === null ? begin(shown, true) : { ...editing, open: true }),
                onChange: (change) => setEditing((before) => (before === null ? null : { ...before, ...change })),
                onCancel: cancel,
                onSave: saveThreshold,
              }}
              policy={{
                editing: policyEditing,
                preview: policyPreview,
                onMove: (shown, threshold) => setPolicyEditing(policyEditing === null ? beginPolicy(shown, false, threshold) : { ...policyEditing, threshold }),
                onRelease: () => {
                  if (policyEditing === null || policyEditing.open) return
                  if (policyEditing.threshold === policyEditing.fromThreshold) cancel()
                  else setPolicyEditing({ ...policyEditing, open: true })
                },
                onOpen: (shown) => setPolicyEditing(policyEditing === null ? beginPolicy(shown, true) : { ...policyEditing, open: true }),
                onChange: (change) => setPolicyEditing((before) => (before === null ? null : { ...before, ...change })),
                onCancel: cancel,
                onSave: savePolicy,
              }}
            />
          )}
        </motion.div>
      )}
      <AnimatePresence>{toast !== null && <Toast key={toast.id} text={toast.text} />}</AnimatePresence>
    </section>
  )
}

// The six reports in their groups; the highlight slides to the chosen one. The arrow keys move along the list at once.
function ReportList({ answer, code, inert, onChoose }: { answer: ReportsAnswer; code: ReportCode; inert: boolean; onChoose(code: ReportCode): void }) {
  const { t } = useSession()
  const r = t.reports
  const [byKeys, setByKeys] = useState(false)
  const nav = useRef<HTMLElement>(null)
  const n = numbers(t)
  function keys(event: KeyboardEvent<HTMLElement>) {
    const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (by === 0) return
    event.preventDefault()
    setByKeys(true)
    // The keys move among the reports the server listed (H71 added a method an older answer may not have).
    const shown = ORDER.filter((listed) => answer.reports.some((found) => found.code === listed))
    const at = shown.indexOf(code)
    const next = shown[(at + by + shown.length) % shown.length]!
    onChoose(next)
    nav.current?.querySelector<HTMLElement>(`[data-code="${next}"]`)?.focus()
  }
  return (
    <nav ref={nav} className="report-list" aria-label={r.list} inert={inert} onKeyDown={keys}>
      {GROUPS.map(([group, codes]) => (
        <Fragment key={group}>
          <p className="report-list__group">{r.kinds[group]}</p>
          {codes.map((listed) => {
            const item = answer.reports.find((found) => found.code === listed)
            if (item === undefined) return null
            const combined = item.code === 'combined'
            const name = nameOf(item, t)
            const count = n.int(item.n)
            const current = listed === code
            return (
              <button key={listed} type="button" data-code={listed} className="report-list__item" aria-current={current ? 'true' : undefined}
                aria-label={r.listItem(name, item.n, count, combined)}
                onClick={() => {
                  setByKeys(false)
                  onChoose(listed)
                }}>
                {current && <motion.span className="report-list__mark" layoutId="report-list-mark" transition={byKeys ? instant : spring('slide')} />}
                <span className="report-list__name">{combined ? name : <span className="latin">{name}</span>}</span>
                <span className="report-list__count">{count}</span>
              </button>
            )
          })}
        </Fragment>
      ))}
    </nav>
  )
}

// The value on a threshold's handle: whole pairs, or a similarity in thousandths.
function handleText(value: number, scale: Report['scale'] | undefined, t: Texts): string {
  const n = numbers(t)
  return scale === 'similarity' ? n.third(value) : n.int(value)
}

// H63: what the report needs to change its method's threshold.
interface Change {
  editing: Editing | null // this report's threshold being changed
  preview: ThresholdPreview | null
  onMove(report: MethodReport, value: number): void
  onRelease(): void
  onOpen(report: MethodReport): void
  onChange(change: Partial<Editing>): void
  onCancel(): void
  onSave(password: string): Promise<string | null>
}

// H64: what the combined test's report needs to make a new version of its policy.
interface PolicyChange {
  editing: PolicyEditing | null
  preview: PolicyPreview | null
  onMove(report: CombinedReport, threshold: number): void
  onRelease(): void
  onOpen(report: CombinedReport): void
  onChange(change: Partial<PolicyEditing>): void
  onCancel(): void
  onSave(password: string): Promise<string | null>
}

function ReportView({ report, range, mode, filtered, fingerprintThreshold, onClear, onShow, change, policy }: {
  report: Report
  range: ReportRange
  mode: Mode | null
  filtered: boolean
  fingerprintThreshold: number | undefined
  onClear(): void
  onShow(report: Report): void
  change: Change
  policy: PolicyChange
}) {
  const { t, language } = useSession()
  const r = t.reports
  const e = r.edit
  const n = numbers(t)
  const combined = report.code === 'combined'
  const method = report.code === 'combined' ? null : report
  const editing = method === null ? null : change.editing
  const versioning = report.code === 'combined' ? policy.editing : null
  const changing = editing !== null || versioning !== null
  // While a new version is made, the bars stand where it would place the stored tests, once its preview has come.
  const previewed = versioning === null ? null : answering(policy.preview, versioning)
  const scale = report.scale
  const name = nameOf(report, t)
  const valueText = (value: number) => (scale === 'pairs' || scale === 'points' ? n.int(value) : n.plain(value))

  // A bar's range in words: pairs are whole numbers, so (28, 57] is "29 to 57"; the first bar holds all below it.
  const shownBars = previewed?.bars ?? report.bars
  const rangeOf = (bar: ReportBar) => {
    if (scale === 'pairs') return r.bar.pairs(n.int(Math.floor(bar.low) + 1), n.int(Math.floor(bar.high)))
    return bar.k === shownBars[0]?.k ? r.bar.upTo(n.plain(bar.high)) : r.bar.between(n.plain(bar.low), n.plain(bar.high))
  }
  const readout = (bar: ReportBar) => {
    const parts = [
      bar.accepted > 0 ? r.bar.above(n.int(bar.accepted), bar.other > 0 ? n.int(bar.other) : null) : '',
      bar.rejected > 0 ? r.bar.below(n.int(bar.rejected)) : '',
    ].filter(Boolean)
    return `${rangeOf(bar)}: ${parts.length > 0 ? parts.join(', ') : r.bar.empty}`
  }
  const legend: LegendItem[] = [
    { key: 'above', label: r.legend.above },
    { key: 'other', label: r.legend.other },
    { key: 'below', label: r.legend.below },
  ]

  // The strip of days, and its busiest slot in words for screen readers.
  const unit = range.unit
  const busiest = report.slots.reduce((best, slot, index) => (counted(slot) > counted(report.slots[best]!) ? index : best), 0)
  const most = report.slots[busiest] === undefined ? 0 : counted(report.slots[busiest])
  const slotDay = (index: number) => unit === 'hour'
    ? `${String(index).padStart(2, '0')}:00`
    : unit === 'day'
      ? dayText(after(range.from, index), t, 'long')
      : r.inWeek(dayText(after(range.from, index * 7), t, 'long'))
  const when = unit === 'hour' ? r.atHour(slotDay(busiest)) : unit === 'day' ? r.onDay(slotDay(busiest)) : slotDay(busiest)

  // Attempts decided by an earlier threshold or policy keep their own decision.
  const before = report.earlier.reduce((sum, entry) => sum + entry.n, 0)
  const earlier = before === 0 ? null : report.code === 'combined'
    ? r.earlierPolicy(before, n.int(before), report.earlier.map((entry) => r.policyName(entry.policy, n.plain(entry.threshold))).join('; '))
    : r.earlier(before, n.int(before), report.earlier.map((entry) => n.plain(entry.threshold)).join(', '))

  // What the threshold is and where it comes from, behind the head's info control.
  const about: Array<[ReactNode, ReactNode]> = []
  if (report.code === 'combined') {
    const policy = report.policy
    const weights = MODALITIES.map((modality) => String(policy.weights[modality]))
    const ratio = 10 ** (((policy.threshold - 50) * policy.budget) / 50)
    about.push([r.at.points(valueText(policy.threshold)), r.policy(policy.id, `${weights.slice(0, -1).join(', ')}${t.history.parts.and}${weights.at(-1)}`, n.factor(ratio))])
    if (policy.id > 1 && policy.created_at !== undefined) about.push([r.setOn(setOn(policy.created_at, t)), <bdi key="origin">{policy.origin ?? ''}</bdi>])
    if (policy.provisional.length > 0) about.push([r.provisional, r.scalesProvisional(policy.provisional)])
  } else {
    about.push([r.at[report.scale](valueText(report.threshold)),
      report.changed_at ? <><span>{r.setOn(setOn(report.changed_at, t))}: </span><bdi>{report.origin ?? ''}</bdi></> : r.origin[report.code]])
    if (report.provisional) about.push([r.provisional, r.provisionalText])
  }
  if (earlier !== null) about.push([r.earlierName, earlier])
  about.push([r.counted, combined ? r.combinedNote : r.note])

  const bounds = scale === 'points' ? null : BOUNDS[scale]
  const pe = r.policyEdit
  const combinedReport = report.code === 'combined' ? report : null
  const versionEdit: ChartEdit | null = combinedReport === null ? null : {
    value: versioning?.threshold ?? combinedReport.threshold,
    editing: versioning !== null,
    open: versioning?.open ?? false,
    frozen: versioning?.step === 'confirm',
    ...POLICY_BOUNDS,
    name: pe.handle,
    knob: e.knob,
    edit: pe.actionLabel,
    unit: pe.unit,
    valueText: (value) => r.at.points(n.int(value)),
    format: (value) => n.int(value),
    onMove: (value) => policy.onMove(combinedReport, value),
    onRelease: policy.onRelease,
    onOpen: () => policy.onOpen(combinedReport),
    onCancel: policy.onCancel,
    dir: language === 'he' ? 'rtl' : 'ltr',
    width: 440,
    editor: versioning?.open ? (
      <PolicyEditor
        editing={versioning}
        preview={policy.preview}
        onChange={policy.onChange}
        onNext={() => policy.onChange({ step: 'confirm' })}
        onBack={() => policy.onChange({ step: 'edit' })}
        onCancel={policy.onCancel}
        onSave={policy.onSave}
      />
    ) : null,
  }
  const edit: ChartEdit | null = method === null || bounds === null ? versionEdit : {
    value: editing?.value ?? method.threshold,
    editing: editing !== null,
    open: editing?.open ?? false,
    frozen: editing?.step === 'confirm',
    ...bounds,
    name: e.handle(name),
    knob: e.knob,
    edit: e.actionLabel(name),
    unit: e.unit[method.scale],
    valueText: (value) => r.at[method.scale](handleText(value, method.scale, t)),
    format: (value) => handleText(value, method.scale, t),
    onMove: (value) => change.onMove(method, value),
    onRelease: change.onRelease,
    onOpen: () => change.onOpen(method),
    onCancel: change.onCancel,
    dir: language === 'he' ? 'rtl' : 'ltr',
    editor: editing?.open ? (
      <ThresholdEditor
        report={method}
        editing={editing}
        preview={change.preview}
        name={name}
        shown={(value) => handleText(value, method.scale, t)}
        onChange={change.onChange}
        onNext={() => change.onChange({ step: 'confirm' })}
        onBack={() => change.onChange({ step: 'edit' })}
        onCancel={change.onCancel}
        onSave={change.onSave}
      />
    ) : null,
  }

  const empty = report.n === 0 ? (
    <>
      <h2 className="chart__empty-title">{filtered ? r.empty.title : r.none.title}</h2>
      {filtered && <button type="button" className="small" onClick={onClear}>{t.history.clear}</button>}
    </>
  ) : null

  return (
    <article className={changing ? 'report report--editing' : 'report'} aria-labelledby="report-name">
      <div className="report-head">
        {/* What "Show in the history" hands over: the modality and the method fly to the history's pills (Carry). */}
        <p className="eyebrow"><Carry name={combined ? undefined : 'carry-type'}><TextSwap text={r.kinds[report.modality]} /></Carry></p>
        <div className="report-head__title">
          <h1 id="report-name">
            <Carry name={combined ? 'carry-type' : 'carry-method'}>
              <TextSwap text={name}>{combined ? name : <span className="latin">{name}</span>}</TextSwap>
            </Carry>
          </h1>
          <InfoTip label={r.about.report}>
            <InfoRows rows={about} />
            <ul className="legend">
              {legend.map((item) => (
                <li key={item.key}><i className={`swatch swatch--${item.key}`} aria-hidden="true" />{item.label}</li>
              ))}
            </ul>
            <p className="popover__text">{r.hint}</p>
          </InfoTip>
        </div>
      </div>
      <div className="report-kpi">
        <AnimatePresence initial={false} mode="popLayout">
          {report.n > 0 && (
            <motion.div key="figure" className="report-kpi__inner" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween(D.enter) }}
              exit={{ opacity: 0, transition: tween(D.exit) }}>
              <p className="figure">
                <span className="figure__value"><NumberRoll value={aboveOf(report)} format={n.int} /></span>
                <span className="figure__rest">
                  <span>{r.fig.of}</span> <NumberRoll value={report.n} format={n.int} /> <span>{r.fig.above}</span>
                </span>
              </p>
              <DaysStrip slots={report.slots} title={r.per[unit]} describe={most > 0 ? r.busiest(n.int(most), when) : null}
                slotName={(index, count) => r.slot(slotDay(index), n.int(count))} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <ScoresChart
        code={report.code}
        bars={shownBars}
        scale={scale}
        threshold={report.threshold}
        wide={combined}
        label={r.labelPoints(valueText(report.threshold))}
        caption={`${r.scores}, ${r.unit[scale]}`}
        locale={t.dateLocale}
        readout={readout}
        empty={empty}
        edit={edit}
      />
      <AnimatePresence initial={false}>
        {report.n > 0 && (
          // While the threshold changes, the figures step back (their place kept, so the chart keeps its size).
          <motion.div key="figures" className="report-figures" inert={changing} aria-hidden={changing || undefined}
            initial={{ opacity: 0 }} animate={{ opacity: changing ? 0 : 1, transition: tween(changing ? D.exit : D.enter) }}
            exit={{ opacity: 0, transition: tween(D.exit) }}>
            <Figures report={report} mode={mode} fingerprintThreshold={fingerprintThreshold} />
            <div className="report-foot">
              <button type="button" className="small" onClick={() => onShow(report)}>{r.show(n.int(report.n))}</button>
              {before > 0 && <p className="report-foot__earlier">{r.earlierShort(before, n.int(before), combined)}</p>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  )
}

// Under the rail, as the result's modalities are: each mode's decisions as a light figure, then for the combined test
// where it overruled the fingerprint alone. Times and the rest are behind each figure's info control.
function Figures({ report, mode, fingerprintThreshold }: { report: Report; mode: Mode | null; fingerprintThreshold: number | undefined }) {
  const { t } = useSession()
  const f = t.reports.fig
  const r = t.reports
  const n = numbers(t)
  const combined = report.code === 'combined'
  const modes = (['verify', 'identify'] as const).filter((each) => mode === null || mode === each)
  return (
    <div className="report__figures">
      {modes.map((each) => {
        const x = report[each]
        if (x.n === 0) {
          return (
            <div key={each} className="rfig rfig--none">
              <p className="rfig__label">{withRatios(f.none[each])}</p>
            </div>
          )
        }
        const label = each === 'verify' ? f.accepted : f.found
        const rows: Array<[ReactNode, ReactNode]> = [[each === 'verify' ? f.rejectedName : f.notFoundName, n.int(x.rejected)]]
        if (x.median_ms !== null) rows.push([f.median, f.seconds(n.seconds(x.median_ms))])
        if (x.p90_ms !== null) rows.push([f.p90, f.seconds(n.seconds(x.p90_ms))])
        if (each === 'identify') {
          if (x.own > 0) rows.push([f.ownName, n.int(x.own)])
          if (x.gone > 0) rows.push([f.goneName, n.int(x.gone)])
        }
        return (
          <div key={each} className="rfig">
            <p className="rfig__value">
              <span className="figure-value"><NumberRoll value={x.accepted} format={n.int} /></span>{' '}
              <span className="figure-unit"><span>{f.of}</span> <NumberRoll value={x.n} format={n.int} /></span>
            </p>
            <div className="rfig__label">
              <span>{withRatios(label)}</span>
              <InfoTip label={r.about.figures}>
                <InfoRows rows={rows} />
              </InfoTip>
            </div>
            {each === 'identify' && x.other > 0 && (
              <p className="rfig__sub">
                <span className="nowrap leader--alert"><Icon name="alert" />{f.other(n.int(x.other))}</span>
              </p>
            )}
          </div>
        )
      })}
      {combined && fingerprintThreshold !== undefined && (['rescued', 'stopped'] as const).map((key) => (
        <div key={key} className="rfig">
          <p className="rfig__value">
            <span className="figure-value"><NumberRoll value={(report.verify[key] ?? 0) + (report.identify[key] ?? 0)} format={n.int} /></span>
          </p>
          <div className="rfig__label">
            <span>{f[key]}</span>
            <InfoTip label={r.about.figures}>
              <p className="popover__text">{(key === 'rescued' ? f.rescuedText : f.stoppedText)(n.int(fingerprintThreshold))}</p>
            </InfoTip>
          </div>
        </div>
      ))}
    </div>
  )
}

