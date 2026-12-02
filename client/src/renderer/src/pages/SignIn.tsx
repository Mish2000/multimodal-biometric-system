import { AnimatePresence } from 'motion/react'
import { useCallback, useLayoutEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import type { Account } from '../../../shared/bridge'
import { Field } from '../Field'
import { Arriving } from '../motion/parts'
import { PasswordField } from '../PasswordField'
import { useSession } from '../session'
import { errorText } from '../texts'
import { Notice } from '../ui/Notice'

// Sign-in with a username or an email (H3, H31), in Light Table 3 (flow 6, 2026-12-02): a headline, one line, the two
// fields and the button, then the recovery of a password (H32) and a new account as pills. A server that does not answer
// says so with a pill to check again. Signing in hands the screen to the frame through App's gate.
export function SignIn() {
  const { call, signedIn, notice, t, chosenLanguage } = useSession()
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [server, setServer] = useState<'checking' | 'up' | 'down'>('checking')

  // The server is asked once when the screen opens, and again from the notice's button, which shows the check at once.
  const askServer = useCallback(() => {
    void call('health').then((answer) => setServer(answer.ok ? 'up' : 'down'))
  }, [call])
  // Asked for as the screen is placed, not after its change of screen ends (frame/route.ts).
  useLayoutEffect(askServer, [askServer])
  function checkServer() {
    setServer('checking')
    askServer()
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    // A language chosen on this screen becomes the account's (H31).
    const result = await call<{ account: Account }>('login', { login, password, language: chosenLanguage() })
    setBusy(false)
    if (result.ok) signedIn(result.data.account)
    else {
      setError(errorText(result, t))
      setPassword('')
      if (result.error === 'server_unreachable') setServer('down')
    }
  }

  return (
    <section className="gate-screen">
      <h1 className="flow__title">{t.signInTitle}</h1>
      <p className="lead flow__line">{t.signInLead}</p>
      {notice !== '' && <Notice role="status" still>{notice}</Notice>}
      <AnimatePresence initial={false}>
        {server === 'down' && (
          <Arriving key="server">
            <Notice tone="alert" role="alert" still
              actions={<button type="button" className="small" onClick={checkServer}>{t.serverDown.action}</button>}>
              {t.serverDown.text}
            </Notice>
          </Arriving>
        )}
      </AnimatePresence>
      <form className="gate-form" onSubmit={submit} noValidate>
        <Field label={t.login} value={login} onChange={setLogin} autoComplete="username" autoFocus />
        <PasswordField label={t.password} value={password} onChange={setPassword} autoComplete="current-password" />
        <AnimatePresence initial={false}>
          {error !== '' && (
            <Arriving key={error}>
              <Notice tone="alert" role="alert" still>{error}</Notice>
            </Arriving>
          )}
        </AnimatePresence>
        <div className="flow__actions">
          <button type="submit" className="primary" disabled={busy || !login || !password}>
            {busy ? t.signingIn : t.signIn}
          </button>
        </div>
      </form>
      <div className="gate-screen__more">
        <Link className="button quiet" to="/forgot-password">{t.forgotPassword}</Link>
        <Link className="button" to="/register">{t.createAnAccount}</Link>
      </div>
    </section>
  )
}
