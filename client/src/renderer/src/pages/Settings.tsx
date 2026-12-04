import { AnimatePresence } from 'motion/react'
import { useEffect, useState, ViewTransition, type FormEvent } from 'react'
import { LANGUAGES, type Account, type Language, type Theme } from '../../../shared/bridge'
import { move } from '../fingerprint/flow'
import { changeWholeWindow, schemeSettles } from '../frame/wholeWindow'
import { Arriving, InfoTip, Toast } from '../motion/parts'
import { D, ms } from '../motion/time'
import { Problem } from '../admin/PasswordPop'
import { PasswordField } from '../PasswordField'
import { PasswordForm } from '../PasswordForm'
import { useSession } from '../session'
import { errorText, TEXTS } from '../texts'
import { Notice } from '../ui/Notice'
import { Segmented, type Origin } from '../ui/Segmented'

const THEME_CHOICES: Theme[] = ['light', 'dark', 'system']

// The account's settings: the theme (H24), the language (H31), the password (H28) and, for a user, deleting the account
// (H66). In Light Table 3 (flow 6, 2026-12-02) they fit the smallest window without scrolling: a row each, a segmented
// control for each choice, and the password's change and the account's deletion on screens of their own, which move
// forward from here and back. A new theme spreads in a circle from the option chosen; a new language changes the words
// in place (frame/wholeWindow.ts).
export function Settings() {
  const { account, update, t } = useSession()
  const [view, setView] = useState<'settings' | 'password' | 'delete'>('settings')
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null)
  useEffect(() => {
    if (toast === null) return
    const timer = window.setTimeout(() => setToast(null), ms(D.toastStay))
    return () => window.clearTimeout(timer)
  }, [toast])
  if (account === null) return null

  const back = (also?: () => void) => move('back', () => {
    also?.()
    setView('settings')
  })

  return (
    <div className="settings-screen">
      <ViewTransition key={view} enter="vt-route-in" exit="vt-route-out" default="none">
        <div className="view">
          {view === 'settings' ? (
            <SettingsRows account={account} onPassword={() => move('forward', () => setView('password'))}
              onDelete={() => move('forward', () => setView('delete'))} />
          ) : view === 'delete' ? (
            <section className="solo">
              <p className="eyebrow">{t.settings}</p>
              <h1 className="flow__title">{t.deleteAccountTitle}</h1>
              <p className="lead flow__line">{t.deleteAccountLead}</p>
              <DeleteOwnAccount onCancel={() => back()} />
            </section>
          ) : (
            <section className="solo">
              <p className="eyebrow">{t.settings}</p>
              <h1 className="flow__title">{t.changePasswordTitle}</h1>
              <p className="lead flow__line">{t.changePasswordLead}</p>
              <PasswordForm oneTime={false} submitLabel={t.changePassword} onCancel={() => back()}
                onChanged={(next) => back(() => {
                  update(next)
                  setToast({ id: Date.now(), text: t.passwordChanged })
                })} />
            </section>
          )}
        </div>
      </ViewTransition>
      <AnimatePresence>{toast !== null && <Toast key={toast.id} text={toast.text} />}</AnimatePresence>
    </div>
  )
}

function SettingsRows({ account, onPassword, onDelete }: { account: Account; onPassword(): void; onDelete(): void }) {
  const { call, update, t } = useSession()
  const [error, setError] = useState('')
  // The option pressed shows at once; the account follows once the server has saved it.
  const [theme, setTheme] = useState<Theme | null>(null)
  const [language, setLanguage] = useState<Language | null>(null)

  async function chooseTheme(next: Theme, origin: Origin) {
    if (next === account.theme) return
    setError('')
    setTheme(next)
    const result = await call('changeTheme', { theme: next })
    if (!result.ok) {
      setTheme(null)
      setError(errorText(result, t))
      return
    }
    changeWholeWindow('theme', () => {
      update({ ...account, theme: next })
      setTheme(null)
      window.mbs.setTheme(next)
    }, origin, () => schemeSettles(next))
  }

  async function chooseLanguage(next: Language, origin: Origin) {
    if (next === account.language) return
    setError('')
    setLanguage(next)
    const result = await call('changeLanguage', { language: next })
    if (!result.ok) {
      setLanguage(null)
      setError(errorText(result, t))
      return
    }
    changeWholeWindow('language', () => {
      update({ ...account, language: next })
      setLanguage(null)
    }, origin)
  }

  return (
    <section className="settings">
      <div className="settings__head">
        <p className="eyebrow">{t.settings}</p>
        <h1 className="flow__title"><bdi>{account.username}</bdi></h1>
        <p className="lead flow__line">{t.settingsLine}</p>
      </div>
      <div className="settings__rows">
        <div className="settings__row">
          <div className="settings__name">
            <h2 id="setting-look">{t.appearance}</h2>
            <InfoTip label={t.appearanceAbout.label}><p className="popover__text">{t.appearanceAbout.text}</p></InfoTip>
          </div>
          <Segmented label={t.appearance} value={theme ?? account.theme} onChange={(next: Theme, origin) => void chooseTheme(next, origin)}
            options={THEME_CHOICES.map((choice) => ({ value: choice, label: t.themes[choice] }))} />
        </div>
        <div className="settings__row">
          <div className="settings__name"><h2 id="setting-language">{t.language}</h2></div>
          <Segmented label={t.language} value={language ?? account.language}
            onChange={(next: Language, origin) => void chooseLanguage(next, origin)}
            options={LANGUAGES.map((choice) => ({ value: choice, label: TEXTS[choice].languageName, lang: choice }))} />
        </div>
        <div className="settings__row">
          <div className="settings__name"><h2 id="setting-password">{t.password}</h2></div>
          <button type="button" className="small" onClick={onPassword}>{t.changePassword}</button>
        </div>
        {account.role === 'user' && (
          <div className="settings__row">
            <div className="settings__name"><h2 id="setting-account">{t.accountRow}</h2></div>
            <button type="button" className="small quiet settings__delete" onClick={onDelete}>{t.deleteAccount}</button>
          </div>
        )}
      </div>
      <AnimatePresence initial={false}>
        {error !== '' && (
          <Arriving key={error}>
            <Notice tone="alert" role="alert" still>{error}</Notice>
          </Arriving>
        )}
      </AnimatePresence>
    </section>
  )
}

// H66: the account's own deletion asks for its password. Once the server has deleted it, with its sessions, the window
// goes back to sign-in, which says so; a refusal stays under the field.
function DeleteOwnAccount({ onCancel }: { onCancel(): void }) {
  const { call, accountDeleted, t } = useSession()
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setProblem(null)
    const result = await call('deleteOwnAccount', { password })
    if (result.ok) {
      await accountDeleted()
      return
    }
    setBusy(false)
    setPassword('')
    setProblem(errorText(result, t))
  }

  return (
    <form className="password-form delete-account" onSubmit={submit} noValidate>
      <PasswordField label={t.confirmPassword} value={password} onChange={setPassword} autoComplete="current-password" autoFocus />
      <Problem text={problem} />
      <div className="flow__actions">
        <button type="submit" className="danger" disabled={busy || !password}>{busy ? t.deleting : t.deleteAccountConfirm}</button>
        <button type="button" className="quiet" onClick={onCancel}>{t.cancel}</button>
      </div>
    </form>
  )
}
