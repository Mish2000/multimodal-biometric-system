import { MotionConfig } from 'motion/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router'
import { App } from './App'
import { installScrolling } from './frame/scrolling'
import { installSlowSwitch } from './motion/time'
import { SessionProvider } from './session'
import { holdTransitionsOnThemeChange } from './themeChange'
import './styles.css'

holdTransitionsOnThemeChange(window.matchMedia('(prefers-color-scheme: dark)'), document.documentElement,
  (callback) => window.requestAnimationFrame(callback))
// Light Table 3 (H22): in a development build Ctrl+Alt+S runs every animation four times slower; a scrolling area
// shows its scroll bar only while it scrolls (2026-11-29).
if (import.meta.env.DEV) installSlowSwitch()
installScrolling()

// The motion library follows Windows' animation effects: with them off, only fades and colour changes remain.
createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <HashRouter>
        <SessionProvider>
          <App />
        </SessionProvider>
      </HashRouter>
    </MotionConfig>
  </StrictMode>,
)
