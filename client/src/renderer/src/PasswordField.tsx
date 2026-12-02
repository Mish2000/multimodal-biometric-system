import { AnimatePresence, motion } from 'motion/react'
import { useId, useState } from 'react'
import { checkPassword, STRENGTHS } from '../../shared/password'
import { DrawnCheck } from './motion/parts'
import { D, tween } from './motion/time'
import { useSession } from './session'
import type { Texts } from './texts'
import { Icon } from './ui/Icon'

// A password input with the eye that shows or hides what is typed (H30), as large products offer it. The
// eye sits at the end of the line in either direction; the password itself is always typed left to right.
export function RevealInput({
  id,
  value,
  onChange,
  autoComplete,
  label,
  placeholder,
  describedBy,
  autoFocus,
}: {
  id?: string | undefined
  value: string
  onChange(value: string): void
  autoComplete?: string | undefined
  label?: string | undefined
  placeholder?: string | undefined
  describedBy?: string | undefined
  autoFocus?: boolean | undefined
}) {
  const { t } = useSession()
  const own = useId()
  const inputId = id ?? own
  const [shown, setShown] = useState(false)
  return (
    <div className="reveal">
      <input
        id={inputId}
        type={shown ? 'text' : 'password'}
        value={value}
        dir="ltr"
        autoComplete={autoComplete}
        autoCapitalize="off"
        spellCheck={false}
        aria-label={label}
        aria-describedby={describedBy}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
      />
      <button
        type="button"
        className="eye"
        aria-label={shown ? t.hidePassword : t.showPassword}
        aria-controls={inputId}
        title={shown ? t.hidePassword : t.showPassword}
        onClick={() => setShown(!shown)}
      >
        <Icon name={shown ? 'eye-off' : 'eye'} />
      </button>
    </div>
  )
}

interface PasswordFieldProps {
  label: string
  value: string
  onChange(value: string): void
  autoComplete: string
  hint?: string | undefined
  // A new password shows the strength meter and the rules under it (H30).
  meter?: boolean
  autoFocus?: boolean
}

export function PasswordField({ label, value, onChange, autoComplete, hint, meter = false, autoFocus }: PasswordFieldProps) {
  const id = useId()
  // The field is in use while the focus is anywhere in it, its eye included (Light Table 3: the rules show meanwhile).
  const [inUse, setInUse] = useState(false)
  const described = meter ? `${id}-strength` : hint ? `${id}-hint` : undefined
  return (
    <div className="field" onFocus={() => setInUse(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setInUse(false)
      }}>
      <label htmlFor={id}>{label}</label>
      <RevealInput id={id} value={value} onChange={onChange} autoComplete={autoComplete} describedBy={described} autoFocus={autoFocus} />
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {meter && <PasswordStrength id={`${id}-strength`} password={value} inUse={inUse} />}
    </div>
  )
}

// The meter's four levels, as the supervisor set them: invalid, weak, medium, strong (H30). Its four segments fill with
// every character typed, and the level's word stands beside them. In Light Table 3 (flow 6, 2026-12-02) the three
// required rules and the two optional ones show while the field is in use, each drawing its check once it is met, and
// fold away once the field is left with the required ones met; a required rule still missing stays, in alert (H22).
export function PasswordStrength({ id, password, inUse = false }: { id: string; password: string; inUse?: boolean }) {
  const { t } = useSession()
  const check = checkPassword(password)
  const typed = password !== ''
  const open = inUse || (typed && check.strength === 'invalid')
  const rules: Array<[keyof Texts['rules'], boolean, boolean]> = [
    ['length', check.length, true],
    ['uppercase', check.uppercase, true],
    ['digit', check.digit, true],
    ['lowercase', check.lowercase, false],
    ['special', check.special, false],
  ]
  return (
    <div className="strength" id={id}>
      <div className={typed ? `meter ${check.strength}` : 'meter'} data-level={typed ? STRENGTHS.indexOf(check.strength) + 1 : 0}>
        <div className="bars" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
        <p role="status">
          {typed && (
            <>
              <span className="visually-hidden">{t.strengthLabel}: </span>
              <strong>{t.strengths[check.strength]}</strong>
            </>
          )}
        </p>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.ul key="rules" className="rules" initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1, transition: tween(D.enter) }} exit={{ height: 0, opacity: 0, transition: tween(D.exit) }}>
            {rules.map(([rule, met, required]) => (
              <li key={rule} className={met ? 'met' : typed && required ? 'missing' : 'open'}>
                {met ? <DrawnCheck /> : <Icon name="ring" />}
                {t.rules[rule]}
                <span className="visually-hidden">, {met ? t.ruleMet : t.ruleMissing}</span>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  )
}
