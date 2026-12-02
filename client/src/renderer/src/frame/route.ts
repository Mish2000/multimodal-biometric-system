// Light Table 3 (H22, 2026-11-29): where each screen stands. A change of screen moves forward when it goes deeper or
// later in the order (the home, then a modality, then the settings; the administration area, then the settings; the
// sign-in, then the registration or the password's recovery) and back when it returns; two screens at the same depth
// cross-fade. The direction is set on the document while React commits the change, before the browser starts the view
// transition, for its CSS to read. Signing in and out is its own change (App's gate).
//
// A screen's data: React runs a new screen's passive effects (useEffect) only once its view transition has finished,
// about 0.4 s after the press, so a request started there kept "Loading…" on screen through the whole change. The
// screens therefore ask for their data in useLayoutEffect, which runs as the screen is placed in the page: the request
// goes out at once and its answer usually arrives while the screen is still moving in (measured on 2026-11-29: the
// home's cards shown after about 30 ms instead of about 410).
import { useLayoutEffect, useRef } from 'react'

export interface Area {
  key: string // one view transition per area: the administration area's tabs change inside it (aimTabs)
  rank: number
}

const MODALITIES = ['/fingerprint', '/face', '/voice', '/fusion']
const BEFORE_SIGN_IN = ['/register', '/forgot-password', '/reset-password']

export function areaOf(pathname: string): Area {
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return { key: 'admin', rank: 0 }
  if (pathname === '/') return { key: 'home', rank: 0 }
  if (MODALITIES.includes(pathname)) return { key: pathname, rank: 1 }
  if (pathname === '/settings') return { key: 'settings', rank: 2 }
  if (pathname === '/sign-in') return { key: 'sign-in', rank: 0 }
  if (BEFORE_SIGN_IN.includes(pathname)) return { key: pathname, rank: 1 }
  // The one-time password's replacement comes before anything else: once replaced, the landing arrives from ahead.
  if (pathname === '/password') return { key: pathname, rank: -1 }
  return { key: pathname, rank: 0 }
}

// The bar's item that holds the screen: the home holds the modalities' screens, as the administration area holds its
// tabs.
export function heldBy(pathname: string): 'home' | 'admin' | 'settings' | null {
  const { key } = areaOf(pathname)
  if (key === 'admin' || key === 'settings' || key === 'home') return key
  return MODALITIES.includes(key) ? 'home' : null
}

export type Direction = 'forward' | 'back' | 'side'

export function directionOf(from: Area, to: Area): Direction {
  return to.rank > from.rank ? 'forward' : to.rank < from.rank ? 'back' : 'side'
}

export function useRouteDirection(area: Area): void {
  const seen = useRef(area)
  useLayoutEffect(() => {
    const before = seen.current
    seen.current = area
    if (before.key === area.key) return
    document.documentElement.dataset.route = directionOf(before, area)
  }, [area])
}
