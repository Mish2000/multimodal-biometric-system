// The frame of the screens before sign-in (Light Table 3, flow 6, 2026-12-02): a top line as the bar after sign-in has
// one (the system's name at its start, the language at its end, H31), and a column beside a stage whose glass plate holds
// the system's mark. A change between these screens moves the column alone, forward or back as frame/route.ts gives it,
// while the line and the stage stay where they are. Signing in takes the mark from the stage into the bar, beside the
// name, which makes room for it (App's gate); signing out brings it back.
//
// H67: while the client starts the local server the column says so and the mark turns on its plate; a start that
// failed says why, with a new start. Once the server answers, the column moves on to the screen asked for and the mark
// comes to rest where it began.
import { ViewTransition } from 'react'
import { Outlet, useLocation } from 'react-router'
import { LanguageSwitch } from '../LanguageSwitch'
import { useSession } from '../session'
import { Mark, MARK, useMarkDraws } from './Mark'
import { areaOf } from './route'
import { holding, useServer } from './server'
import { ServerPanel } from './ServerPanel'

export function GateFrame() {
  const { t } = useSession()
  const location = useLocation()
  const area = areaOf(location.pathname)
  const draws = useMarkDraws()
  const server = useServer()
  const held = holding(server)
  const column = server === null ? 'server' : held === null ? area.key : `server-${held.phase}`
  return (
    <div className="shell">
      <header className="top top--gate" style={{ viewTransitionName: 'app-bar' }}>
        <span className="brand">
          <strong className="brand__name">{t.appName}</strong>
        </span>
        <LanguageSwitch />
      </header>
      <main className="page">
        <div className="gate-page">
          <ViewTransition key={column} enter="vt-route-in" exit="vt-route-out" default="none">
            <div className="route gate-page__column">
              {server === null ? null : held === null ? <Outlet /> : <ServerPanel state={held} />}
            </div>
          </ViewTransition>
          <div className="gate-page__stage" aria-hidden="true">
            <div className="gate-plate">
              <ViewTransition name={MARK} share="vt-mark" default="none">
                <span className="mark-box mark-box--stage"><Mark drawing={draws} waiting={held?.phase === 'starting'} /></span>
              </ViewTransition>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
