// A change in the administration area asks for the administrator's own password again (H12): a small popover of glass
// grows out of the control that asks for it, holds the field and the two actions, and keeps a refusal under the field.
// An account's status (H12) and deleting attempts (H65) share it. It is placed while open, inside an AnimatePresence
// of its owner, which also closes it on a press outside (useDismiss).
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { IconButton, useFloating } from '../motion/parts'
import { D, tween } from '../motion/time'
import { PasswordField } from '../PasswordField'
import { useSession } from '../session'
import { Icon } from '../ui/Icon'

export function PasswordPop({ id, anchor, side = 'start', label, title, text, confirm, busyText, tone = 'danger', closeLabel, onConfirm, onClose }: {
  id: string
  anchor: RefObject<HTMLElement | null>
  side?: 'start' | 'end'
  label: string // the dialog's name for screen readers
  title: ReactNode
  text: ReactNode
  confirm: string
  busyText: string
  tone?: 'danger' | 'primary'
  closeLabel: string
  // Resolves to the refusal to show under the field, or null once the change is made (the owner then closes it).
  onConfirm(password: string): Promise<string | null>
  onClose(): void
}) {
  const { t } = useSession()
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const pop = useFloating<HTMLFormElement>(true, anchor, side)

  // The password's field holds the focus while the popover is open, and again after a refusal.
  useEffect(() => {
    pop.current?.querySelector('input')?.focus({ preventScroll: true })
  }, [problem, pop])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setProblem(null)
    const refused = await onConfirm(password)
    setBusy(false)
    setPassword('')
    if (refused !== null) setProblem(refused)
  }

  return (
    <motion.form
      ref={pop}
      id={id}
      role="dialog"
      aria-label={label}
      className="pop pop--floating glass"
      onSubmit={submit}
      noValidate
      initial={{ opacity: 0, scale: 0.96, y: -4 }}
      animate={{ opacity: 1, scale: 1, y: 0, transition: tween(D.menuIn) }}
      exit={{ opacity: 0, scale: 0.98, transition: tween(D.menuOut) }}
    >
      <div className="pop__top">
        <p className="pop__title"><span>{title}</span></p>
        <IconButton icon="close" label={closeLabel} onClick={onClose} tip={false} />
      </div>
      <p className="pop__text">{text}</p>
      <PasswordField label={t.confirmPassword} value={password} onChange={setPassword} autoComplete="current-password" />
      <Problem text={problem} />
      <div className="pop__actions">
        <button type="button" className="quiet small" onClick={onClose}>{t.cancel}</button>
        <button type="submit" className={`${tone} small`} disabled={!password || busy}>
          {busy ? busyText : confirm}
        </button>
      </div>
    </motion.form>
  )
}

// A refusal inside a popover: it arrives under the field it is about, and the actions make room for it.
export function Problem({ text }: { text: string | null }) {
  return (
    <AnimatePresence initial={false}>
      {text !== null && (
        <motion.p key={text} className="inline-problem" role="alert" initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0, transition: tween(D.enter) }} exit={{ opacity: 0, transition: tween(D.exit) }}>
          <Icon name="alert" />
          {text}
        </motion.p>
      )}
    </AnimatePresence>
  )
}
