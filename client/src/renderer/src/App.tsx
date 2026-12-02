import { useEffect, useEffectEvent, ViewTransition, type ReactElement } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import type { Account, OpenedLink } from '../../shared/bridge'
import { ErrorBoundary } from './ErrorBoundary'
import { GateFrame } from './frame/GateFrame'
import { areaOf, useRouteDirection } from './frame/route'
import { Waiting } from './motion/parts'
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
// and the frame arrives, or the other way round (session.tsx changes the account and the screen together). Since flow 6
// (2026-12-02) the screens before sign-in stand in a frame of their own (frame/GateFrame.tsx), whose column alone moves
// between them, and whose mark flies into the bar as the account signs in. Until the session is known the window stays
// empty, and says it is loading only after a moment.
export function App() {
  const { account, ready, t } = useSession()
  const location = useLocation()
  useOpenedLinks()
  useRouteDirection(areaOf(location.pathname))
  if (!ready) return <div className="starting"><Waiting text={t.loading} /></div>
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
              <Route element={<GateFrame />}>
                <Route path="/sign-in" element={signedOut(<SignIn />)} />
                <Route path="/register" element={signedOut(<Register />)} />
                <Route path="/forgot-password" element={signedOut(<ForgotPassword />)} />
                {/* Each opened link checks its own token, so a newer link starts the screen afresh. */}
                <Route path="/reset-password" element={<ResetPassword key={location.key} />} />
              </Route>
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
