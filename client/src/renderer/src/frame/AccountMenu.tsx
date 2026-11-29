// Light Table 3 (H22, 2026-11-29): who is signed in, at the end of the bar. The account's pill opens a small menu of
// glass out of itself: the name and the role, and the sign-out. The arrow keys, Home and End move in the menu, Escape
// closes it and returns to the pill; a press outside closes it too.
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import type { Account } from '../../../shared/bridge'
import { useDismiss } from '../motion/parts'
import { D, tween } from '../motion/time'
import { useSession } from '../session'
import { Icon } from '../ui/Icon'

export function AccountMenu({ account, onSignOut }: { account: Account; onSignOut(): void }) {
  const { t } = useSession()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const id = useId()
  useDismiss(open, () => setOpen(false), box)

  // The menu opens on its first item.
  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [open])

  function close() {
    setOpen(false)
    pill.current?.focus()
  }

  function keys(event: KeyboardEvent<HTMLDivElement>) {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const at = items.indexOf(document.activeElement as HTMLElement)
    const move = (to: number) => {
      event.preventDefault()
      items[(to + items.length) % items.length]?.focus()
    }
    if (event.key === 'ArrowDown') move(at + 1)
    else if (event.key === 'ArrowUp') move(at - 1)
    else if (event.key === 'Home') move(0)
    else if (event.key === 'End') move(items.length - 1)
    else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (event.key === 'Tab') setOpen(false)
  }

  const initial = [...account.username][0]?.toLocaleUpperCase() ?? ''
  return (
    <div className="account" ref={box}>
      <button
        ref={pill}
        type="button"
        className="account__pill"
        aria-label={t.accountMenu(account.username)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        data-open={open ? '' : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        <span className="account__initial" aria-hidden="true">{initial}</span>
        <bdi className="account__name">{account.username}</bdi>
        <motion.span className="account__chevron" aria-hidden="true" animate={{ rotate: open ? 180 : 0 }} transition={tween(D.menuIn)}>
          <Icon name="chevron" />
        </motion.span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            ref={menu}
            id={id}
            role="menu"
            aria-label={t.accountMenuName}
            className="account__menu glass"
            onKeyDown={keys}
            initial={{ opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: tween(D.menuIn) }}
            exit={{ opacity: 0, scale: 0.98, y: -2, transition: tween(D.menuOut) }}
          >
            <div className="account__who">
              <span className="account__initial account__initial--large" aria-hidden="true">{initial}</span>
              <span className="account__lines">
                <bdi className="account__menu-name">{account.username}</bdi>
                <span className="account__role">{t.roles[account.role]}</span>
              </span>
            </div>
            <button type="button" role="menuitem" tabIndex={-1} className="account__item" onClick={() => {
              setOpen(false)
              onSignOut()
            }}>
              <Icon name="sign-out" className="icon--flip" />
              <span>{t.signOut}</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
