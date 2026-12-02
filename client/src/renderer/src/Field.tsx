import { useId, type HTMLInputTypeAttribute, type ReactNode } from 'react'

interface FieldProps {
  label: string
  value: string
  onChange(value: string): void
  type?: HTMLInputTypeAttribute
  autoComplete?: string
  dir?: 'ltr' | 'rtl' | 'auto'
  inputMode?: 'text' | 'numeric' | 'email' | 'tel'
  hint?: string
  /** Details on demand beside the label (Light Table 3): an info control with its popover. */
  info?: ReactNode
  autoFocus?: boolean
}

// A labelled text field; passwords use PasswordField, which adds the eye (H30).
export function Field({ label, value, onChange, type = 'text', autoComplete, dir = 'auto', inputMode, hint, info, autoFocus }: FieldProps) {
  const id = useId()
  const name = <label htmlFor={id}>{label}</label>
  return (
    <div className="field">
      {info === undefined ? name : <div className="field__label">{name}{info}</div>}
      <input
        id={id}
        type={type}
        value={value}
        dir={dir}
        autoComplete={autoComplete}
        inputMode={inputMode}
        spellCheck={false}
        autoFocus={autoFocus}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </div>
  )
}
