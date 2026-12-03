// H12 in Light Table 3 (H22, 2026-11-29): the audit log, every change made in the area, newest first, by day as the
// attempt history is; it can be read and never changed. A threshold's change (H63) names its method, and what changed
// is behind the row's info control. The list scrolls under its header and the page stays still.
import { AnimatePresence } from 'motion/react'
import { useLayoutEffect, useState } from 'react'
import { Arriving, InfoTip, Waiting } from '../motion/parts'
import { useSession } from '../session'
import { errorText, type Texts } from '../texts'
import { Notice } from '../ui/Notice'
import { AdminHead } from './AdminHead'
import { dayOf, METHODS } from './History'

export interface AuditRow {
  at: string
  administrator: string
  action: string
  target: string
  detail?: ThresholdDetail | PolicyDetail | null
}
// H63: a threshold's change.
interface ThresholdDetail { from: number; to: number; provisional: boolean; origin: string }
// H64: a new version of the combined test's policy, from the one before.
interface PolicyVersion { version: number; weights: { fingerprint: number; face: number; voice: number }; threshold: number }
interface PolicyDetail { from: PolicyVersion; to: PolicyVersion; origin: string }

const PAIRS = new Set(['opencv-sift', 'pore-sift', 'learned-pore'])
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
