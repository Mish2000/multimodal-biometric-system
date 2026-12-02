import { motion } from 'motion/react'
import { ViewTransition } from 'react'
import { Link, Outlet, useLocation } from 'react-router'
import { ErrorBoundary } from './ErrorBoundary'
import { AccountMenu } from './frame/AccountMenu'
import { Mark, MARK } from './frame/Mark'
import { areaOf, heldBy } from './frame/route'
import { spring } from './motion/time'
import { useSession } from './session'

// The frame of every screen after sign-in: where to go, who is signed in, and sign-out. A screen that fails
// leaves the frame in place. In Light Table 3 (H22, 2026-11-29) the bar's places are pills on one track, whose thumb
// slides to the screen's own; the account is a pill with its menu. The bar stays at the top and turns to glass once
// the page scrolls under it. A change of screen is one view transition: the bar stays where it is, the old screen
// leaves toward its own side and the new one arrives from its side (frame/route.ts, its direction set by App). Signing
// out takes the frame away as the gate's view transition (App, session.tsx). Since flow 6 (2026-12-02) the system's mark
// stands beside its name: it flies here from the stage of the screens before sign-in, and back there on sign-out.
export function Layout() {
  const { account, signOut, t } = useSession()
  const location = useLocation()
  const area = areaOf(location.pathname)
  if (account === null) return null

  const held = heldBy(location.pathname)
  const places = account.role === 'admin'
    ? [{ to: '/admin', label: t.administration, here: held === 'admin' }]
    : [{ to: '/', label: t.home, here: held === 'home' }]
  places.push({ to: '/settings', label: t.settings, here: held === 'settings' })

  return (
    <div className="shell">
      <header className="top" style={{ viewTransitionName: 'app-bar' }}>
        <span className="brand">
          <ViewTransition name={MARK} share="vt-mark" default="none">
            <span className="mark-box"><Mark /></span>
          </ViewTransition>
          <strong className="brand__name" style={{ viewTransitionName: 'brand-name' }}>{t.appName}</strong>
        </span>
        {!account.must_change_password && (
          <nav className="places" aria-label={t.mainNav}>
            {places.map((place) => (
              <Link key={place.to} to={place.to} className="places__item" aria-current={place.here ? 'page' : undefined}>
                {place.here && <motion.span className="places__thumb" layoutId="places-thumb" transition={spring('slide')} />}
                <span className="places__label">{place.label}</span>
              </Link>
            ))}
          </nav>
        )}
        <AccountMenu account={account} onSignOut={() => void signOut()} />
      </header>
      {/* The administration area keeps the page still and scrolls its lists inside their panels (H61). */}
      <main className={area.key === 'admin' ? 'page page--fill' : 'page'}>
        <ErrorBoundary resetKey={location.key}>
          <ViewTransition key={area.key} enter="vt-route-in" exit="vt-route-out" default="none">
            <div className="route">
              <Outlet />
            </div>
          </ViewTransition>
        </ErrorBoundary>
      </main>
    </div>
  )
}
