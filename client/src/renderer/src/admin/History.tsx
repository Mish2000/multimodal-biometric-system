// H61: the administration area's attempt history. Every comparison by every user, newest first, 50 at a time, under
// filter pills; a combined test (H60) is one row that opens to its comparisons. Outcomes only: no image, recording,
// template or ID number, and the leader of a 1:N search is never named. The page stays still: the list scrolls in
// its panel under a header that stays. In Light Table 3 (H22, 2026-11-29) each attempt is one line, its details behind
// its info control; only another registered user found in a search stays in words on the line. An opened combined
// test reads as the test's own result: its points on the rail of 100, and each modality's part. Rows that arrive fade
// in, the foot's numbers roll, and a history opened from a report receives the report's method and filters (Carry).
// H65: an administrator deletes one row (its own control at the row's end) or every row the filters match (from the
// foot), each after the password again; a deleted row fades out and the rows under it close the gap.
import { AnimatePresence, motion } from 'motion/react'
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import type { HistoryCombined, HistoryFilters, HistoryPage, HistoryRow } from '../../../shared/bridge'
import { Arriving, IconButton, InfoRows, InfoTip, NumberRoll, TextSwap, Toast, useDismiss, Waiting } from '../motion/parts'
import { D, EASE, ms, spring, tween, useReduced } from '../motion/time'
import { useSession } from '../session'
import { errorText, type Texts } from '../texts'
import { Icon } from '../ui/Icon'
import { Notice } from '../ui/Notice'
import { withRatios } from '../ui/ratios'
import { Tag } from '../ui/Tag'
import { AdminHead } from './AdminHead'
import { FilterPill, type Choice } from './FilterPill'
import { PasswordPop } from './PasswordPop'

export const METHODS = {
  'opencv-sift': 'OpenCV SIFT',
  'sift-geometry': 'SIFT + geometry',
  'dense-cnn': 'Dense CNN',
  'pore-sift': 'Pore SIFT',
  'learned-pore': 'Pore CNN',
  sface: 'SFace',
  'ecapa-voxceleb': 'ECAPA-TDNN',
} as const
type Method = keyof typeof METHODS
const MODALITIES = ['fingerprint', 'face', 'voice'] as const
const TYPES = [...MODALITIES, 'combined'] as const
type Dates = 'today' | 'week' | 'month'
const DAYS_BACK: Record<Dates, number> = { today: 0, week: 6, month: 29 }

interface Chosen {
  dates: Dates | null
  type: (typeof TYPES)[number] | null
  mode: 'verify' | 'identify' | null
  method: Method | null
  result: 'accepted' | 'rejected' | null
  source: 'device' | 'file' | null
}
const NONE: Chosen = { dates: null, type: null, mode: null, method: null, result: null, source: null }

// H62: a report opens the history with its own filters, so the history lists the very attempts it counted.
export type HistoryPreset = Partial<Chosen>
const ALLOWED: { [K in keyof Chosen]: readonly string[] } = {
  dates: Object.keys(DAYS_BACK),
  type: TYPES,
  mode: ['verify', 'identify'],
  method: Object.keys(METHODS),
  result: ['accepted', 'rejected'],
  source: ['device', 'file'],
}
function presetOf(state: unknown): Chosen {
  const preset = (state as { preset?: Record<string, unknown> } | null)?.preset
  const chosen: Record<string, unknown> = { ...NONE }
  if (preset !== undefined && preset !== null && typeof preset === 'object') {
    for (const key of Object.keys(NONE) as Array<keyof Chosen>) {
      const value = preset[key]
      if (typeof value === 'string' && ALLOWED[key].includes(value)) chosen[key] = value
    }
  }
  return chosen as unknown as Chosen
}

function filtersOf(chosen: Chosen, user: string): HistoryFilters {
  const filters: HistoryFilters = {}
  if (chosen.dates !== null) {
    const day = new Date()
    day.setHours(0, 0, 0, 0)
    day.setDate(day.getDate() - DAYS_BACK[chosen.dates])
    filters.since = day.toISOString()
  }
  if (user) filters.user = user
  if (chosen.type !== null) filters.type = chosen.type
  if (chosen.mode !== null) filters.mode = chosen.mode
  if (chosen.method !== null) filters.method = chosen.method
  if (chosen.result !== null) filters.result = chosen.result
  if (chosen.source !== null) filters.source = chosen.source
  return filters
}

const fixed = (value: number, digits: number, t: Texts) =>
  value.toLocaleString(t.dateLocale, { minimumFractionDigits: digits, maximumFractionDigits: digits })
const plain = (value: number, t: Texts) => value.toLocaleString(t.dateLocale, { maximumFractionDigits: 3 })
const time = (iso: string, t: Texts) => new Date(iso).toLocaleTimeString(t.dateLocale, { hour: '2-digit', minute: '2-digit' })
const methodName = (code: string) => METHODS[code as Method] ?? code

// A likelihood ratio as people read it: two figures from a thousand, whole from ten, one decimal below.
function factor(x: number, t: Texts): string {
  const shown = x >= 1000 ? Number(x.toPrecision(2)) : x >= 10 ? Math.round(x) : x >= 1 ? Math.round(x * 10) / 10 : Number(x.toPrecision(2))
  return shown.toLocaleString(t.dateLocale)
}

function scoreOf(row: HistoryRow, t: Texts): string {
  if (row.kind === 'combined') return fixed(row.score, 1, t)
  return row.modality === 'fingerprint' ? fixed(row.score, 0, t) : fixed(row.score, 3, t)
}

function originOf(row: HistoryRow, t: Texts): string {
  const names = t.history.origin
  if (row.kind === 'combined') return names.devices
  if (row.source === 'file') return row.modality === 'face' ? names.image : names.recording
  return row.modality === 'fingerprint' ? names.scanner : row.modality === 'face' ? names.camera : names.microphone
}

export function dayOf(iso: string, t: Texts): { key: string; label: string } {
  const day = new Date(iso)
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  const date = day.toLocaleDateString(t.dateLocale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const label =
    day.toDateString() === today.toDateString()
      ? `${t.history.today}, ${date}`
      : day.toDateString() === yesterday.toDateString()
        ? `${t.history.yesterday}, ${date}`
        : date
  return { key: day.toDateString(), label }
}

export function AttemptHistory() {
  const { call, t } = useSession()
  const h = t.history
  const location = useLocation()
  const [chosen, setChosen] = useState<Chosen>(() => presetOf(location.state))
  const [user, setUser] = useState('')
  const [userQuery, setUserQuery] = useState('')
  const [page, setPage] = useState<HistoryPage | null>(null)
  const [answered, setAnswered] = useState<HistoryFilters | null>(null) // the filters the rows shown answer
  const [more, setMore] = useState(false)
  const [error, setError] = useState<Parameters<typeof errorText>[0] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [version, setVersion] = useState(0) // read again after a deletion (H65)
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null)
  const asked = useRef(0)
  const filters = useMemo(() => filtersOf(chosen, userQuery), [chosen, userQuery])
  // Opened from a report, the pills share their names with the report's own for as long as the change of section takes,
  // so what the report handed over flies to its pill; afterwards they hold no name.
  const [carry, setCarry] = useState(() => Object.values(presetOf(location.state)).some((value) => value !== null))
  useEffect(() => {
    if (!carry) return
    const timer = window.setTimeout(() => setCarry(false), ms(1200))
    return () => window.clearTimeout(timer)
  }, [carry])
  const carried = (key: keyof Chosen) => (carry && chosen[key] !== null ? `carry-${key}` : undefined)

  // The user's name is searched once typing pauses.
  useEffect(() => {
    const timer = window.setTimeout(() => setUserQuery(user.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [user])

  // Each change of the filters reads the first page again; an older answer that arrives later is dropped. Asked for as
  // the screen is placed, not after its change of screen ends (frame/route.ts).
  useLayoutEffect(() => {
    const ask = ++asked.current
    void call<HistoryPage>('attempts', filters).then((answer) => {
      if (ask !== asked.current) return
      setMore(false)
      setAnswered(filters)
      if (answer.ok) {
        setPage(answer.data)
        setError(null)
        setOpen(null)
      } else setError(answer)
    })
  }, [call, filters, version])
  // Rows that answer other filters than the ones shown are marked busy until the new answer comes.
  const busy = answered !== filters

  // A toast stays for a few seconds.
  useEffect(() => {
    if (toast === null) return
    const timer = window.setTimeout(() => setToast(null), ms(D.toastStay))
    return () => window.clearTimeout(timer)
  }, [toast])

  // After a deletion the list is read again under the same filters, and a toast says what went.
  function deleted(count: number, note?: string) {
    setVersion((n) => n + 1)
    setToast({ id: Date.now(), text: note ?? h.deletion.done(count.toLocaleString(t.dateLocale), count) })
  }

  function showMore() {
    if (page?.next == null) return
    const ask = asked.current
    setMore(true)
    void call<HistoryPage>('attempts', { ...filters, after: page.next }).then((answer) => {
      if (ask !== asked.current) return
      setMore(false)
      if (answer.ok)
        setPage((before) => before && { rows: [...before.rows, ...answer.data.rows], total: answer.data.total, next: answer.data.next })
      else setError(answer)
    })
  }

  const any = Object.values(chosen).some((value) => value !== null) || user !== ''
  function clear() {
    setChosen(NONE)
    setUser('')
    setUserQuery('')
  }
  const pick = <K extends keyof Chosen>(key: K) => (value: Chosen[K]) => setChosen((before) => ({ ...before, [key]: value }))
  const choices = <V extends string>(values: readonly V[], label: (value: V) => ReactNode): Array<Choice<V>> =>
    values.map((value) => ({ value, label: label(value) }))

  const groups: Array<{ key: string; label: string; rows: HistoryRow[] }> = []
  for (const row of page?.rows ?? []) {
    const day = dayOf(row.at, t)
    if (groups.at(-1)?.key !== day.key) groups.push({ ...day, rows: [] })
    groups.at(-1)?.rows.push(row)
  }

  return (
    <div className="history">
      <AdminHead title={h.title} line={h.line} about={{ label: t.aboutSection, text: h.lead }} />
      <div className="filters" role="group" aria-label={h.filters}>
        <div className={`filter-search${user ? ' filter-search--set' : ''}`}>
          <Icon name="search" />
          <input value={user} onChange={(event) => setUser(event.target.value)} placeholder={h.user} aria-label={h.user} dir="auto" maxLength={32} />
          {user && (
            <button type="button" className="filter__remove" aria-label={h.clearUser} onClick={() => setUser('')}>
              <Icon name="close" />
            </button>
          )}
        </div>
        <FilterPill name={h.filter.dates} value={chosen.dates} shown={chosen.dates && h.dates[chosen.dates]} removeLabel={h.remove}
          choices={choices(['today', 'week', 'month'] as const, (value) => h.dates[value])} onChange={pick('dates')} carry={carried('dates')} />
        <FilterPill name={h.filter.type} value={chosen.type} shown={chosen.type && h.set(h.filter.type, h.types[chosen.type])} removeLabel={h.remove}
          choices={choices(TYPES, (value) => h.types[value])} onChange={pick('type')} carry={carried('type')} />
        <FilterPill name={h.filter.mode} value={chosen.mode} shown={chosen.mode && withRatios(h.modes[chosen.mode])} removeLabel={h.remove}
          choices={choices(['verify', 'identify'] as const, (value) => withRatios(h.modes[value]))} onChange={pick('mode')} carry={carried('mode')} />
        <FilterPill name={h.filter.method} value={chosen.method} shown={chosen.method && h.set(h.filter.method, METHODS[chosen.method])} removeLabel={h.remove}
          choices={choices(Object.keys(METHODS) as Method[], (value) => <span className="latin">{METHODS[value]}</span>)} onChange={pick('method')}
          carry={carried('method')} />
        <FilterPill name={h.filter.result} value={chosen.result} shown={chosen.result && h.set(h.filter.result, h.resultsShort[chosen.result])} removeLabel={h.remove}
          choices={choices(['accepted', 'rejected'] as const, (value) => h.results[value])} onChange={pick('result')} />
        <FilterPill name={h.filter.source} value={chosen.source} shown={chosen.source && h.set(h.filter.source, h.sources[chosen.source])} removeLabel={h.remove}
          choices={choices(['device', 'file'] as const, (value) => h.sources[value])} onChange={pick('source')} carry={carried('source')} />
        <AnimatePresence initial={false}>
          {any && (
            <motion.button key="clear" type="button" className="quiet small filters__clear" onClick={clear}
              initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1, transition: tween(D.enter) }} exit={{ opacity: 0, transition: tween(D.exit) }}>
              {h.clear}
            </motion.button>
          )}
        </AnimatePresence>
      </div>
      <AnimatePresence initial={false}>
        {error !== null && (
          <Arriving key="error">
            <Notice tone="alert" role="alert" still>
              {errorText(error, t)}
            </Notice>
          </Arriving>
        )}
      </AnimatePresence>
      {page === null ? (
        <div className="admin-list history__list history__list--empty" aria-busy="true">
          <Waiting text={t.loading} />
        </div>
      ) : page.rows.length === 0 ? (
        <div className="admin-list history__list history__list--empty" aria-busy={busy}>
          <motion.div key={any ? 'filtered' : 'none'} className="history__empty" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween(D.enter) }}>
            <h2 className="history__empty-title">{any ? h.empty.title : h.none.title}</h2>
            {any && (
              <button type="button" className="small" onClick={clear}>
                {h.clear}
              </button>
            )}
          </motion.div>
        </div>
      ) : (
        <div className="admin-list history__list" aria-busy={busy}>
          <table className="admin-table history__table">
            <colgroup>
              {['when', 'user', 'test', 'method', 'score', 'threshold', 'result', 'source', 'time', 'open'].map((name) => (
                <col key={name} className={`col-${name}`} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th scope="col">{h.headers.when}</th>
                <th scope="col">{h.headers.user}</th>
                <th scope="col">{h.headers.test}</th>
                <th scope="col">{h.headers.method}</th>
                <th scope="col" className="number">{h.headers.score}</th>
                <th scope="col" className="number">{h.headers.threshold}</th>
                <th scope="col">{h.headers.result}</th>
                <th scope="col">{h.headers.source}</th>
                <th scope="col" className="number">{h.headers.time}</th>
                <th scope="col"><span className="visually-hidden">{h.headers.parts}</span></th>
              </tr>
            </thead>
            {groups.map((group) => (
              <tbody key={group.key}>
                <tr className="day">
                  <th colSpan={10} scope="rowgroup">{group.label}</th>
                </tr>
                <AnimatePresence initial={false}>
                  {group.rows.map((row) => (
                    <Row key={row.id} row={row} opened={open === row.id} onToggle={() => setOpen(open === row.id ? null : row.id)} deleted={deleted} />
                  ))}
                </AnimatePresence>
              </tbody>
            ))}
          </table>
        </div>
      )}
      {page !== null && page.rows.length > 0 && (
        <div className="history__foot" data-total={page.total} data-shown={page.rows.length}>
          <Count shown={page.rows.length} total={page.total} />
          <AnimatePresence initial={false}>
            {page.next !== null && (
              <motion.button key="more" type="button" className="small" onClick={showMore} disabled={more}
                initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween(D.enter) }} exit={{ opacity: 0, transition: tween(D.exit) }}>
                {h.more}
              </motion.button>
            )}
          </AnimatePresence>
          <DeleteMatching filters={answered ?? filters} total={page.total} ready={!busy && !more} deleted={deleted}
            reload={() => setVersion((n) => n + 1)} />
        </div>
      )}
      <AnimatePresence>{toast !== null && <Toast key={toast.id} text={toast.text} />}</AnimatePresence>
    </div>
  )
}

// H65: every row the filters match, from the list's foot. The number is the one the list shows; the server deletes
// only while the same filters still match it, and otherwise the list is read again and the popover says so.
function DeleteMatching({ filters, total, ready, deleted, reload }: {
  filters: HistoryFilters
  total: number
  ready: boolean
  deleted(count: number): void
  reload(): void
}) {
  const { call, t } = useSession()
  const d = t.history.deletion
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  const n = total.toLocaleString(t.dateLocale)
  const filtered = Object.keys(filters).length > 0
  useDismiss(open, () => close(false), box)

  function close(focus = true) {
    setOpen(false)
    if (focus) button.current?.focus()
  }

  async function confirm(password: string): Promise<string | null> {
    const result = await call<{ deleted: number }>('deleteAttempts', { ...filters, password, expected: total })
    if (result.ok) {
      setOpen(false)
      deleted(result.data.deleted)
      return null
    }
    if (result.error === 'attempts_changed') reload()
    return errorText(result, t)
  }

  return (
    <span className="foot-delete" ref={box}>
      <button ref={button} type="button" className="quiet small foot-delete__button" disabled={!ready && !open} aria-haspopup="dialog"
        aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => (open ? close() : setOpen(true))}>
        <Icon name="trash" />
        <span>{filtered ? d.these(n, total) : d.all(n, total)}</span>
      </button>
      <AnimatePresence>
        {open && (
          <PasswordPop key="pop" id={id} anchor={button} side="end" label={d.manyTitle(n, total)} title={d.manyTitle(n, total)}
            text={d.manyText} confirm={d.confirm} busyText={d.busy} closeLabel={d.close} onConfirm={confirm} onClose={() => close()} />
        )}
      </AnimatePresence>
    </span>
  )
}

// H65: a row's own delete control, at the row's end after its details: shown while the pointer is over the row or the
// focus is in it. Its popover names what goes with the row, the scan, the image or the recording it holds.
function RowDelete({ row, deleted }: { row: HistoryRow; deleted(count: number, note?: string): void }) {
  const { call, t } = useSession()
  const d = t.history.deletion
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const anchor = useRef<HTMLSpanElement>(null)
  const id = useId()
  const combined = row.kind === 'combined'
  const title = combined ? d.oneCombinedTitle : d.oneTitle
  useDismiss(open, () => close(false), box)

  function close(focus = true) {
    setOpen(false)
    if (focus) anchor.current?.querySelector('button')?.focus()
  }

  async function confirm(password: string): Promise<string | null> {
    const result = await call<{ deleted: number }>('deleteAttempt', { password, kind: row.kind, id: row.id })
    if (result.ok || result.error === 'no_such_attempt') {
      setOpen(false)
      if (result.ok) deleted(result.data.deleted)
      else deleted(0, errorText(result, t))
      return null
    }
    return errorText(result, t)
  }

  return (
    <span className="row-delete" ref={box}>
      <span ref={anchor} className="row-delete__anchor">
        <IconButton icon="trash" label={combined ? d.oneCombined : d.one} active={open} aria-haspopup="dialog" aria-expanded={open}
          aria-controls={open ? id : undefined} onClick={() => (open ? close() : setOpen(true))} />
      </span>
      <AnimatePresence>
        {open && (
          <PasswordPop key="pop" id={id} anchor={anchor} side="end" label={title} title={title}
            text={combined ? d.combinedText(row.parts.map((part) => d.sampleOf[part.modality])) : d.oneText(d.sampleOf[row.modality])}
            confirm={d.confirm} busyText={d.busy} closeLabel={d.close} onConfirm={confirm} onClose={() => close()} />
        )}
      </AnimatePresence>
    </span>
  )
}

// The foot's count: its numbers roll as the filters change or more rows arrive.
function Count({ shown, total }: { shown: number; total: number }) {
  const { t } = useSession()
  const h = t.history
  const int = (n: number) => n.toLocaleString(t.dateLocale)
  return total > shown ? (
    <span className="history__count">
      {h.showing.before}<NumberRoll value={shown} format={int} />{h.showing.middle}<NumberRoll value={total} format={int} />{h.showing.after}
    </span>
  ) : (
    <span className="history__count">
      <NumberRoll value={total} format={int} /> <TextSwap text={h.resultWord(total)} />
    </span>
  )
}

function Row({ row, opened, onToggle, deleted }: { row: HistoryRow; opened: boolean; onToggle(): void; deleted(count: number, note?: string): void }) {
  const { t } = useSession()
  const h = t.history
  const reduced = useReduced()
  const combined = row.kind === 'combined'
  // A search that found another registered user above the threshold is the one an administrator must notice.
  const alert = row.mode === 'identify' && row.accepted && row.leader === 'other'
  // An attempt's details, on demand: how large the gallery was and whose enrolment led, or the capture compared again.
  const details: Array<[ReactNode, ReactNode]> = []
  if (!combined) {
    if (row.mode === 'identify' && row.gallery_size !== null) details.push([h.detail.searched, h.templatesN(row.gallery_size)])
    if (row.mode === 'identify' && row.leader !== null) details.push([h.detail.led, h.leader[row.leader]])
    if (row.capture_of !== null) details.push([h.detail.capture, h.reusedFrom(time(row.capture_of, t))])
    if (row.provisional) details.push([h.headers.threshold, h.provisionalOf(plain(row.threshold, t))])
  }
  return (
    <Fragment>
      {/* A row that arrives with an answer fades in; a deleted one fades out, and the rows under it close the gap. */}
      <motion.tr className={`attempt${combined ? ' attempt--combined' : ''}${opened ? ' attempt--open' : ''}`}
        layout={reduced ? false : 'position'} transition={spring('layout')}
        initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween(reduced ? 160 : 200, EASE.colour) }}
        exit={{ opacity: 0, transition: tween(reduced ? 120 : D.exit, EASE.colour) }}>
        <td className="history__when">{time(row.at, t)}</td>
        <td className="history__user">
          {row.user === null ? (
            <span className="admin-table__quiet">{h.unknownUser}</span>
          ) : (
            <>
              <bdi>{row.user.username}</bdi>
              {row.user.disabled && <> <Tag>{h.disabled}</Tag></>}
            </>
          )}
        </td>
        <td>
          {h.types[combined ? 'combined' : row.modality]} <bdi className="mode">{row.mode === 'verify' ? '1:1' : '1:N'}</bdi>
        </td>
        <td>{combined ? h.modalities(row.parts.length) : <span className="latin">{methodName(row.algorithm)}</span>}</td>
        <td className="number history__score">
          <b>{scoreOf(row, t)}</b>
        </td>
        <td className="number">{plain(row.threshold, t)}</td>
        <td>
          <Tag tone={row.accepted ? (alert ? 'alert' : 'mark') : 'ink'}>{h.decision[row.mode][row.accepted ? 1 : 0]}</Tag>
          {alert && (
            <span className="leader leader--alert">
              <Icon name="alert" />
              {h.leader.other}
            </span>
          )}
        </td>
        <td>{originOf(row, t)}</td>
        <td className="number">{fixed(row.duration_ms / 1000, 2, t)}</td>
        <td className="history__open">
          <span className="history__actions">
            {combined ? (
              <button type="button" className="disclose" aria-expanded={opened} aria-controls={opened ? `parts-${row.id}` : undefined}
                aria-label={opened ? h.close : h.open} onClick={onToggle}>
                <Icon name="chevron" />
              </button>
            ) : details.length > 0 ? (
              <InfoTip label={h.about} align="end" floating>
                <InfoRows rows={details} />
              </InfoTip>
            ) : null}
            <RowDelete row={row} deleted={deleted} />
          </span>
        </td>
      </motion.tr>
      {combined && (
        <AnimatePresence initial={false}>
          {opened && <Parts key="parts" test={row} />}
        </AnimatePresence>
      )}
    </Fragment>
  )
}

// A combined test opened as its own result reads (H60): the points first, the parts stacked on the rail of 100 with
// the threshold's tick, then each modality's part with its own score against its method's threshold, its evidence and
// its points. The policy that decided, and why a test failed without the fingerprint's support, are behind the info
// control. The row opens by growing, the parts fill the rail in turn, and the row comes into view once it is open.
function Parts({ test }: { test: HistoryCombined }) {
  const { t } = useSession()
  const h = t.history
  const p = h.parts
  const reduced = useReduced()
  const ratio = 10 ** (((test.threshold - 50) * test.budget) / 50)
  const together = factor(10 ** test.evidence, t)
  const score = fixed(test.score, 1, t)
  const finger = test.parts.find((part) => part.modality === 'fingerprint')
  const others = test.parts.filter((part) => part.modality !== 'fingerprint')
  const carried = !test.accepted && finger !== undefined && !finger.accepted && others.length > 0 && others.every((part) => part.accepted)
  const weights = MODALITIES.map((modality) => String(test.weights[modality]))
  const pieces = test.parts.map((part, index) => ({
    part,
    from: test.parts.slice(0, index).reduce((sum, before) => sum + before.points, 0),
  }))
  const about: Array<[ReactNode, ReactNode]> = []
  if (test.mode === 'identify' && test.gallery_size !== null) about.push([h.detail.searched, h.peopleN(test.gallery_size)])
  if (test.mode === 'identify' && test.leader !== null) about.push([h.detail.led, h.leader[test.leader]])
  about.push([p.accept(plain(test.threshold, t)),
    p.policy(test.policy, `${weights.slice(0, -1).join(', ')}${p.and}${weights.at(-1)}`, plain(test.threshold, t), factor(ratio, t))])
  const valueOf = (value: number, modality: string) => (modality === 'fingerprint' ? fixed(value, 0, t) : fixed(value, 3, t))
  return (
    <tr className="parts-row" id={`parts-${test.id}`}>
      <td colSpan={10}>
        <motion.div className="parts-open"
          initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
          animate={reduced ? { opacity: 1, transition: tween(160, EASE.colour) }
            : { height: 'auto', opacity: 1, transition: { height: spring('layout'), opacity: tween(D.enter, EASE.out, 60) } }}
          exit={reduced ? { opacity: 0, transition: tween(120, EASE.colour) }
            : { height: 0, opacity: 0, transition: { height: tween(220, EASE.out), opacity: tween(D.exit) } }}
          onAnimationComplete={(done) => {
            if ((done as { opacity?: number }).opacity === 1)
              document.getElementById(`parts-${test.id}`)?.scrollIntoView?.({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
          }}>
          <div className={`parts${test.accepted ? '' : ' not-accepted'}`}>
            <div className="parts__head">
              <p className="parts__figure">
                <span className="parts__score">{score}</span>
                <span className="parts__unit">{p.points}</span>
              </p>
              <p className="parts__together">{p.together(together)}</p>
              <InfoTip label={p.about} align="end" floating>
                <InfoRows rows={about} />
                {carried && <p className="popover__text parts__refused">{p.refused}</p>}
              </InfoTip>
            </div>
            <div className="stack-rail" style={{ '--at': (test.threshold / 100).toFixed(4) } as CSSProperties}>
              <div className="stack-rail__groove">
                {pieces.map(({ part, from }, index) => (
                  <motion.span key={part.modality} className="stack-rail__piece" data-modality={part.modality}
                    style={{ insetInlineStart: `${from.toFixed(2)}%`, width: `${part.points.toFixed(2)}%` }}
                    initial={reduced ? { opacity: 0 } : { scaleX: 0 }}
                    animate={reduced ? { opacity: 1, transition: tween(160, EASE.colour) }
                      : { scaleX: 1, transition: tween(320, EASE.out, 120 + index * 50) }} />
                ))}
              </div>
              <div className="stack-rail__tick" />
              <div className="stack-rail__ends">
                <span>0</span>
                <span className="stack-rail__at">{p.accept(plain(test.threshold, t))}</span>
                <span>100</span>
              </div>
            </div>
            <ul className="parts__list" aria-label={h.headers.parts}>
              {test.parts.map((part) => (
                <li key={part.modality} className="parts__item" data-modality={part.modality}>
                  <span className="parts__name"><i aria-hidden="true" />{h.types[part.modality]}</span>
                  <span className="latin parts__method">{methodName(part.algorithm)}</span>
                  <span className="parts__value">
                    {p.value[part.modality]?.(valueOf(part.score, part.modality))}
                    <span className="parts__against">{p.against(part.accepted, plain(part.threshold, t))}</span>
                  </span>
                  <span className="parts__evidence">{(part.capped ? p.capped : p.factor)(factor(10 ** part.evidence, t))}</span>
                  <span className="parts__points"><b>{fixed(part.points, 1, t)}</b> <span className="parts__of">{p.of(part.weight)}</span></span>
                </li>
              ))}
            </ul>
          </div>
        </motion.div>
      </td>
    </tr>
  )
}
