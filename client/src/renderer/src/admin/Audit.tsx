// H12 in Light Table 3 (H22, 2026-11-29): the audit log, every change made in the area, newest first, by day as the
// attempt history is; it can be read and never changed. A threshold's change (H63) names its method, and what changed
// is behind the row's info control. Attempts deleted (H65) are counted, and which ones, by the attempt or by the
// filters, is behind the same control. The list scrolls under its header and the page stays still.
import { AnimatePresence } from 'motion/react'
import { useLayoutEffect, useState } from 'react'
import { Arriving, InfoTip, Waiting } from '../motion/parts'
import { useSession } from '../session'
import { errorText, type Texts } from '../texts'
import { Notice } from '../ui/Notice'
import { AdminHead } from './AdminHead'
import type { HistoryFilters } from '../../../shared/bridge'
import { dayOf, METHODS } from './History'

export interface AuditRow {
  at: string
  administrator: string
  action: string
  target: string
  detail?: ThresholdDetail | PolicyDetail | AttemptsDetail | AccountDetail | null
}
// H63: a threshold's change.
interface ThresholdDetail { from: number; to: number; provisional: boolean; origin: string }
// H64: a new version of the combined test's policy, from the one before.
interface PolicyVersion { version: number; weights: { fingerprint: number; face: number; voice: number }; threshold: number }
interface PolicyDetail { from: PolicyVersion; to: PolicyVersion; origin: string }
// H65: attempts deleted: one, described by its outcome, or every attempt the filters matched.
interface DeletedAttempt { kind: string; at: string; user: string | null; type: HistoryType; mode: 'verify' | 'identify'; method: string | null; accepted: boolean }
interface AttemptsDetail { count: number; attempt?: DeletedAttempt; filters?: Partial<Record<keyof HistoryFilters, string>> }
type HistoryType = 'fingerprint' | 'face' | 'voice' | 'combined'
// H66: what went with a user account an administrator deleted.
interface AccountDetail { enrolments: number; attempts: number }

const PAIRS = new Set(['opencv-sift', 'sift-geometry', 'dense-cnn', 'pore-sift', 'learned-pore'])
const time = (iso: string, t: Texts) => new Date(iso).toLocaleTimeString(t.dateLocale, { hour: '2-digit', minute: '2-digit' })

export function AdminAudit() {
  const { call, t } = useSession()
  const [audit, setAudit] = useState<AuditRow[] | null>(null)
  const [error, setError] = useState<Parameters<typeof errorText>[0] | null>(null)
  const [asked, setAsked] = useState(0)

  // Asked for as the screen is placed, not after its change of screen ends (frame/route.ts).
  useLayoutEffect(() => {
    void call<{ entries: AuditRow[] }>('audit').then((log) => {
      if (log.ok) {
        setAudit(log.data.entries)
        setError(null)
      } else setError(log)
    })
  }, [call, asked])

  const groups: Array<{ key: string; label: string; entries: Array<{ entry: AuditRow; index: number }> }> = []
  ;(audit ?? []).forEach((entry, index) => {
    const day = dayOf(entry.at, t)
    if (groups.at(-1)?.key !== day.key) groups.push({ ...day, entries: [] })
    groups.at(-1)?.entries.push({ entry, index })
  })

  return (
    <section className="admin-section admin-listed audit">
      <div className="admin-top">
        <AdminHead title={t.auditLog} line={t.auditLine} about={{ label: t.aboutSection, text: t.auditLead }} />
      </div>
      <AnimatePresence initial={false}>
        {error !== null && (
          <Arriving key="error">
            <Notice tone="alert" role="alert" still actions={<button type="button" className="small" onClick={() => setAsked((n) => n + 1)}>{t.reports.again}</button>}>
              {errorText(error, t)}
            </Notice>
          </Arriving>
        )}
      </AnimatePresence>
      {audit === null ? (
        error === null && <Waiting text={t.loading} />
      ) : (
        <div className="admin-list">
          <table className="admin-table audit__table">
            <colgroup>
              <col className="col-when" />
              <col className="col-who" />
              <col className="col-action" />
              <col className="col-target" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">{t.when}</th>
                <th scope="col">{t.administrator}</th>
                <th scope="col">{t.action}</th>
                <th scope="col">{t.target}</th>
              </tr>
            </thead>
            {groups.map((group) => (
              <tbody key={group.key}>
                <tr className="day">
                  <th colSpan={4} scope="rowgroup">{group.label}</th>
                </tr>
                {group.entries.map(({ entry, index }) => (
                  <tr key={`${entry.at}-${index}`}>
                    <td className="admin-table__quiet admin-table__time">{time(entry.at, t)}</td>
                    <td><bdi>{entry.administrator}</bdi></td>
                    <td>{t.auditActions[entry.action] ?? entry.action}</td>
                    <td><AuditTarget entry={entry} /></td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </section>
  )
}

// H63: a threshold's change names its method; what changed, in words, is behind the row's info control. H64: a new
// version of the combined test's policy names the combined test, and the two versions are behind the same control.
function AuditTarget({ entry }: { entry: AuditRow }) {
  const { t } = useSession()
  const value = (n: number) => n.toLocaleString(t.dateLocale, { maximumFractionDigits: 3 })
  if (entry.action === 'delete_account' && entry.detail) {
    const went = entry.detail as AccountDetail
    const n = (count: number) => count.toLocaleString(t.dateLocale)
    return (
      <span className="audit__target">
        <bdi>{entry.target}</bdi>
        <InfoTip label={t.auditAbout} align="end" floating>
          <p className="popover__text audit__detail">{t.auditAccount(n(went.enrolments), n(went.attempts), went.enrolments, went.attempts)}</p>
        </InfoTip>
      </span>
    )
  }
  if (entry.action === 'delete_attempts' && entry.detail) {
    const gone = entry.detail as AttemptsDetail
    return (
      <span className="audit__target">
        <span>{t.auditAttempts(gone.count.toLocaleString(t.dateLocale), gone.count)}</span>
        <InfoTip label={t.auditAbout} align="end" floating>
          <p className="popover__text audit__detail">{gone.attempt ? attemptWords(gone.attempt, t) : filterWords(gone.filters ?? {}, t)}</p>
        </InfoTip>
      </span>
    )
  }
  if (entry.action === 'change_fusion_policy' && entry.detail) {
    const change = entry.detail as PolicyDetail
    const version = (v: PolicyVersion) => t.auditVersion(v.version, [v.weights.fingerprint, v.weights.face, v.weights.voice].join(', '), value(v.threshold))
    return (
      <span className="audit__target">
        <span>{t.reports.combined}</span>
        <InfoTip label={t.auditAbout} align="end" floating>
          <p className="popover__text audit__detail">{t.auditPolicy(version(change.from), version(change.to), change.origin)}</p>
        </InfoTip>
      </span>
    )
  }
  const detail = entry.action === 'change_threshold' ? (entry.detail as ThresholdDetail | null | undefined) : null
  if (detail === null || detail === undefined) return <bdi>{entry.target}</bdi>
  const name = (METHODS as Record<string, string>)[entry.target] ?? entry.target
  return (
    <span className="audit__target">
      <bdi className="latin">{name}</bdi>
      <InfoTip label={t.auditAbout} align="end" floating>
        <p className="popover__text audit__detail">
          {t.auditDetail(value(detail.from), value(detail.to), PAIRS.has(entry.target) ? t.auditPairs : '', detail.provisional, detail.origin)}
        </p>
      </InfoTip>
    </span>
  )
}

const day = (iso: string, t: Texts) => new Date(iso).toLocaleDateString(t.dateLocale, { day: 'numeric', month: 'long', year: 'numeric' })

// H65: the one attempt deleted, in words: its test, whose it was, when, and its decision.
function attemptWords(attempt: DeletedAttempt, t: Texts): string {
  const h = t.history
  const test = `${h.types[attempt.type]} ${attempt.mode === 'verify' ? '1:1' : '1:N'}${attempt.method ? `, ${(METHODS as Record<string, string>)[attempt.method] ?? attempt.method}` : ''}`
  return t.auditAttempt(test, attempt.user ?? h.unknownUser, `${day(attempt.at, t)} ${time(attempt.at, t)}`, h.decision[attempt.mode][attempt.accepted ? 1 : 0])
}

// H65: the filters a deletion matched, in the words of the history's own pills.
function filterWords(filters: AttemptsDetail['filters'] & object, t: Texts): string {
  const h = t.history
  const words: string[] = []
  if (filters.since) words.push(t.auditSince(day(filters.since, t)))
  if (filters.until) words.push(t.auditUntil(day(filters.until, t)))
  if (filters.user) words.push(h.set(h.user, filters.user))
  if (filters.type) words.push(h.set(h.filter.type, h.types[filters.type as HistoryType] ?? filters.type))
  if (filters.mode) words.push(h.modes[filters.mode as 'verify' | 'identify'] ?? filters.mode)
  if (filters.method) words.push(h.set(h.filter.method, (METHODS as Record<string, string>)[filters.method] ?? filters.method))
  if (filters.result) words.push(h.set(h.filter.result, h.resultsShort[filters.result as 'accepted' | 'rejected'] ?? filters.result))
  if (filters.source) words.push(h.set(h.filter.source, h.sources[filters.source as 'device' | 'file'] ?? filters.source))
  return t.auditFilters(words.join(', '))
}
