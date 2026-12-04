// H12 and H61 in Light Table 3 (H22, 2026-11-29): the accounts. The head counts them; a new administrator is made in a
// popover of glass that grows out of its pill and then shows the one-time password, once; each account's status is its
// own control, whose popover asks for the administrator's own password again. The list scrolls under its header and
// the page stays still. The server checks every change again and enters it in the audit log.
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Field } from '../Field'
import { Arriving, IconButton, NumberRoll, TextSwap, Toast, useDismiss, useFloating, Waiting } from '../motion/parts'
import { D, ms, spring, tween, useReduced } from '../motion/time'
import { PasswordField } from '../PasswordField'
import { useSession } from '../session'
import { errorText, type Texts } from '../texts'
import { Icon } from '../ui/Icon'
import { Notice } from '../ui/Notice'
import { withRatios } from '../ui/ratios'
import { Tag } from '../ui/Tag'
import { AdminHead } from './AdminHead'
import { PasswordPop, Problem } from './PasswordPop'

export interface AccountRow {
  id: string
  username: string
  email: string
  role: 'user' | 'admin'
  status: 'active' | 'disabled'
  created_at: string
}

const day = (iso: string, t: Texts) => new Date(iso).toLocaleDateString(t.dateLocale, { day: 'numeric', month: 'short', year: 'numeric' })

export function AdminAccounts() {
  const { account, call, t } = useSession()
  const [accounts, setAccounts] = useState<AccountRow[] | null>(null)
  const [error, setError] = useState<Parameters<typeof errorText>[0] | null>(null)
  const [fresh, setFresh] = useState<string | null>(null) // the administrator just made, marked once in the list
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null) // H66: an account deleted
  useEffect(() => {
    if (toast === null) return
    const timer = window.setTimeout(() => setToast(null), ms(D.toastStay))
    return () => window.clearTimeout(timer)
  }, [toast])

  // The list, when the section opens and after every change.
  const load = useCallback(
    () =>
      call<{ accounts: AccountRow[] }>('accounts').then((list) => {
        if (list.ok) {
          setAccounts(list.data.accounts)
          setError(null)
        } else setError(list)
      }),
    [call],
  )

  // Asked for as the screen is placed, not after its change of screen ends (frame/route.ts).
  useLayoutEffect(() => {
    void load()
  }, [load])

  return (
    <section className="admin-section admin-listed accounts">
      <div className="admin-top">
        <AdminHead title={t.accounts} line={accounts === null ? undefined : <AccountCounts accounts={accounts} />}
          about={{ label: t.aboutSection, text: withRatios(t.accountsLead) }} />
        <NewAdministrator created={(username) => {
          setFresh(username)
          return load()
        }} />
      </div>
      <AnimatePresence initial={false}>
        {error !== null && (
          <Arriving key="error">
            <Notice tone="alert" role="alert" still actions={<button type="button" className="small" onClick={() => void load()}>{t.reports.again}</button>}>
              {errorText(error, t)}
            </Notice>
          </Arriving>
        )}
      </AnimatePresence>
      {accounts === null ? (
        error === null && <Waiting text={t.loading} />
      ) : (
        <div className="admin-list">
          <table className="admin-table accounts__table">
            <thead>
              <tr>
                <th scope="col">{t.accountColumn}</th>
                <th scope="col">{t.role}</th>
                <th scope="col">{t.status}</th>
                <th scope="col">{t.created}</th>
                <th scope="col"><span className="visually-hidden">{t.accountDeletion.actions}</span></th>
              </tr>
            </thead>
            <tbody>
              <AnimatePresence initial={false}>
                {accounts.map((row) => (
                  <AccountLine key={row.id} row={row} self={row.id === account?.id} fresh={row.username === fresh} changed={load}
                    deleted={(username) => {
                      setToast({ id: Date.now(), text: t.accountDeletion.done(username) })
                      return load()
                    }} />
                ))}
              </AnimatePresence>
            </tbody>
          </table>
        </div>
      )}
      <AnimatePresence>{toast !== null && <Toast key={toast.id} text={toast.text} />}</AnimatePresence>
    </section>
  )
}

// The head's line: how many administrators and users, and how many of them are disabled; the numbers roll and their
// words change softly when an account is made, disabled or enabled.
function AccountCounts({ accounts }: { accounts: AccountRow[] }) {
  const { t } = useSession()
  const c = t.accountsCount
  const int = (n: number) => n.toLocaleString(t.dateLocale)
  const admins = accounts.filter((row) => row.role === 'admin').length
  const users = accounts.length - admins
  const disabled = accounts.filter((row) => row.status === 'disabled').length
  return (
    <span className="counts">
      <NumberRoll value={admins} format={int} /> <TextSwap text={c.administrators(admins)} />
      <span>{c.and}</span>
      <NumberRoll value={users} format={int} /> <TextSwap text={c.users(users)} />
      <AnimatePresence initial={false}>
        {disabled > 0 && (
          <motion.span key="disabled" className="counts__more" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween(D.enter) }}
            exit={{ opacity: 0, transition: tween(D.exit) }}>
            <span>, </span><NumberRoll value={disabled} format={int} /> <TextSwap text={c.disabled(disabled)} />
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  )
}

function AccountLine({ row, self, fresh, changed, deleted }: {
  row: AccountRow
  self: boolean
  fresh: boolean
  changed(): Promise<void>
  deleted(username: string): Promise<void>
}) {
  const { t } = useSession()
  const reduced = useReduced()
  return (
    // A new administrator's row arrives in its place, and the rows under it make room.
    <motion.tr layout="position" transition={spring('layout')} className={fresh ? 'account-row is-fresh' : 'account-row'} data-status={row.status}
      initial={fresh ? (reduced ? { opacity: 0 } : { opacity: 0, y: -6 }) : false} animate={{ opacity: 1, y: 0, transition: tween(D.enter, undefined, 120) }}
      exit={{ opacity: 0, transition: tween(reduced ? 120 : D.exit) }}>
      <td>
        <span className="account-cell">
          <span className="account-cell__name">
            <bdi>{row.username}</bdi>
            {self && <Tag>{t.yourAccount}</Tag>}
          </span>
          <span className="account-cell__email"><bdi dir="ltr">{row.email}</bdi></span>
        </span>
      </td>
      <td>{row.role === 'admin' ? <Tag tone="ink">{t.roles.admin}</Tag> : <span className="account-cell__role">{t.roles.user}</span>}</td>
      <td>{self ? <span className="status-text">{t.statuses[row.status]}</span> : <StatusControl row={row} changed={changed} />}</td>
      <td className="admin-table__quiet">{day(row.created_at, t)}</td>
      <td className="account-actions">{row.role === 'user' && !self && <AccountDelete row={row} deleted={deleted} />}</td>
    </motion.tr>
  )
}

// An account's status is the control that changes it: its popover names what the change does and asks for the
// administrator's own password; a refusal (a wrong password, the last active administrator) stays in the popover.
function StatusControl({ row, changed }: { row: AccountRow; changed(): Promise<void> }) {
  const { call, t } = useSession()
  const s = t.statusChange
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const pill = useRef<HTMLButtonElement>(null)
  const id = useId()
  const next = row.status === 'active' ? 'disabled' : 'active'
  const title = next === 'disabled' ? s.disable : s.enable
  useDismiss(open, () => close(false), box)

  function close(focus = true) {
    setOpen(false)
    if (focus) pill.current?.focus()
  }

  async function apply(password: string): Promise<string | null> {
    const result = await call('setStatus', { password, status: next }, row.id)
    if (!result.ok) return errorText(result, t)
    close()
    await changed()
    return null
  }

  return (
    <span className="status" ref={box}>
      <button ref={pill} type="button" className="status__pill" data-status={row.status} aria-haspopup="dialog" aria-expanded={open}
        aria-controls={open ? id : undefined} aria-label={s.open(row.username, t.statuses[row.status])} onClick={() => (open ? close() : setOpen(true))}>
        <TextSwap text={t.statuses[row.status]} />
        <motion.span className="status__chevron" aria-hidden="true" animate={{ rotate: open ? 180 : 0 }} transition={tween(D.menuIn)}>
          <Icon name="chevron" />
        </motion.span>
      </button>
      <AnimatePresence>
        {open && (
          <PasswordPop key="pop" id={id} anchor={pill} side="start" label={`${title.before}${row.username}${title.after}`}
            title={<>{title.before}<bdi>{row.username}</bdi>{title.after}</>}
            text={withRatios(next === 'disabled' ? s.disableText : s.enableText)}
            confirm={next === 'disabled' ? t.disable : t.enable} busyText={next === 'disabled' ? t.disable : t.enable}
            tone={next === 'disabled' ? 'danger' : 'primary'} closeLabel={s.close} onConfirm={apply} onClose={() => close()} />
        )}
      </AnimatePresence>
    </span>
  )
}

// H66: a user account deleted from its row's end, after the administrator's password, with its enrolments and attempts;
// the row fades out and a toast says so. Administrator accounts are only disabled, so their rows hold no such control.
function AccountDelete({ row, deleted }: { row: AccountRow; deleted(username: string): Promise<void> }) {
  const { call, t } = useSession()
  const d = t.accountDeletion
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const anchor = useRef<HTMLSpanElement>(null)
  const id = useId()
  useDismiss(open, () => close(false), box)

  function close(focus = true) {
    setOpen(false)
    if (focus) anchor.current?.querySelector('button')?.focus()
  }

  async function confirm(password: string): Promise<string | null> {
    const result = await call('deleteAccount', { password }, row.id)
    if (!result.ok) return errorText(result, t)
    setOpen(false)
    await deleted(row.username)
    return null
  }

  return (
    <span className="row-delete account-delete" ref={box}>
      <span ref={anchor} className="row-delete__anchor">
        <IconButton icon="trash" label={d.open(row.username)} active={open} aria-haspopup="dialog" aria-expanded={open}
          aria-controls={open ? id : undefined} onClick={() => (open ? close() : setOpen(true))} />
      </span>
      <AnimatePresence>
        {open && (
          <PasswordPop key="pop" id={id} anchor={anchor} side="end" label={`${d.title.before}${row.username}${d.title.after}`}
            title={<>{d.title.before}<bdi>{row.username}</bdi>{d.title.after}</>} text={d.text} confirm={d.confirm}
            busyText={d.busy} closeLabel={d.close} onConfirm={confirm} onClose={() => close()} />
        )}
      </AnimatePresence>
    </span>
  )
}

// A new administrator: the pill grows into its popover; once made, the same popover shows the one-time password, which
// only "Done" puts away, so a stray press cannot lose it.
function NewAdministrator({ created }: { created(username: string): Promise<void> }) {
  const { call, t } = useSession()
  const n = t.newAdmin
  const reduced = useReduced()
  const [open, setOpen] = useState(false)
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [oneTime, setOneTime] = useState<{ username: string; password: string } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLButtonElement>(null)
  const pop = useFloating(open, pill, 'end')
  const id = useId()
  useDismiss(open && oneTime === null, () => close(false), box)

  // The form starts in its first field; the one-time password's step on its "Done".
  useEffect(() => {
    if (!open) return
    const first = oneTime === null ? pop.current?.querySelector('input') : pop.current?.querySelector<HTMLElement>('.pop__done')
    first?.focus({ preventScroll: true })
  }, [open, oneTime, pop])

  function close(focus = true) {
    setOpen(false)
    setPassword('')
    setProblem(null)
    setOneTime(null)
    if (focus) pill.current?.focus()
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setProblem(null)
    const result = await call<{ account: { username: string }; one_time_password: string }>('newAdministrator', { password, username, email })
    setBusy(false)
    setPassword('')
    if (!result.ok) {
      setProblem(errorText(result, t))
      return
    }
    setOneTime({ username: result.data.account.username, password: result.data.one_time_password })
    setUsername('')
    setEmail('')
    await created(result.data.account.username)
  }

  return (
    <div className="new-admin" ref={box}>
      <button ref={pill} type="button" className="primary new-admin__open" aria-haspopup="dialog" aria-expanded={open}
        aria-controls={open ? id : undefined} onClick={() => (open ? oneTime === null && close() : setOpen(true))}>
        <Icon name="plus" />
        <span>{n.title}</span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            ref={pop}
            id={id}
            role="dialog"
            aria-label={n.title}
            className="pop pop--floating pop--wide glass"
            layout
            style={{ borderRadius: 18 }}
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0, transition: tween(D.menuOut) } : { opacity: 0, scale: 0.96, transition: tween(D.menuOut) }}
            transition={spring('pop')}
          >
            <AnimatePresence initial={false} mode="popLayout">
              {oneTime === null ? (
                <motion.form key="form" className="pop__step" onSubmit={submit} noValidate
                  initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween(D.swapIn, undefined, 40) }} exit={{ opacity: 0, transition: tween(D.swapOut) }}>
                  <div className="pop__top">
                    <p className="pop__title">{n.title}</p>
                    <IconButton icon="close" label={n.close} onClick={() => close()} tip={false} />
                  </div>
                  <Field label={t.username} value={username} onChange={setUsername} autoComplete="off" />
                  <Field label={t.email} type="email" value={email} onChange={setEmail} autoComplete="off" dir="ltr" />
                  <PasswordField label={t.confirmPassword} value={password} onChange={setPassword} autoComplete="current-password" />
                  <Problem text={problem} />
                  <div className="pop__actions">
                    <button type="button" className="quiet small" onClick={() => close()}>{t.cancel}</button>
                    <button type="submit" className="primary small" disabled={!username || !email || !password || busy}>{t.create}</button>
                  </div>
                </motion.form>
              ) : (
                <motion.div key="made" className="pop__step" role="status"
                  initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transition: tween(D.swapIn, undefined, 60) }}
                  exit={{ opacity: 0, transition: tween(D.swapOut) }}>
                  <p className="pop__title pop__title--done">
                    <span className="pop__mark"><Icon name="check" /></span>
                    <span>{n.created.before}<bdi>{oneTime.username}</bdi>{n.created.after}</span>
                  </p>
                  <div className="otp">
                    <span className="otp__label">{n.oneTime}</span>
                    <code className="otp__value" dir="ltr">{oneTime.password}</code>
                  </div>
                  <p className="pop__text">{n.shownOnce}</p>
                  <div className="pop__actions">
                    <button type="button" className="primary small pop__done" onClick={() => close()}>{n.done}</button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
