import { useEffect, useEffectEvent, ViewTransition, type ReactElement, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import type { Account, OpenedLink } from '../../shared/bridge'
import { ErrorBoundary } from './ErrorBoundary'
import { areaOf, useRouteDirection } from './frame/route'
import { Layout } from './Layout'
import { AdminAccounts } from './admin/Accounts'
import { AdminAudit } from './admin/Audit'
import { AttemptHistory } from './admin/History'
import { Reports } from './admin/Reports'
import { Admin } from './pages/Admin'
import { ChangePassword } from './pages/ChangePassword'
import { Face } from './pages/Face'
import { Voice } from './pages/Voice'
import { Fingerprint } from './pages/Fingerprint'
import { Fusion } from './pages/Fusion'
import { ForgotPassword } from './pages/ForgotPassword'
import { Home } from './pages/Home'
import { Register } from './pages/Register'
import { ResetPassword } from './pages/ResetPassword'
import { Settings } from './pages/Settings'
import { SignIn } from './pages/SignIn'
import { landing, useSession } from './session'

// The navigation of the system (docs/specification.md, section 6): sign-in, registration and password
// recovery before an account is signed in (H32); then the home screen for users, the administration area for
// administrators, and the settings, where the password is changed too (H28). An account with a one-time
// password goes nowhere but its own replacement screen until it is replaced (H12). A reset link opens its
// screen whoever is signed in. The server checks every request again, whatever the page shows.
// In Light Table 3 (H22, 2026-11-29) signing in and out is one view transition, the gate: the screen before steps back
// and the frame arrives, or the other way round (session.tsx changes the account and the screen together); the screens
// before sign-in change as the frame's screens do, each a view transition of its own.
export function App() {
  const { account, ready, t } = useSession()
  const location = useLocation()
  useOpenedLinks()
  useRouteDirection(areaOf(location.pathname))
  if (!ready) return <p className="aside centered">{t.loading}</p>
  const home = landing(account)

  // An account sees a screen only when its role fits and its one-time password is gone.
  const only = (role: Account['role'] | 'any', screen: ReactElement): ReactElement => {
    if (account === null) return <Navigate to="/sign-in" replace />
    if (account.must_change_password || (role !== 'any' && account.role !== role)) return <Navigate to={home} replace />
    return screen
  }
  const signedOut = (screen: ReactElement): ReactElement => (account ? <Navigate to={home} replace /> : screen)

  return (
    <>
      <ErrorBoundary resetKey={location.key}>
        <ViewTransition key={account === null ? 'out' : 'in'} enter="vt-gate-in" exit="vt-gate-out" default="none">
          <div className="gate">
            <Routes>
              <Route path="/sign-in" element={signedOut(<Screen key="sign-in"><SignIn /></Screen>)} />
              <Route path="/register" element={signedOut(<Screen key="register"><Register /></Screen>)} />
              <Route path="/forgot-password" element={signedOut(<Screen key="forgot-password"><ForgotPassword /></Screen>)} />
              {/* Each opened link checks its own token, so a newer link starts the screen afresh. */}
              <Route path="/reset-password" element={<Screen key="reset-password"><ResetPassword key={location.key} /></Screen>} />
              <Route element={account ? <Layout /> : <Navigate to="/sign-in" replace />}>
                <Route path="/" element={only('user', <Home />)} />
                <Route path="/fingerprint" element={only('user', <Fingerprint />)} />
                <Route path="/face" element={only('user', <Face />)} />
                <Route path="/voice" element={only('user', <Voice />)} />
                <Route path="/fusion" element={only('user', <Fusion />)} />
                <Route path="/admin" element={only('admin', <Admin />)}>
                  <Route index element={<AdminAccounts />} />
                  <Route path="history" element={<AttemptHistory />} />
                  <Route path="reports" element={<Reports />} />
                  <Route path="audit" element={<AdminAudit />} />
                </Route>
                <Route path="/settings" element={only('any', <Settings />)} />
                <Route path="/password" element={account?.must_change_password ? <ChangePassword /> : <Navigate to={home} replace />} />
              </Route>
              <Route path="*" element={<Navigate to={home} replace />} />
            </Routes>
          </div>
        </ViewTransition>
      </ErrorBoundary>
      {/* The page's lower edge fades while more of the page waits below it (the scroll rule): a layer of its own, so a
          change of screen moves under it and the screens before sign-in have it too. */}
      <div className="page-edge" aria-hidden="true" />
    </>
  )
}

// A screen before sign-in: it leaves and arrives as the frame's screens do (frame/route.ts gives the direction).
function Screen({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="vt-route-in" exit="vt-route-out" default="none">
      <div className="route">{children}</div>
    </ViewTransition>
  )
}

// A link that opened the client (H32), when the page starts or while it runs: its screen opens, in the
// language of the message it came in.
function useOpenedLinks(): void {
  const navigate = useNavigate()
  const { chooseLanguage } = useSession()
  const open = useEffectEvent((link: OpenedLink) => {
    if (link.language !== null) chooseLanguage(link.language, false)
    navigate('/reset-password')
  })

  useEffect(() => {
    const take = () => {
      void window.mbs.takeLink().then((link) => {
        if (link !== null) open(link)
      })
    }
    take()
    return window.mbs.onLink(take)
  }, [])
}
