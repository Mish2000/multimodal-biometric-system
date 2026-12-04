// H67: the local server as the main process starts it, for the screens before sign-in. While it starts they say so,
// when that failed they say why with a new start, and once it answers they show the screen asked for. A start that ends
// moves the column on as a change of screen does (frame/route.ts); the first answer, at the client's opening, is drawn
// at once. The last state is kept, so the gate that returns at sign-out shows its screen without asking first.
import { useLayoutEffect, useState } from 'react'
import type { ServerState } from '../../../shared/bridge'
import { move } from '../fingerprint/flow'

let last: ServerState | null = null

const same = (a: ServerState, b: ServerState) => a.phase === b.phase && a.failure === b.failure

export function useServer(): ServerState | null {
  const [state, setState] = useState<ServerState | null>(last)
  // Asked for as the gate is placed, so the opening never shows the sign-in before it is known (frame/route.ts).
  useLayoutEffect(() => {
    let live = true
    const apply = (next: ServerState | null) => {
      if (next === null) return
      const before = last
      last = next
      if (!live) return
      if (before === null || same(before, next)) setState(next)
      else move(next.phase === 'ready' ? 'forward' : 'side', () => setState(next))
    }
    const stop = window.mbs.onServer(apply)
    void window.mbs.server().then(apply)
    return () => {
      live = false
      stop()
    }
  }, [])
  return state
}

// The state the column must hold back for: a start the client runs, or one that failed. A server the client does not
// manage (MBS_SERVER_URL) never holds it back; the sign-in then asks the server itself.
export function holding(state: ServerState | null): ServerState | null {
  return state !== null && state.managed && state.phase !== 'ready' ? state : null
}
