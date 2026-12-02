import { AnimatePresence } from 'motion/react'
import { useState, type FormEvent } from 'react'
import type { Account } from '../../shared/bridge'
import { Arriving } from './motion/parts'
import { PasswordField } from './PasswordField'
import { useSession } from './session'
import { errorText } from './texts'
import { Notice } from './ui/Notice'

// The password's replacement, shared by the settings' own screen for it (H28) and the one-time password's (H12), with
// the strength meter on the new password (H30). The server signs the account's other sessions out when its password
// changes; the screen that holds the form says so once it is done (Light Table 3, flow 6, 2026-12-02).
export function PasswordForm({ oneTime, onChanged, submitLabel, onCancel }: {
  oneTime: boolean
  onChanged: (account: Account) => void
  submitLabel: string
  onCancel?: () => void
}) {
  const { call, t } = useSession()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (next !== repeat) {
      setError(t.passwordsDiffer)
      return
    }
    setBusy(true)
    setError('')
    const changed = await call('changePassword', { current, new: next })
    if (!changed.ok) {
      setBusy(false)
      setError(errorText(changed, t))
      return
    }
    const me = await call<{ account: Account }>('me')
    setBusy(false)
    if (me.ok) onChanged(me.data.account)
  }

  return (
    <form className="password-form" onSubmit={submit} noValidate>
      <PasswordField label={oneTime ? t.oneTimePassword : t.currentPassword} value={current} onChange={setCurrent}
        autoComplete="current-password" autoFocus />
      <PasswordField label={t.newPassword} value={next} onChange={setNext} autoComplete="new-password" meter />
      <PasswordField label={t.repeatPassword} value={repeat} onChange={setRepeat} autoComplete="new-password" />
      <AnimatePresence initial={false}>
        {error !== '' && (
          <Arriving key={error}>
            <Notice tone="alert" role="alert" still>{error}</Notice>
          </Arriving>
        )}
      </AnimatePresence>
      <div className="flow__actions">
        <button type="submit" className="primary" disabled={busy || !current || !next || !repeat}>
          {busy ? t.saving : submitLabel}
        </button>
        {onCancel !== undefined && (
          <button type="button" className="quiet" onClick={onCancel}>{t.cancel}</button>
        )}
      </div>
    </form>
  )
}
