import { useNavigate } from 'react-router'
import { move } from '../fingerprint/flow'
import { PasswordForm } from '../PasswordForm'
import { landing, useSession } from '../session'

// The one-time password's replacement (H12): an account created with one goes nowhere else until it is replaced. In
// Light Table 3 (flow 6, 2026-12-02) it is one quiet column; once the new password is saved the screen moves forward to
// the account's landing, and the bar's places arrive. Every other change of password is made in the settings (H28).
export function ChangePassword() {
  const { update, t } = useSession()
  const navigate = useNavigate()

  return (
    <section className="solo">
      <p className="eyebrow">{t.oneTime.eyebrow}</p>
      <h1 className="flow__title">{t.oneTime.title}</h1>
      <p className="lead flow__line">{t.oneTime.lead}</p>
      <PasswordForm oneTime submitLabel={t.oneTime.save} onChanged={(next) => move('forward', () => {
        update(next)
        navigate(landing(next), { replace: true })
      })} />
    </section>
  )
}
