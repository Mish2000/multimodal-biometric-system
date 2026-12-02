import { AnimatePresence } from 'motion/react'
import { useLayoutEffect, useState, ViewTransition, type FormEvent } from 'react'
import { Link } from 'react-router'
import { move } from '../fingerprint/flow'
import { Arriving, DrawnCheck, Waiting } from '../motion/parts'
import { PasswordField } from '../PasswordField'
import { useSession } from '../session'
import { errorText } from '../texts'
import { Notice } from '../ui/Notice'

// The screen that a reset link opens (H32): the main process holds the link's token and adds it to these requests. The
// new password has the meter of registration (H30); after it, the account signs in as usual. In Light Table 3 (flow 6,
// 2026-12-02) the link's check says so only if it takes a moment, a link that no longer works offers a new one, and the
// new password, once saved, moves on to a screen that says so with a check that draws itself.
export function ResetPassword() {
  const { call, t } = useSession()
  const [state, setState] = useState<'checking' | 'ready' | 'invalid' | 'done'>('checking')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // Each change after the link's own check moves the screen on; that first answer shows as it arrives.
  const [turn, setTurn] = useState(0)
  const go = (next: 'invalid' | 'done') => move('forward', () => {
    setState(next)
    setTurn((before) => before + 1)
  })

  // Asked for as the screen is placed, not after its change of screen ends (frame/route.ts); its answer shows in the
  // screen as it arrives.
  useLayoutEffect(() => {
    void call('checkResetLink').then((result) => setState(result.ok ? 'ready' : 'invalid'))
  }, [call])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (password !== repeat) {
      setError(t.passwordsDiffer)
      return
    }
    setBusy(true)
    setError('')
    const result = await call('completeReset', { password })
    setBusy(false)
    if (result.ok) {
      setPassword('')
      setRepeat('')
      go('done')
    } else if (result.error === 'invalid_reset_link') go('invalid')
    else setError(errorText(result, t))
  }

  let screen
  if (state === 'checking') screen = <Waiting text={t.checkingLink} />
  else if (state === 'invalid')
    screen = (
      <>
        <h1 className="flow__title">{t.linkGone.title}</h1>
        <p className="lead flow__line">{t.linkGone.line}</p>
        <div className="flow__actions">
          <Link className="button primary" to="/forgot-password">{t.askNewLink}</Link>
          <Link className="button quiet" to="/sign-in">{t.backToSignIn}</Link>
        </div>
      </>
    )
  else if (state === 'done')
    screen = (
      <>
        <span className="gate-done" aria-hidden="true"><DrawnCheck /></span>
        <h1 className="flow__title">{t.passwordResetTitle}</h1>
        <p className="lead flow__line" role="status">{t.passwordReset}</p>
        <div className="flow__actions">
          <Link className="button primary" to="/sign-in">{t.toSignIn}</Link>
        </div>
      </>
    )
  else
    screen = (
      <form onSubmit={submit} noValidate>
        <h1 className="flow__title">{t.choosePassword}</h1>
        <p className="lead flow__line">{t.newPasswordLead}</p>
        <div className="gate-form">
          <PasswordField label={t.newPassword} value={password} onChange={setPassword} autoComplete="new-password" meter autoFocus />
          <PasswordField label={t.repeatPassword} value={repeat} onChange={setRepeat} autoComplete="new-password" />
          <AnimatePresence initial={false}>
            {error !== '' && (
              <Arriving key={error}>
                <Notice tone="alert" role="alert" still>{error}</Notice>
              </Arriving>
            )}
          </AnimatePresence>
        </div>
        <div className="flow__actions">
          <button type="submit" className="primary" disabled={busy || !password || !repeat}>
            {busy ? t.saving : t.saveNewPassword}
          </button>
        </div>
      </form>
    )

  return (
    <section className="gate-screen">
      <p className="eyebrow">{t.recovery}</p>
      <ViewTransition key={turn} enter="vt-route-in" exit="vt-route-out" default="none">
        <div className="gate-step">{screen}</div>
      </ViewTransition>
    </section>
  )
}
