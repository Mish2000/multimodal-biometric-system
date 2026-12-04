// Who is signed in, as the page knows it, and the language of the screens (H31). The session itself (its
// token) is kept by the main process.
import { addTransitionType, createContext, startTransition, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import type { Account, ApiResult, Language, RouteName } from '../../shared/bridge'
import { markEntry } from './frame/firstEntry'
import { TEXTS, type Texts } from './texts'

interface SessionValue {
  account: Account | null
  ready: boolean
  notice: string
  language: Language
  t: Texts
  call<T = unknown>(route: RouteName, body?: unknown, id?: string): Promise<ApiResult<T>>
  signedIn(account: Account): void
  update(account: Account): void
  signOut(): Promise<void>
  // H66: the account was deleted on the server, its sessions with it: back to sign-in, saying so.
  accountDeleted(): Promise<void>
  // The language switch of the screens before sign-in; `chosenLanguage` is what the sign-in sends. A link's
  // language only shows the screens in it (`picked` false), so the account keeps its own at sign-in.
  chooseLanguage(language: Language, picked?: boolean): void
  chosenLanguage(): Language | undefined
}

const SessionContext = createContext<SessionValue | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const [account, setAccount] = useState<Account | null>(null)
  const [ready, setReady] = useState(false)
  const [notice, setNotice] = useState<'' | 'ended' | 'deleted'>('')
  // English until someone chooses otherwise (H31); after sign-out the screens stay in the last language.
  const [screenLanguage, setScreenLanguage] = useState<Language>('en')
  const picked = useRef(false)
  // The account as last committed: an answer that the session has ended signs out only a signed-in page.
  const current = useRef<Account | null>(null)
  useLayoutEffect(() => {
    current.current = account
  }, [account])

  const enter = useCallback((next: Account) => {
    markEntry() // the home's moment plays once per entry (frame/firstEntry.ts)
    picked.current = false
    setScreenLanguage(next.language)
    setAccount(next)
  }, [])

  // Every request goes through here: a session that ended on the server sends the window back to sign-in.
  const call = useCallback(async <T,>(route: RouteName, body?: unknown, id?: string): Promise<ApiResult<T>> => {
    const result = await window.mbs.call<T>(route, body, id)
    if (!result.ok && result.error === 'not_signed_in' && current.current !== null) {
      setNotice('ended')
      setAccount(null)
    }
    return result
  }, [])

  // After a reload the main process may still hold the session.
  useEffect(() => {
    void window.mbs.call<{ account: Account }>('me').then((result) => {
      if (result.ok) enter(result.data.account)
      setReady(true)
    })
  }, [enter])

  // Before anyone signs in the window follows Windows' setting; after it, the account's choice (H24).
  // Nothing changes before the session is known, so a reload does not flash the other theme.
  const theme = account?.theme ?? 'system'
  useEffect(() => {
    if (ready) window.mbs.setTheme(theme)
  }, [ready, theme])

  // The account's language once signed in, the switch's before (H31): the page's language and title follow it before
  // the browser paints. Its direction is the app's own container's (below), drawn with the words, so a new language
  // never shows for a frame in the other direction. The page's root stays left to right: in Electron 45.2.1 a view
  // transition under a right-to-left root is never drawn, and every change of screen showed an empty window until it
  // ended (measured on 2026-11-29); the root's language still gives the motion its direction (styles.css, --dir).
  const language = account?.language ?? screenLanguage
  const t = TEXTS[language]
  useLayoutEffect(() => {
    document.documentElement.lang = language
    document.title = TEXTS[language].appName
  }, [language])

  const value = useMemo<SessionValue>(
    () => ({
      account,
      ready,
      notice: notice === 'ended' ? t.sessionEnded : notice === 'deleted' ? t.accountDeleted : '',
      language,
      t,
      call,
      // Light Table 3 (H22, 2026-11-29): signing in and out changes the account and the screen in one transition, so
      // App's gate leaves the screen before and brings the next as one view transition, with no empty screen between.
      // The transition is of the type `gate` (flow 6, 2026-12-02): the bars cross-fade while the mark flies (styles.css).
      signedIn: (next) => {
        startTransition(() => {
          addTransitionType('gate')
          setNotice('')
          enter(next)
          navigate(landing(next), { replace: true })
        })
      },
      update: (next) => {
        setScreenLanguage(next.language)
        setAccount(next)
      },
      signOut: async () => {
        await window.mbs.call('logout')
        startTransition(() => {
          addTransitionType('gate')
          setNotice('')
          setAccount(null)
          navigate('/sign-in', { replace: true })
        })
      },
      accountDeleted: async () => {
        await window.mbs.call('logout') // the main process forgets the token; the server's session is gone already
        startTransition(() => {
          addTransitionType('gate')
          setNotice('deleted')
          setAccount(null)
          navigate('/sign-in', { replace: true })
        })
      },
      chooseLanguage: (next, chosen = true) => {
        if (chosen) picked.current = true
        setScreenLanguage(next)
      },
      chosenLanguage: () => (picked.current ? screenLanguage : undefined),
    }),
    [account, ready, notice, language, t, call, enter, screenLanguage, navigate],
  )
  return (
    <SessionContext.Provider value={value}>
      <div className="app" dir={language === 'he' ? 'rtl' : 'ltr'}>{children}</div>
    </SessionContext.Provider>
  )
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (value === null) throw new Error('useSession needs a SessionProvider')
  return value
}

// Where an account belongs: sign-in, the one-time password's replacement, the administration area or home.
export function landing(account: Account | null): string {
  if (account === null) return '/sign-in'
  if (account.must_change_password) return '/password'
  return account.role === 'admin' ? '/admin' : '/'
}
