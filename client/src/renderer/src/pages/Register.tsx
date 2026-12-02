import { AnimatePresence } from 'motion/react'
import { useState, ViewTransition, type FormEvent } from 'react'
import { Link } from 'react-router'
import type { Account } from '../../../shared/bridge'
import { checkPassword } from '../../../shared/password'
import { Field } from '../Field'
import { move } from '../fingerprint/flow'
import { Arriving, InfoTip } from '../motion/parts'
import { PasswordField } from '../PasswordField'
import { useSession } from '../session'
import { errorText } from '../texts'
import { Notice } from '../ui/Notice'
import { Steps } from '../ui/Steps'

type Step = 0 | 1 | 2

// The step of the field that each refusal of the server is about: the account's details, the password, the national ID.
const STEP_OF: Partial<Record<string, Step>> = {
  invalid_username: 0, username_taken: 0, invalid_email: 0, email_taken: 0, invalid_phone: 0, phone_taken: 0,
  invalid_password: 1,
  invalid_national_id: 2, national_id_registered: 2,
}

// A user account (H3) with its mobile phone (H29), a password under the rules of H30 with its meter, and the language of
// this screen as the account's (H31). In Light Table 3 (flow 6, 2026-12-02) it takes three short steps, each a
// sub-screen that moves forward or back while the steps' rail stays: the details, the password, the national ID. What
// was typed stays when going back. The server still checks everything at the end; a field it refuses brings its own
// step back, with the reason under it. The new account signs in at once, through App's gate.
export function Register() {
  const { call, signedIn, t, language } = useSession()
  const [step, setStep] = useState<Step>(0)
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [nationalId, setNationalId] = useState('')
  const [error, setError] = useState<{ step: Step; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const filled = [
    username !== '' && email !== '' && phone !== '',
    checkPassword(password).strength !== 'invalid',
    nationalId !== '',
  ]

  const go = (to: Step, problem: string | null = null) => move(to > step ? 'forward' : 'back', () => {
    setStep(to)
    setError(problem === null ? null : { step: to, text: problem })
  })

  async function create() {
    setBusy(true)
    setError(null)
    const created = await call('register', { username, email, phone, password, national_id: nationalId, language })
    if (!created.ok) {
      setBusy(false)
      const at = STEP_OF[created.error] ?? step
      const text = errorText(created, t)
      if (at === step) setError({ step, text })
      else go(at, text)
      return
    }
    // The new account signs in at once with what was just typed.
    const result = await call<{ account: Account }>('login', { login: username, password })
    setBusy(false)
    if (result.ok) signedIn(result.data.account)
    else setError({ step, text: errorText(result, t) })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!filled[step] || busy) return
    if (step === 2) void create()
    else go((step + 1) as Step)
  }

  return (
    <section className="gate-screen">
      <p className="eyebrow">{t.newAccount}</p>
      <Steps label={t.newAccount} steps={t.registerSteps} current={step} reached={(index) => index < step} />
      <ViewTransition key={step} enter="vt-route-in" exit="vt-route-out" default="none">
        <form className="gate-step" onSubmit={submit} noValidate>
          <h1 className="flow__title">{t.registerTitles[step]}</h1>
          {t.registerLines[step] !== '' && <p className="lead flow__line">{t.registerLines[step]}</p>}
          <div className="gate-form">
            {step === 0 && (
              <>
                <Field label={t.username} value={username} onChange={setUsername} autoComplete="username" autoFocus
                  info={<InfoTip label={t.usernameAbout.label}><p className="popover__text">{t.usernameAbout.text}</p></InfoTip>} />
                <Field label={t.email} type="email" value={email} onChange={setEmail} autoComplete="email" dir="ltr" />
                <Field label={t.phone} type="tel" value={phone} onChange={setPhone} autoComplete="tel" dir="ltr" inputMode="tel"
                  info={<InfoTip label={t.phoneAbout.label}><p className="popover__text">{t.phoneAbout.text}</p></InfoTip>} />
              </>
            )}
            {step === 1 && (
              <PasswordField label={t.password} value={password} onChange={setPassword} autoComplete="new-password" meter autoFocus />
            )}
            {step === 2 && (
              <Field label={t.nationalId} value={nationalId} onChange={setNationalId} autoComplete="off" dir="ltr" inputMode="numeric"
                autoFocus info={<InfoTip label={t.nationalIdAbout.label}><p className="popover__text">{t.nationalIdAbout.text}</p></InfoTip>} />
            )}
            <AnimatePresence initial={false}>
              {error !== null && error.step === step && (
                <Arriving key={error.text}>
                  <Notice tone="alert" role="alert" still>{error.text}</Notice>
                </Arriving>
              )}
            </AnimatePresence>
          </div>
          <div className="flow__actions">
            <button type="submit" className="primary" disabled={!filled[step] || busy}>
              {step < 2 ? t.next : busy ? t.creatingAccount : t.createAccount}
            </button>
            {step === 0 ? (
              <Link className="button quiet" to="/sign-in">{t.haveAccount}</Link>
            ) : (
              <button type="button" className="quiet" disabled={busy} onClick={() => go((step - 1) as Step)}>{t.back}</button>
            )}
          </div>
        </form>
      </ViewTransition>
    </section>
  )
}
