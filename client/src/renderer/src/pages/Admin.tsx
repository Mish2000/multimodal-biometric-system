import { motion } from 'motion/react'
import { useCallback, useEffect, useState, ViewTransition, type FormEvent } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { METHODS, withRatios } from '../admin/History'
import { AdminHead } from '../admin/AdminHead'
import { aimTabs, TABS } from '../admin/tabs'
import { Field } from '../Field'
import { spring } from '../motion/time'
import { PasswordField, RevealInput } from '../PasswordField'
import { useSession } from '../session'
import { errorText, type Texts } from '../texts'
import { Icon } from '../ui/Icon'
import { Notice } from '../ui/Notice'
import { Tag } from '../ui/Tag'

interface AccountRow {
  id: string
  username: string
  email: string
  role: 'user' | 'admin'
  status: 'active' | 'disabled'
  created_at: string
}

interface AuditRow {
  at: string
  administrator: string
  action: string
  target: string
  detail?: { from: number; to: number; provisional: boolean; origin: string } | null // H63: a threshold's change
}

const PAIRS = new Set(['opencv-sift', 'pore-sift', 'learned-pore'])

// H63: a threshold's change names its method, with what changed under it in words.
function AuditTarget({ entry }: { entry: AuditRow }) {
  const { t } = useSession()
  const detail = entry.action === 'change_threshold' ? entry.detail : null
  if (detail === null || detail === undefined) return <bdi>{entry.target}</bdi>
  const value = (n: number) => n.toLocaleString(t.dateLocale, { maximumFractionDigits: 3 })
  const name = (METHODS as Record<string, string>)[entry.target] ?? entry.target
  return (
    <>
      <bdi className="latin">{name}</bdi>
      <span className="sub audit__detail">
        {t.auditDetail(value(detail.from), value(detail.to), PAIRS.has(entry.target) ? t.auditPairs : '', detail.provisional, detail.origin)}
      </span>
    </>
  )
}

const when = (iso: string, t: Texts) =>
  new Date(iso).toLocaleString(t.dateLocale, { dateStyle: 'short', timeStyle: 'short' })

// The administration area (H12): its sections as tabs under the bar (H61), each on one screen that keeps the page
// still; every change asks for the administrator's own password again and enters the audit log. In Light Table 3
// (H22, 2026-11-28) the tabs' underline slides to the chosen one, and the sections change as one view transition:
// the old one leaves toward its own side, the new one arrives from its side (aimTabs).
export function Admin() {
  const { t } = useSession()
  const location = useLocation()
  const labels = [t.accounts, t.history.title, t.reports.tab, t.auditLog]
  return (
    <div className="admin">
      <nav className="admin-tabs" aria-label={t.administration}>
        {TABS.map((to, index) => (
          <NavLink key={to} to={to} end onClick={() => aimTabs(location.pathname, to)}>
            {({ isActive }) => (
              <>
                <span>{labels[index]}</span>
                {isActive && <motion.span className="admin-tabs__line" layoutId="admin-tab-line" transition={spring('slide')} />}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <ViewTransition key={location.pathname} enter="vt-tab-in" exit="vt-tab-out" default="none">
        <div className="admin-pane">
          <Outlet />
        </div>
      </ViewTransition>
    </div>
  )
}

// The accounts: users and administrators, disabling and enabling, and a new administrator.
export function AdminAccounts() {
  const { account, call, t } = useSession()
  const [accounts, setAccounts] = useState<AccountRow[] | null>(null)
  const [error, setError] = useState<Parameters<typeof errorText>[0] | null>(null)

  // The list, when the section opens and after every change.
  const load = useCallback(
    () =>
      call<{ accounts: AccountRow[] }>('accounts').then((list) => {
        if (list.ok) setAccounts(list.data.accounts)
        else setError(list)
      }),
    [call],
  )

  useEffect(() => {
    void load()
  }, [load])

  return (
    <section className="admin-section">
      <AdminHead title={t.accounts} line={t.accountsLine} about={{ label: t.aboutSection, text: withRatios(t.accountsLead) }} />
      {error && (
        <Notice tone="alert" role="alert">
          {errorText(error, t)}
        </Notice>
      )}
      {accounts === null ? (
        <p className="aside">{t.loading}</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>{t.username}</th>
              <th>{t.email}</th>
              <th>{t.role}</th>
              <th>{t.status}</th>
              <th>{t.created}</th>
              <th>{t.action}</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((row) => (
              <AccountLine key={row.id} row={row} self={row.id === account?.id} changed={load} />
            ))}
          </tbody>
        </table>
      )}
      <NewAdministrator created={load} />
    </section>
  )
}

// The audit log: every change made in the area, newest first; it can be read and never changed (H12).
export function AdminAudit() {
  const { call, t } = useSession()
  const [audit, setAudit] = useState<AuditRow[] | null>(null)
  const [error, setError] = useState<Parameters<typeof errorText>[0] | null>(null)

  useEffect(() => {
    void call<{ entries: AuditRow[] }>('audit').then((log) => {
      if (log.ok) setAudit(log.data.entries)
      else setError(log)
    })
  }, [call])

  return (
    <section className="admin-section">
      <AdminHead title={t.auditLog} line={t.auditLine} about={{ label: t.aboutSection, text: t.auditLead }} />
      {error && (
        <Notice tone="alert" role="alert">
          {errorText(error, t)}
        </Notice>
      )}
      {audit === null ? (
        <p className="aside">{t.loading}</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>{t.when}</th>
              <th>{t.administrator}</th>
              <th>{t.action}</th>
              <th>{t.target}</th>
            </tr>
          </thead>
          <tbody>
            {audit.map((entry, index) => (
              <tr key={index}>
                <td>{when(entry.at, t)}</td>
                <td>
                  <bdi>{entry.administrator}</bdi>
                </td>
                <td>{t.auditActions[entry.action] ?? entry.action}</td>
                <td>
                  <AuditTarget entry={entry} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

function AccountLine({ row, self, changed }: { row: AccountRow; self: boolean; changed(): Promise<void> }) {
  const { call, t } = useSession()
  const [asking, setAsking] = useState(false)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const next = row.status === 'active' ? 'disabled' : 'active'

  async function apply(event: FormEvent) {
    event.preventDefault()
    setError('')
    const result = await call('setStatus', { password, status: next }, row.id)
    setPassword('')
    if (result.ok) {
      setAsking(false)
      await changed()
    } else setError(errorText(result, t))
  }

  return (
    <tr>
      <td>
        <bdi>{row.username}</bdi>
      </td>
      <td dir="ltr">{row.email}</td>
      <td>{row.role === 'admin' ? <Tag tone="ink">{t.roles[row.role]}</Tag> : t.roles[row.role]}</td>
      <td>{row.status === 'disabled' ? <Tag>{t.statuses[row.status]}</Tag> : t.statuses[row.status]}</td>
      <td>{when(row.created_at, t)}</td>
      <td>
        {self ? (
          <span className="aside">{t.yourAccount}</span>
        ) : asking ? (
          <form className="inline" onSubmit={apply} noValidate>
            <RevealInput
              label={t.confirmPassword}
              placeholder={t.yourPassword}
              value={password}
              onChange={setPassword}
              autoComplete="current-password"
            />
            <button type="submit" className="primary small" disabled={!password}>
              {next === 'disabled' ? t.disable : t.enable}
            </button>
            <button type="button" className="quiet small" onClick={() => setAsking(false)}>
              {t.cancel}
            </button>
            {error && (
              <span className="inline-problem" role="alert">
                <Icon name="alert" />
                {error}
              </span>
            )}
          </form>
        ) : (
          <button type="button" className="secondary small" onClick={() => setAsking(true)}>
            {next === 'disabled' ? t.disableAsk : t.enableAsk}
          </button>
        )}
      </td>
    </tr>
  )
}

function NewAdministrator({ created }: { created(): Promise<void> }) {
  const { call, t } = useSession()
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [oneTime, setOneTime] = useState<{ username: string; password: string } | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    const result = await call<{ account: { username: string }; one_time_password: string }>('newAdministrator', {
      password,
      username,
      email,
    })
    setPassword('')
    if (!result.ok) {
      setError(errorText(result, t))
      return
    }
    setOneTime({ username: result.data.account.username, password: result.data.one_time_password })
    setUsername('')
    setEmail('')
    await created()
  }

  return (
    <>
      <h2>{t.newAdministrator}</h2>
      {oneTime && (
        <Notice tone="done" role="status">
          <p>
            {t.administratorCreated.before}
            <bdi>{oneTime.username}</bdi>
            {t.administratorCreated.middle}
            <code dir="ltr">{oneTime.password}</code>
            {t.administratorCreated.after}
          </p>
        </Notice>
      )}
      <form className="row" onSubmit={submit} noValidate>
        <Field label={t.username} value={username} onChange={setUsername} autoComplete="off" />
        <Field label={t.email} type="email" value={email} onChange={setEmail} autoComplete="off" dir="ltr" />
        <PasswordField label={t.confirmPassword} value={password} onChange={setPassword} autoComplete="current-password" />
        <button type="submit" className="primary" disabled={!username || !email || !password}>
          {t.create}
        </button>
      </form>
      {error && (
        <Notice tone="alert" role="alert">
          {error}
        </Notice>
      )}
    </>
  )
}
