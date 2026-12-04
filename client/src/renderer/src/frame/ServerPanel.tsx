// H67: the column of the screens before sign-in while the client starts the local server, and when that failed. One
// headline and one line say what happens; a failure offers a new start as the screen's one pill, and keeps the technical
// part (the command that sets the system up, the port, the server's last lines and its log) behind the details control.
import type { ServerState } from '../../../shared/bridge'
import { InfoTip } from '../motion/parts'
import { useSession } from '../session'

export function ServerPanel({ state }: { state: ServerState }) {
  const { t } = useSession()
  const s = t.serverStart
  if (state.phase === 'starting') {
    return (
      <section className="gate-screen" aria-busy="true">
        <h1 className="flow__title">{s.startingTitle}</h1>
        <p className="lead flow__line" role="status">{s.startingText}</p>
      </section>
    )
  }
  const failure = state.failure ?? 'exited'
  const line = failure === 'port_taken' ? s.port_taken(state.port ?? 55433) : s[failure]
  return (
    <section className="gate-screen" data-testid="server-failed">
      <h1 className="flow__title">{failure === 'stopped' ? s.stoppedTitle : s.failedTitle}</h1>
      <p className="lead flow__line" role="alert">{line}</p>
      <div className="flow__actions server-actions">
        <button type="button" className="primary" autoFocus onClick={() => window.mbs.startServer()}>{s.retry}</button>
        <InfoTip label={s.details} className="server-details" floating>
          {failure === 'not_set_up' && <p>{s.setUp} <code>python -m mbs setup</code></p>}
          {failure === 'port_taken' && <p>{s.freePort}</p>}
          {state.lines !== undefined && state.lines.length > 0 && (
            <>
              <p className="server-details__name">{s.lines}</p>
              <pre className="server-details__lines" dir="ltr">{state.lines.slice(-8).join('\n')}</pre>
            </>
          )}
          {state.log !== undefined && (
            <>
              <p className="server-details__name">{s.log}</p>
              <p className="server-details__log" dir="ltr"><code>{state.log}</code></p>
            </>
          )}
        </InfoTip>
      </div>
    </section>
  )
}
