// End-to-end check of the client skeleton (H26) and of sign-up and sign-in after H29-H32 against the
// throwaway server, offscreen: the built page (or the development server's), the real preload, bridge and
// window security, and nothing on the desktop.
//   electron check.mts CLIENT_DIR RUN_DIR OUT_DIR [PAGE_URL]   (run.py starts the server and this check: README.md)
// Electron runs this file as it is: Node.js removes the types when it loads it, so they are checked by the client's
// `npm run typecheck` (tsconfig.json, beside this file), not here.
// Every failure is printed and ends the process: with its own 'uncaughtException' listener, Electron never
// opens its blocking "A JavaScript error occurred in the main process" window. The mbs:// link of H32 is
// not registered with Windows here: the check hands the outbox's link to the bridge as the main process does.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, nativeTheme, session } from 'electron'
import type { ServerState } from '../../client/src/shared/bridge.ts'

function fail(what: string, e: unknown): never {
  console.log('FAIL', what, (e instanceof Error && e.stack) || String(e))
  process.exit(1)
}
process.on('uncaughtException', (e) => fail('uncaught', e))
process.on('unhandledRejection', (e) => fail('unhandled', e))
// With MBS_CHECK_SHOTS every screenshot is taken four times, so the check takes longer.
const WATCHDOG_S = process.env.MBS_CHECK_SHOTS ? 1500 : 900
setTimeout(() => fail('watchdog', `gave up after ${WATCHDOG_S} s`), WATCHDOG_S * 1000).unref()

const [client, run, out, pageUrl] = process.argv.slice(2)
if (!client || !run || !out) fail('arguments', 'electron check.mts CLIENT_DIR RUN_DIR OUT_DIR [PAGE_URL]')
// H48: Chromium's own synthetic camera instead of the PC's cameras, so the check never films anyone.
app.commandLine.appendSwitch('use-fake-device-for-media-stream')
// H54: the fake microphone plays a synthetic recording in a loop (voice_files.py), never a person's voice.
if (process.env.MBS_CHECK_VOICE_WAV) app.commandLine.appendSwitch('use-file-for-fake-audio-capture', process.env.MBS_CHECK_VOICE_WAV)
app.setPath('userData', path.join(path.dirname(path.resolve(run)), `electron-profile-${path.basename(run)}`))
fs.mkdirSync(out, { recursive: true })

// What run.py's throwaway server writes about itself (server.json).
interface ServerDescription {
  url: string
  administrator: string
  one_time_password: string
  outbox: string
  fingerprint: boolean
  face: boolean
  voice: boolean
}
// One identification as the bridge's client ran it: its method and the progress events it sent to the page.
interface IdentifyEvent {
  type: string
  completed?: number
  total?: number
}
interface IdentifyRun {
  algorithm: unknown
  captureFrom: unknown // H59: the earlier attempt whose capture is searched again
  events: IdentifyEvent[]
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const layout: { shot: string; theme: string; size: string; problems: string[] }[] = []
if (process.env.MBS_CHECK_SHOTS) fs.mkdirSync(path.join(out, 'matrix'), { recursive: true })
// What would look broken in a screenshot: the page running wider than the window, text outside the window, and text
// cut by its box (an ellipsis included, so that every cut is looked at). Tables and drawings scroll or scale by design.
const LAYOUT_PROBLEMS = `
  const problems = []
  const root = document.documentElement
  if (root.scrollWidth > innerWidth + 1) problems.push('the page is ' + (root.scrollWidth - innerWidth) + ' px wider than the window')
  for (const el of document.querySelectorAll('h1, h2, h3, h4, p, button, a, label, legend, li, th, td, strong, span, summary')) {
    if (el.closest('.visually-hidden, .table-wrap, svg, .match-plates, .camera-view')) continue
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden' || style.display === 'contents') continue
    const box = el.getBoundingClientRect()
    if (box.width === 0 || box.height === 0) continue
    const text = (el.textContent ?? '').trim().replace(/\\s+/g, ' ').slice(0, 70)
    if (box.right > innerWidth + 1 || box.left < -1) problems.push('outside the window: ' + el.tagName.toLowerCase() + ' ' + text)
    if ((style.overflowX === 'hidden' || style.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1)
      problems.push('cut: ' + el.tagName.toLowerCase() + ' ' + text)
  }
  return [...new Set(problems)].slice(0, 30)`
const results: { name: string; passed: boolean; detail?: unknown }[] = []
function check(name: string, passed: unknown, detail?: unknown): void {
  results.push({ name, passed: Boolean(passed), ...(detail === undefined ? {} : { detail }) })
  console.log(passed ? 'ok  ' : 'FAIL', name, detail === undefined ? '' : JSON.stringify(detail))
}
async function until<T>(test: () => T | Promise<T>, what: string, ms = 10_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const value = await test()
    if (value) return value
    await pause(100)
  }
  throw new Error('timed out waiting for ' + what)
}

// Page helpers, installed in each new document: fields by their label, buttons and links by their text.
const HELPERS = `
window.__t = {
  field(label, scope = document) {
    for (const l of scope.querySelectorAll('label')) {
      if (l.textContent.trim() === label) return l.htmlFor ? document.getElementById(l.htmlFor) : l.querySelector('input')
    }
    const named = [...scope.querySelectorAll('input[aria-label]')].find((i) => i.getAttribute('aria-label') === label)
    if (named) return named
    throw new Error('no field ' + label)
  },
  fill(label, value, scope) {
    const input = this.field(label, scope)
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  },
  button(name, scope = document) {
    return [...scope.querySelectorAll('button, a')].find((b) => (b.textContent.trim() === name || b.getAttribute('aria-label') === name) && !b.disabled) ?? null
  },
  named(name, scope = document) {
    return [...scope.querySelectorAll('button[aria-label]')].find((b) => b.getAttribute('aria-label') === name) ?? null
  },
  row(text) {
    return [...document.querySelectorAll('tbody tr')].find((r) => r.innerText.includes(text)) ?? null
  },
  choose(label) {
    const radio = [...document.querySelectorAll('[role=radio]')].find((r) => r.textContent.trim() === label)
    if (radio) return radio.click()
    ;[...document.querySelectorAll('label')].find((l) => l.textContent.trim() === label).querySelector('input').click()
  },
}`

app.whenReady().then(async () => {
  let bridge: typeof import('../../client/src/main/bridge.ts')
  let security: typeof import('../../client/src/main/window.ts')
  let server: ServerDescription
  try {
    bridge = await import(pathToFileURL(path.join(client, 'out/main/bridge.js')).href)
    security = await import(pathToFileURL(path.join(client, 'out/main/window.js')).href)
    server = JSON.parse(fs.readFileSync(path.join(run, 'server.json'), 'utf8'))
  } catch (e) {
    fail('loading the built main process and the server description', e)
  }
  app.on('web-contents-created', (_event, contents) => security.confine(contents))
  security.permitMedia(session.defaultSession, security.appPageMatcher(pageUrl)) // H48, H54, as the app's main process
  // H67: the client's main process starts the local server. Here the throwaway server runs already, so a stand-in tells
  // the page what the launcher would (step 0) and counts the new starts the page asks for.
  const launcher = {
    state: { phase: 'starting', managed: true } as ServerState,
    starts: 0,
    async start() {
      launcher.starts += 1
    },
  }
  const serverClient = bridge.registerBridge(server.url, launcher)
  const identifyRuns: IdentifyRun[] = []
  if (process.env.MBS_CHECK_IDENTIFY_METHODS) {
    const identify = serverClient.identify.bind(serverClient)
    serverClient.identify = (runId, emit, algorithm, captureFrom) => {
      const trace: IdentifyRun = { algorithm, captureFrom, events: [] }
      identifyRuns.push(trace)
      return identify(runId, (event) => {
        const { type, completed, total } = event as IdentifyEvent
        trace.events.push({ type, ...(completed === undefined ? {} : { completed }), ...(total === undefined ? {} : { total }) })
        emit(event)
      }, algorithm, captureFrom)
    }
  }
  await session.defaultSession.clearCache()

  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    show: false,
    useContentSize: true,
    webPreferences: {
      ...security.webPreferences(path.join(client, 'out/preload/index.cjs')),
      offscreen: true,
      backgroundThrottling: false,
    },
  })
  win.webContents.setFrameRate(30)
  // The check looks at the full motion whatever the machine asks for: the hosted runner's Windows asks for reduced
  // motion, which turned every view transition there into its 160 ms fade (the CI run of 6dc5492 failed so).
  // Chromium's own emulation sets the preference for this page once it has loaded, through its reloads; the steps
  // that look at reduced motion set it themselves and set it back.
  win.webContents.debugger.attach('1.3')
  const reduce = (on: boolean) => win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }] })
  const messages: string[] = []
  win.webContents.on('console-message', (event) => {
    if (event.level === 'error' || event.level === 'warning') messages.push(`${event.level}: ${event.message}`)
  })

  const page = (code: string) => win.webContents.executeJavaScript(`(async () => { ${code}\n})()`)
  const has = (text: string): Promise<boolean> => page(`return document.body.innerText.includes(${JSON.stringify(text)})`)
  const waitText = (text: string, ms?: number) => until(() => has(text), JSON.stringify(text), ms)
  const fill = (label: string, value: string, scope = 'document') =>
    page(`window.__t.fill(${JSON.stringify(label)}, ${JSON.stringify(value)}, ${scope})`)
  const click = async (name: string, scope = 'document') => {
    const find = `window.__t.button(${JSON.stringify(name)}, ${scope})`
    await until(() => page(`return Boolean(${find})`), 'the control ' + name)
    await page(`${find}.click()`)
  }
  // Light Table 3 (H22, 2026-11-29): the sign-out is in the account's menu, which opens from its pill in the bar.
  const signOutWith = async (label: string) => {
    await until(() => page(`return Boolean(document.querySelector('.account__pill'))`), "the account's pill")
    await page(`document.querySelector('.account__pill').click()`)
    await until(() => page(`return Boolean(document.querySelector('[role=menu] [role=menuitem]'))`), "the account's menu")
    await click(label, `document.querySelector('[role=menu]')`)
  }
  // Home through the bar. A change of screen is a view transition since 2026-11-29, so the screen before stays a frame
  // or two after the press: the check waits for the home's own tiles, not for words another screen may hold too.
  const home = async (label = 'Home') => {
    await click(label)
    await until(() => page(`return location.hash === '#/' && Boolean(document.querySelector('.tiles .tile'))`), 'the home screen')
  }
  // A popover that floats over the window (useFloating) stands beside its control and inside the window: H65 found a
  // list row's rise carrying such popovers down by the row's own distance from the top, and the list's faded edge
  // hiding what reached past it.
  type Placement = { top: number; bottom: number; above: number; below: number; height: number; shown: boolean }
  const beside = (pop: string, anchor: string): Promise<Placement | null> => page(`
    const pop = ${pop}, anchor = ${anchor}
    if (!pop || !anchor) return null
    const p = pop.getBoundingClientRect(), a = anchor.getBoundingClientRect()
    const list = pop.closest('.admin-list')
    const masked = list !== null && getComputedStyle(list).maskImage !== 'none'
    return { top: Math.round(p.top), bottom: Math.round(p.bottom), above: Math.round(a.top - p.bottom),
      below: Math.round(p.top - a.bottom), height: innerHeight, shown: !masked }`)
  const placed = (at: Placement | null) => at !== null && at.shown && at.top >= 0 && at.bottom <= at.height &&
    (Math.abs(at.below) <= 16 || Math.abs(at.above) <= 16)
  // A modality's tile on the home screen (Light Table 3, 2026-11-30), and the fingers' screen that the fingerprint's opens.
  const openTile = (modality: string) => page(`document.querySelector('a.tile[data-tile="${modality}"]').click()`)
  const openFingers = async () => {
    await openTile('fingerprint')
    await until(() => page(`return Boolean(document.querySelector('.hands--stage'))`), "the fingers' screen")
  }
  // The settings through the bar, waited for as the home is, before a choice is made in them.
  const settings = async (label = 'Settings') => {
    await click(label)
    await until(() => page(`return location.hash === '#/settings' && Boolean(document.querySelector('.settings__rows [role=radio]'))`), 'the settings')
  }
  // A press of the pointer on an element, at its centre: a theme chosen so spreads from there (flow 6).
  const press = async (selector: string) => {
    const box = await page(`const r = ${selector}.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }`) as { x: number; y: number }
    win.webContents.sendInputEvent({ type: 'mouseMove', x: box.x, y: box.y })
    win.webContents.sendInputEvent({ type: 'mouseDown', x: box.x, y: box.y, button: 'left', clickCount: 1 })
    win.webContents.sendInputEvent({ type: 'mouseUp', x: box.x, y: box.y, button: 'left', clickCount: 1 })
  }
  // A screen in the smallest window (1024 x 680): its words at rest and whether it fits without scrolling (flow 6).
  const atSmallest = async () => {
    win.setContentSize(1024, 680)
    await pause(500)
    const counted = await words()
    const fits = await page(`return document.scrollingElement.scrollHeight <= innerHeight + 1`) as boolean
    win.setContentSize(1280, 820)
    await pause(300)
    return { ...counted, fits }
  }
  const headline = (text: string) => until(() => page(`return document.querySelector('h1')?.textContent === ${JSON.stringify(text)}`), JSON.stringify(text))
  // Words at rest, as Light Table 3 counts them: words with a letter, on screen, not hidden; the values in tables and
  // charts do not count.
  const words = (): Promise<{ all: number; small: number }> => page(`
    let all = 0, small = 0
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const element = walker.currentNode.parentElement
      const text = walker.currentNode.textContent.trim()
      if (!element || !text || element.closest('.visually-hidden, td, [data-glyphs]')) continue
      const rect = element.getBoundingClientRect()
      if (rect.width <= 1 || rect.height <= 1 || rect.bottom < 0 || rect.top > innerHeight) continue
      let shown = true
      for (let p = element; p; p = p.parentElement) {
        const style = getComputedStyle(p)
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.05) { shown = false; break }
      }
      if (!shown) continue
      const counted = text.split(/\\s+/).filter((word) => /\\p{L}/u.test(word)).length
      all += counted
      if (parseFloat(getComputedStyle(element).fontSize) < 14) small += counted
    }
    return { all, small }`)
  // The view transitions that the next actions start (Light Table 3, 2026-11-29): for each, the keyframes its snapshots
  // run once it is ready, as "old" or "new", with " app-bar" for the bar's own, " page-edge" for the page's lower edge
  // and " hand" for the hands that fly between the home's tile and the fingers' screen (2026-11-30); " face" and " voice"
  // for the samples of flow 4 (2026-12-01); " mark" and " name" for the system's mark and name, which move only when
  // signing in or out (flow 6, 2026-12-02).
  type Ran = { part: string; name: string; duration: number; delay: number }
  // The page's scroll as the scroll rule shows it: the marker of a scrolling area, the thumb's colour, the lower edge.
  type Scrolled = { marked: boolean; thumb: string; edge: number }
  const record = () => page(`
    if (!window.__vtWrapped) {
      window.__vtWrapped = true
      const start = document.startViewTransition.bind(document)
      document.startViewTransition = (arg) => {
        const transition = start(arg)
        const entry = []
        window.__vtLog.push(entry)
        transition.finished.then(() => { window.__vtFinishedAt = performance.now() }, () => {})
        transition.ready.then(() => {
          window.__vtReadyAt = performance.now()
          for (const a of document.getAnimations()) {
            const pseudo = (a.effect && a.effect.pseudoElement) || ''
            const part = pseudo.match(/^::view-transition-(old|new)\\(/)
            if (!part) continue
            const timing = a.effect.getTiming()
            entry.push({ part: part[1] + (pseudo.includes('(app-bar)') ? ' app-bar' : pseudo.includes('(page-edge)') ? ' page-edge'
              : pseudo.includes('(hand-') ? ' hand' : pseudo.includes('(finger-title)') ? ' title'
              : pseudo.includes('(capture-plate)') ? ' plate' : pseudo.includes('(enrol-glass)') ? ' glass'
              : pseudo.includes('(template-') ? ' template' : pseudo.includes('(face-') ? ' face'
              : pseudo.includes('(voice-') ? ' voice' : pseudo.includes('(fusion-') ? ' fusion'
              : pseudo.includes('(brand-mark)') ? ' mark' : pseudo.includes('(brand-name)') ? ' name' : ''), name: a.animationName,
              duration: timing.duration, delay: timing.delay })
          }
        }, () => {})
        return transition
      }
    }
    window.__vtLog = []`)
  const recorded = async (ms = 900): Promise<Ran[][]> => {
    await pause(ms)
    return page(`return window.__vtLog`) as Promise<Ran[][]>
  }
  // How much of the window a change of screen draws mid-way: the motion slowed four times, a capture 350 ms after the
  // view transition is ready, and the share of a coarse grid that is not the plain canvas. Under a right-to-left root,
  // Electron 45.2.1 ran every view transition and drew none of it, an empty window until it ended (2026-11-29).
  // Since flow 6 (2026-12-02) the screen at rest is measured too: an airy screen such as the settings draws little of the
  // window even at rest, while an empty window draws nothing.
  const share = (image: Electron.NativeImage): number => {
    const { width, height } = image.getSize()
    const bitmap = image.toBitmap()
    const at = (x: number, y: number): [number, number, number] => {
      const i = (y * width + x) * 4
      return [bitmap[i] ?? 0, bitmap[i + 1] ?? 0, bitmap[i + 2] ?? 0]
    }
    const canvas = at(2, height - 2)
    let drawn = 0, all = 0
    for (let y = 0; y < height; y += 8) {
      for (let x = 0; x < width; x += 8) {
        const p = at(x, y)
        all += 1
        if (Math.abs(p[0] - canvas[0]) + Math.abs(p[1] - canvas[1]) + Math.abs(p[2] - canvas[2]) > 12) drawn += 1
      }
    }
    return drawn / all
  }
  const drawnMidway = async (act: string): Promise<{ mid: number; rest: number }> => {
    await record()
    await page(`document.documentElement.style.setProperty('--slow', '4'); window.__vtReadyAt = null; ${act}`)
    await until(() => page(`return window.__vtReadyAt !== null`), 'the view transition')
    await pause(350)
    const image = await win.webContents.capturePage()
    await pause(1500)
    await page(`document.documentElement.style.removeProperty('--slow')`)
    const rest = await win.webContents.capturePage()
    return { mid: share(image), rest: share(rest) }
  }
  const drawnEnough = (drawn: { mid: number; rest: number }) => drawn.rest > 0.01 && drawn.mid > 0.4 * drawn.rest
  const layer = async (name: string) => {
    await page(`[...document.querySelectorAll('.layer-list__item')].find((b) => b.textContent.startsWith(${JSON.stringify(name)})).click()`)
    await pause(900)
  }
  const ran = (entry: Ran[] | undefined, part: string, name: string, duration?: number, delay?: number) =>
    Boolean(entry?.some((a) => a.part === part && a.name === name && (duration === undefined || a.duration === duration) &&
      (delay === undefined || a.delay === delay)))
  // The time between animation frames while something moves: from now until the given milliseconds have passed.
  type Frames = { n: number; mean: number; median: number; worst: number }
  const FRAMES = `const f = window.__frames.slice(1), sorted = [...f].sort((a, b) => a - b)
    return { n: f.length, mean: f.reduce((a, b) => a + b, 0) / Math.max(1, f.length),
      median: sorted[Math.floor(sorted.length / 2)] ?? 0, worst: Math.max(0, ...f) }`
  const frames = async (ms: number, act: string) => {
    await page(`window.__frames = []; let last = performance.now(); const until = last + ${ms}
      const tick = (now) => { window.__frames.push(now - last); last = now; if (now < until) requestAnimationFrame(tick) }
      requestAnimationFrame(tick)
      ${act}`)
    await pause(ms + 100)
    return page(FRAMES) as Promise<Frames>
  }
  // A change keeps its frames when at most one is dropped at the window's own pace: none as long as three of its usual
  // frames (2.5 of them leaves room for the timer's jitter around two), and never less than 50 ms. The offscreen window
  // draws about 30 frames a second, here and on GitHub's runner, where the former limit of 50 ms allowed no dropped
  // frame at all; the runner, which draws without a graphics card, once dropped one (2026-12-02).
  const smooth = (f: Frames) => f.n > 10 && f.worst < Math.max(50, 2.5 * f.median)
  const capture = async (file: string) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        fs.writeFileSync(path.join(out, `${file}.png`), (await win.webContents.capturePage()).toPNG())
        return
      } catch (e) {
        // An offscreen window that was just resized may have no frame to give for a moment.
        if (attempt >= 4) throw e
        await pause(400)
      }
    }
  }
  // MBS_CHECK_SHOTS (the review of a visual change, H22): each screenshot is also taken in both themes at the client's
  // default window (1280 x 820) and its smallest (1024 x 680), into matrix/, and the page is searched for anything
  // that runs off the window or is cut; the findings go to layout.json. The theme and the size are put back after.
  const shot = async (name: string) => {
    await pause(500)
    await capture(name)
    if (!process.env.MBS_CHECK_SHOTS) return
    const theme = nativeTheme.themeSource
    const [width, height] = win.getContentSize() as [number, number]
    for (const each of ['light', 'dark'] as const) {
      nativeTheme.themeSource = each
      for (const [w, h] of [[1280, 820], [1024, 680]] as const) {
        win.setContentSize(w, h)
        await pause(400)
        layout.push({ shot: name, theme: each, size: `${w}x${h}`, problems: await page(LAYOUT_PROBLEMS) })
        await capture(path.join('matrix', `${name}--${each}-${w}x${h}`))
      }
    }
    nativeTheme.themeSource = theme
    win.setContentSize(width, height)
    await pause(300)
  }
  const loaded = () => new Promise<void>((resolve) => win.webContents.once('did-finish-load', () => resolve()))
  // The screens' direction is the app's container's; the page's root stays left to right (session.tsx).
  const direction = () => page(`return document.querySelector('.app')?.getAttribute('dir')`)
  // H44: a pore method's result shows its counted pore pairs, one line per point of the deciding score.
  // H22: a 1:1 result on its stage: the moment plays to its end, the verdict's words are shown, the count is the
  // deciding score, and the arrow keys and the pointer follow single pairs. The stage marks the end of its moment
  // (flow 2, 2026-11-30: no hint stands on the screen any more).
  const stageSettled = () => until(() => page(`return Boolean(document.querySelector('.match-headline h2.shown')) &&
    Boolean(document.querySelector('.match-stage[data-done]'))`), 'the result moment to end', 15_000)
  // The result's details are behind its info control (flow 2): opened, read and closed again.
  const details = async (): Promise<string> => {
    const button = `document.querySelector('.flow-result .flow__actions .info button')`
    await until(() => page(`return Boolean(${button})`), 'the result\'s details')
    await page(`${button}.click()`)
    await until(() => page(`return Boolean(document.querySelector('.popover--floating'))`), 'the details popover')
    const text = await page(`return document.querySelector('.popover--floating').innerText`)
    await page(`${button}.click()`)
    await pause(250)
    return text
  }
  // The saving is a toast that follows the result (flow 2).
  const saved = () => until(() => has('The result and its encrypted capture were saved.'), 'the saved toast', 8_000)
  const checkStage = async (what: string) => {
    await stageSettled()
    await pause(400)
    const resultWords = await words()
    check(`${what}: the result keeps to the words at rest`, resultWords.all <= 60 && resultWords.small <= 15, resultWords)
    check(`${what}: the stage shows the verdict and counts the deciding score`, await page(`
      const canvas = document.querySelector('.match-stage > canvas')
      const score = Number(document.querySelector('.match-count strong').textContent)
      const saved = Number((document.body.innerText.match(/highest of the three scores is ([0-9]+)/) ?? [])[1])
      return canvas.width > 0 && canvas.height > 0 && score === saved &&
        document.querySelector('.match-headline h2').classList.contains('shown')`))
    // After the motion review: the stage faded in as one, the explanation entered with the verdict, and the
    // verdict is read out once from its own status line, never the climbing count.
    check(`${what}: the stage faded in, the explanation entered with the verdict, and only the verdict is read out`, await page(`
      const status = document.querySelector('.match-result [role=status]')
      return document.querySelector('.match-stage').classList.contains('ready') &&
        [...document.querySelectorAll('.match-later')].every((line) => line.classList.contains('shown')) &&
        status !== null && status.textContent.startsWith(document.querySelector('.match-headline h2').textContent) &&
        document.querySelector('.match-count').getAttribute('aria-hidden') === 'true'`))
  }
  const checkPoreView = async (method: string, name: string) => {
    await checkStage(method)
    await page('document.querySelector(".match-stage").scrollIntoView({ block: "center" })')
    await shot(`${name}-matches-light`)
    nativeTheme.themeSource = 'dark'
    await shot(`${name}-matches-dark`)
    nativeTheme.themeSource = 'light'
    await page('window.scrollTo(0, 0)')
  }
  const strength = () => page(`return document.querySelector('.meter [role=status]')?.textContent ?? ''`)
  const signInPage = 'Use your username or email.'

  try {
    if (pageUrl) await win.loadURL(pageUrl)
    else await win.loadFile(path.join(client, 'out/renderer/index.html'))
    await reduce(false)
    await page(HELPERS)

    // 0. H67: while the client starts its server, the gate says so and the mark moves on its plate (it turns, or breathes
    // where the window opened with reduced motion); a start that failed says why, keeps the server's last lines behind
    // its details and asks the main process for a new start; once the server answers, the sign-in follows.
    const tellServer = (state: ServerState) => {
      launcher.state = state
      win.webContents.send('mbs:server', state)
    }
    await headline('Starting the system')
    const moving = await page(`const mark = document.querySelector('.gate-plate .mark'); const before = [mark.style.rotate, mark.style.opacity]
      await new Promise((resolve) => setTimeout(resolve, 400)); return { before, after: [mark.style.rotate, mark.style.opacity] }`)
    check('while the client starts the server the gate says so, and the mark moves on its plate (H67)',
      !(await has(signInPage)) && JSON.stringify(moving.before) !== JSON.stringify(moving.after), moving)
    await shot('00-server-starting')
    tellServer({ phase: 'failed', managed: true, failure: 'exited', port: 55433, log: 'C:/system/local/logs/server-20261204-170512.log',
      lines: ['not started: another server runs on this PC, or is still stopping', 'The server ended with exit code 1.'] })
    await headline('The system didn’t start')
    await click('Details')
    const serverDetails = await until(() => page(`return document.querySelector('[role=dialog][aria-label="Details"]')?.textContent ?? ''`),
      'the details')
    check('a start that failed says why, with the server’s last lines and its log behind the details (H67)',
      (await has('It stopped while starting.')) && serverDetails.includes('The server ended with exit code 1.') &&
      serverDetails.includes('server-20261204-170512.log'), serverDetails)
    await shot('00-server-failed')
    await page(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
    await click('Try again')
    await until(() => launcher.starts === 1, 'the new start')
    tellServer({ phase: 'starting', managed: true })
    await headline('Starting the system')
    tellServer({ phase: 'ready', managed: true })
    check('"Try again" asks the main process for a new start, and the sign-in follows once the server answers (H67)',
      launcher.starts === 1 && Boolean(await waitText(signInPage)))

    // 1. Before anyone signs in: the sign-in screen, in English (H31) and Windows' setting.
    await waitText(signInPage, 20_000)
    check('the window opens at sign-in, in English, left to right', (await direction()) === 'ltr')
    await pause(600)
    check('the server answers the health check', !(await has('The server is not running')))
    check("before sign-in the window follows Windows' setting", nativeTheme.themeSource === 'system', nativeTheme.themeSource)
    await until(() => win.getTitle() === 'Identification System', 'the English title').catch(() => {})
    check('the window title is the English name', win.getTitle() === 'Identification System', win.getTitle())
    // Light Table 3, flow 6 (2026-12-02): the screens before sign-in stand beside a stage with the system's mark, under a
    // top line with the language as a segmented control, and fit the smallest window.
    check("the sign-in stands beside the stage with the system's mark, the language a segmented control in its top line",
      await page(`return Boolean(document.querySelector('.gate-plate .mark')) && document.querySelector('.top--gate [role=radiogroup] [aria-checked=true]')?.textContent === 'English'`))
    const signInRest = await atSmallest()
    check('the sign-in fits 1024 x 680 with about 20 words at rest', signInRest.fits && signInRest.all <= 24, signInRest)
    await shot('01-sign-in')

    // 2. What the page can and cannot reach.
    const probe = await page(`
      const opened = window.open('http://127.0.0.1:9/')
      let direct
      try { await fetch(${JSON.stringify(server.url)} + '/api/health'); direct = 'reached' } catch { direct = 'blocked' }
      const unknown = await window.mbs.call('constructor')
      let camera, microphone
      try { (await navigator.mediaDevices.getUserMedia({ video: true })).getTracks().forEach((t) => t.stop()); camera = 'granted' } catch (e) { camera = e.name }
      try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); microphone = 'granted' } catch (e) { microphone = e.name }
      let both
      try { (await navigator.mediaDevices.getUserMedia({ video: true, audio: true })).getTracks().forEach((t) => t.stop()); both = 'granted' } catch (e) { both = e.name }
      const displays = await window.mbs.displays()
      return { require: typeof require, process: typeof process, bridge: Object.keys(window.mbs).sort(),
               opened: opened === null ? 'denied' : 'opened', direct, unknown: unknown.error, camera, microphone, both, displays }`)
    check('the page has no Node.js', probe.require === 'undefined' && probe.process === 'undefined', probe)
    check('the bridge offers only its twenty-one named functions (H41, H48, H60, H67)', JSON.stringify(probe.bridge) ===
      '["call","cancelEnrolment","cancelFusion","cancelIdentification","cancelVerification","displays","enrolFingerprint","fuse","identifyFingerprint","onDisplays","onEnrolment","onFusion","onIdentification","onLink","onServer","onVerification","server","setTheme","startServer","takeLink","verifyFingerprint"]', probe.bridge)
    check('the page cannot reach the server directly (CSP)', probe.direct === 'blocked', probe.direct)
    check('the bridge refuses a route outside its list', probe.unknown === 'unknown_route', probe.unknown)
    check('the page cannot open windows', probe.opened === 'denied' && BrowserWindow.getAllWindows().length === 1)
    check('the camera alone and the microphone alone are granted to the app page, never both at once (H48, H54)',
      probe.camera === 'granted' && probe.microphone === 'granted' && probe.both !== 'granted',
      { camera: probe.camera, microphone: probe.microphone, both: probe.both })
    // With the lid closed and two external monitors, Windows has no internal display (WMI, 2026-11-09).
    check('the main process reports the built-in screen as off while the lid is closed (H48)',
      probe.displays && probe.displays.internalDisplay === false, probe.displays)
    const address = win.webContents.getURL()
    await page(`location.href = 'http://127.0.0.1:9/'`).catch(() => {})
    await pause(800)
    check('the page cannot navigate away', win.webContents.getURL() === address, win.webContents.getURL())

    // 3. Registration with the mobile phone (H29) and the meter (H30) signs the new account in.
    await record()
    await click('Create an account')
    await headline('Create an account')
    const registering = await recorded(500)
    check('the registration arrives from ahead as a change of screen, the stage staying where it is',
      registering.length === 1 && ran(registering[0], 'old', 'vt-leave', 160, 0) && ran(registering[0], 'new', 'vt-arrive', 300, 50) &&
      (await page(`return Boolean(document.querySelector('.gate-plate .mark'))`)), registering)
    check('the registration starts at the first of its three steps',
      await page(`return [...document.querySelectorAll('.steps-rail li')].map((li) => li.textContent).join() === 'Details,Password,ID' &&
        document.querySelector('.steps-rail [aria-current=step]')?.textContent === 'Details'`))
    const detailsRest = await atSmallest()
    check("the registration's first step fits 1024 x 680 with about 20 words", detailsRest.fits && detailsRest.all <= 26, detailsRest)
    await fill('Username', 'dana')
    await fill('Email', 'dana@example.com')
    await fill('Mobile phone', '050-123-4567')
    await record()
    await click('Continue')
    await headline('Choose a password')
    const stepping = await recorded(500)
    check("a step moves forward as a sub-screen", stepping.length === 1 && ran(stepping[0], 'new', 'vt-arrive', 300, 50) &&
      (await page(`return document.documentElement.dataset.route`)) === 'forward', stepping)
    const levels: string[] = []
    for (const typed of ['dana', 'DANA2026', 'Dana2026', 'Dana password 1']) {
      await fill('Password', typed)
      levels.push(await strength())
    }
    check('the meter shows invalid, weak, medium and strong while typing', JSON.stringify(levels) ===
      JSON.stringify(['Password strength: Invalid', 'Password strength: Weak', 'Password strength: Medium', 'Password strength: Strong']), levels)
    const eye = "window.__t.named('Show password')"
    const before = await page(`return window.__t.field('Password').type`)
    await page(`${eye}.click()`)
    const after = await page(`return window.__t.field('Password').type`)
    check('the eye shows the password, and shows it is shown', before === 'password' && after === 'text' &&
      (await page(`return Boolean(window.__t.named('Hide password'))`)), { before, after })
    await page(`window.__t.named('Hide password').click()`)
    // The check's window is never focused, so the field's focus is given as its events.
    const rulesNow = async () => { await pause(400); return page(`return [...document.querySelectorAll('.rules li')].map((li) => li.className).join()`) }
    await page(`window.__t.field('Password').dispatchEvent(new FocusEvent('focusout', { bubbles: true }))`)
    await fill('Password', 'dana')
    const missing = await rulesNow()
    await fill('Password', 'Dana password 1')
    const folded = await rulesNow()
    await page(`window.__t.field('Password').dispatchEvent(new FocusEvent('focusin', { bubbles: true }))`)
    const inUse = await rulesNow()
    check('the rules stay while a required one is missing, fold once met and the field is left, and show while it is in use',
      missing === 'missing,missing,missing,met,open' && folded === '' && inUse === 'met,met,met,met,met', { missing, folded, inUse })
    await click('Continue')
    await headline('Your national ID')
    const idRest = await atSmallest()
    check("the registration's last step fits 1024 x 680", idRest.fits && idRest.all <= 26, idRest)
    await fill('National ID', '000000018')
    await shot('02-register')
    await click('Create the account')
    await waitText('Hello, dana')
    check('registration signs the new account in, to the home screen', true)
    // The greeting comes first; the modalities follow the home screen's own request to the server.
    const countUnenrolled = () => page(`return document.body.innerText.split('Not enrolled yet').length - 1`)
    const unenrolled = await until(async () => ((await countUnenrolled()) === 3 ? 3 : false), "the home screen's modalities")
      .catch(countUnenrolled)
    check('the home screen shows the three modalities, none enrolled', unenrolled === 3, unenrolled)
    // The token is the client's own, private field: the check looks inside it on purpose.
    const token = (serverClient as unknown as { token: string | null }).token
    const leak = await page(`return { storage: localStorage.length + sessionStorage.length, cookie: document.cookie,
      found: document.documentElement.outerHTML.includes(${JSON.stringify(token)}) ||
             JSON.stringify(await window.mbs.call('me')).includes(${JSON.stringify(token)}) }`)
    check('the session token stays in the main process', typeof token === 'string' && token.length > 20 &&
      leak.storage === 0 && leak.cookie === '' && !leak.found, leak)
    await shot('03-home')

    // H60 in Light Table 3 (flow 5, 2026-12-02): the combined test's tile flies to its page, whose arcs are each part's
    // share of the 100 points; with nothing enrolled it asks for a finger and one more part first.
    await record()
    await openTile('fusion')
    await waitText('To start, enrol a finger and also your face or your voice.')
    const arcs = (await recorded()).flat().filter((ran) => ran.part.endsWith(' fusion')).map((ran) => ran.part)
    check('the home’s combined test tile flies to its page (flow 5)', arcs.includes('old fusion') && arcs.includes('new fusion'), arcs)
    const weights = await page(`return [...document.querySelectorAll('.arc-label b')].map((b) => b.textContent).join(',')`)
    check('the combined test shows each part’s points and asks for its enrolments first (H60, flow 5)', weights === '55,25,20' &&
      await has('Enrol your face') && await has('Enrol your voice'), weights)
    // Not ready yet, the page names what to enrol: its line and a pill for each part, the bar included.
    const fusionWords = await words()
    check('the combined test’s page has few words at rest (flow 5)', fusionWords.all <= 36, fusionWords)
    await shot('03f-fusion')
    await home()

    // Light Table 3, flow 1 (2026-11-30): the home and the fingers' screen keep to the words at rest; the fingerprint's
    // tile opens the fingers' screen, whose two hands fly from the tile to the stage and back as shared elements; a
    // finger not enrolled offers its enrolment only.
    await until(() => page(`return Boolean(document.querySelector('.tiles .tile'))`), "the home's tiles")
    const homeWords = await words()
    check('the home keeps to the words at rest: at most 60, at most 15 of them small', homeWords.all <= 60 && homeWords.small <= 15, homeWords)
    await record()
    await openFingers()
    const toFingers = (await recorded())[0]
    check("the tile's hands fly to the fingers' stage as shared elements",
      ran(toFingers, 'old hand', '-ua-view-transition-fade-out') && ran(toFingers, 'new hand', '-ua-view-transition-fade-in') &&
      ran(toFingers, 'new', 'vt-arrive'), toFingers)
    const fingersWords = await words()
    check("the fingers' screen keeps to the words at rest", fingersWords.all <= 60 && fingersWords.small <= 15, fingersWords)
    await page(`document.querySelector('[data-finger="7"]').click()`)
    await until(() => page(`return document.querySelector('[data-finger="7"]').getAttribute('aria-pressed') === 'true'`), 'the chosen finger')
    check('a finger not enrolled offers its enrolment, not its verification', (await has('Enrol this finger')) && !(await has('Verify (1:1)')))
    await shot('03a-fingers-chosen')
    await record()
    await page(`document.querySelector('.icon-btn--back').click()`)
    await until(() => page(`return location.hash === '#/' && Boolean(document.querySelector('.tiles .tile'))`), 'the home screen')
    const toHome = (await recorded())[0]
    check('and fly back to the tile', ran(toHome, 'old hand', '-ua-view-transition-fade-out') && ran(toHome, 'new hand', '-ua-view-transition-fade-in'), toHome)

    // H78, stage 1 (2026-12-12): the stories of OpenCV SIFT and SIFT + geometry, opened from a method card's info in
    // identification's choice of method, which lists the methods without the engines too. The story's data loads only
    // when it opens and it plays by itself; each scene keeps to the words at rest and fits the smallest window; a pause
    // freezes the stage; a jump from a pointer fades from the picture on the stage and one from the keyboard changes at
    // once; with reduced motion only opacity animates; the count ends on the data file's score, said against the
    // server's threshold; Escape closes the story with the focus back on the card's info control; the closing scene's
    // control opens the sibling's story at its first scene of its own.
    {
      const data = JSON.parse(fs.readFileSync(path.join(client, 'src/renderer/src/stories/sift/data/story.json'), 'utf8')) as
        { plain: { same: { score: number } } }
      const card = (code: string) => `document.querySelector('.method-option:has(input[value="${code}"])')`
      const dot = (i: number) => `document.querySelectorAll('.story__rail button')[${i}]`
      const openStory = async (code: string) => {
        await page(`${card(code)}.querySelector('.method-info button').click()`)
        await click('Watch how it works')
      }
      const stageBox = async () => {
        const r = await page(`const r = document.querySelector('.story__stage').getBoundingClientRect()
          return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }`) as Electron.Rectangle
        return r
      }
      const picture = async () => (await win.webContents.capturePage(await stageBox())).toBitmap()
      const sceneNow = () => page(`return document.querySelector('.story__stage')?.dataset.scene ?? ''`) as Promise<string>
      const storyMessages = messages.length
      await openFingers()
      await click('Identify (1:N)')
      await until(() => page(`return Boolean(${card('opencv-sift')}) && Boolean(${card('sift-geometry')})`), "identification's methods")
      const threshold = Number(await page(`return ${card('opencv-sift')}.querySelector('.method-threshold').textContent.match(/\\d+/)?.[0]`))
      // the data is a chunk of its own in the build, which the page imports only when a story opens (a file's loads are
      // not listed among the page's resources, so the build is read instead)
      const assets = path.join(client, 'out/renderer/assets')
      const scripts = fs.readdirSync(assets).filter((file) => file.endsWith('.js'))
      const holding = scripts.filter((file) => /\bstory:\s*"sift"/.test(fs.readFileSync(path.join(assets, file), 'utf8')))
      const entries = scripts.filter((file) => /^index-.*\.js$/.test(file))
      check("a story's data is a chunk of its own, which the page imports only when the story opens", holding.length === 1 &&
        !entries.includes(holding[0]!) && entries.some((file) => fs.readFileSync(path.join(assets, file), 'utf8').includes(`import("./${holding[0]}")`)),
        { holding })
      const opened = Date.now()
      await openStory('opencv-sift')
      await until(() => page(`return Boolean(document.querySelector('.story__stage[data-time]'))`), "the story's first frame")
      const firstFrame = Date.now() - opened
      check("OpenCV SIFT's story opens from its card's info and draws its first frame within 3 s", firstFrame < 3000, { firstFrame })
      await until(() => page(`return Number(document.querySelector('.story__stage').dataset.time) > 400`), 'the story to play by itself')
      const meeting = await frames(1600, '')
      check('the story plays by itself and keeps its frames as its first scene moves', smooth(meeting), meeting)
      // each scene, reached from the rail (a click from code counts as the keyboard's: at once)
      const scenes: string[] = []
      const fit: Array<{ scene: string; all: number; small: number; fits: boolean }> = []
      // the stage's size on every animation frame through each change of scene: the sentences leaving and arriving
      // once stood side by side for a moment and resized the stage twice at every change (2026-12-12)
      const sizes = new Set<string>()
      const dots = await page(`return document.querySelectorAll('.story__rail button').length`) as number
      for (let i = 0; i < dots; i += 1) {
        await page(`window.__sizes = new Set(); const box = document.querySelector('.story__stage'), t0 = performance.now()
          const look = () => { const r = box.getBoundingClientRect(); window.__sizes.add(Math.round(r.width) + 'x' + Math.round(r.height))
            if (performance.now() - t0 < 900) requestAnimationFrame(look) }
          requestAnimationFrame(look)`)
        await page(`${dot(i)}.click()`)
        await pause(1000)
        for (const size of await page(`return [...window.__sizes]`) as string[]) sizes.add(size)
        const scene = await sceneNow()
        scenes.push(scene)
        fit.push({ scene, ...await atSmallest() })
      }
      check('each of its scenes keeps to the words at rest and fits 1024 x 680 without scrolling', dots === 8 &&
        fit.every((f) => f.fits && f.all <= 60), fit)
      check('the stage keeps one size through every scene and every change of scene', sizes.size === 1, [...sizes])
      const sweep = await frames(2000, `${dot(1)}.click()`)
      check('measured: the frames while the spots light up at every scale', sweep.n > 10, sweep)
      // a pause freezes the stage; a jump from a pointer fades from the picture, from the keyboard it changes at once
      await page(`${dot(2)}.click()`)
      await pause(3000)
      await page(`document.querySelector('.story__play').click()`)
      await pause(700)
      const still = await picture()
      await pause(500)
      check('a pause freezes the stage', still.equals(await picture()))
      await press(`document.querySelectorAll('.story__controls .icon-btn-wrap button')[2]`)
      await pause(70)
      const midway = await picture()
      await pause(700)
      const landed = await picture()
      check('a jump from the pointer fades from the picture on the stage', !midway.equals(still) && !midway.equals(landed) && !landed.equals(still))
      await page(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))`)
      await pause(70)
      const keyed = await picture()
      await pause(700)
      check('a jump from the keyboard changes at once', keyed.equals(await picture()) && !keyed.equals(landed))
      // reduced motion: a change of scene animates only opacity
      await reduce(true)
      await page(`window.__animated = new Set(); const t0 = performance.now(); const story = document.querySelector('.story')
        const look = () => { for (const a of document.getAnimations()) { const target = a.effect?.target; if (!target || !story.contains(target)) continue
          for (const k of a.effect.getKeyframes?.() ?? []) for (const p of Object.keys(k)) if (!['offset', 'computedOffset', 'easing', 'composite'].includes(p)) window.__animated.add(p) }
        if (performance.now() - t0 < 900) requestAnimationFrame(look) }; requestAnimationFrame(look)`)
      await page(`${dot(4)}.click()`)
      await pause(1000)
      const animated = await page(`return [...window.__animated]`) as string[]
      check('with reduced motion only opacity animates in a story', animated.every((p) => p === 'opacity'), animated)
      await reduce(false)
      // the count ends on the data file's score, said against the server's threshold
      const counting = scenes.indexOf('count-plain')
      await page(`${dot(counting)}.click()`)
      const score = String(data.plain.same.score)
      await until(() => page(`return document.querySelector('.story__count strong')?.textContent === ${JSON.stringify(score)} &&
        document.querySelector('.story__verdict')?.classList.contains('shown')`), "the count to end on the engine's score", 15_000)
      const said = await page(`return [document.querySelector('.story__verdict').textContent, document.querySelector('.story__result .match-ends > span + span').textContent]`) as string[]
      check("OpenCV SIFT's count ends on the data file's score, against the server's threshold", said[0] === 'Match' && said[1]?.includes(String(threshold)),
        { score, threshold, said })
      await shot('03s-story')
      // Escape closes the story and gives the focus back to the card's info control
      await page(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
      await until(() => page(`return !document.querySelector('.story') && Boolean(${card('opencv-sift')})`), 'the story to close')
      await pause(900)
      check("Escape closes the story and gives the focus back to its card's info control",
        await page(`return document.activeElement === ${card('opencv-sift')}.querySelector('.method-info button')`))
      // the closing scene's control opens the sibling's story at its first scene of its own
      await openStory('opencv-sift')
      await until(() => page(`return Boolean(document.querySelector('.story__stage[data-time]'))`), "the story's first frame")
      await page(`${dot(dots - 1)}.click()`)
      await until(() => page(`const b = document.querySelector('.story__sibling'); return b !== null && Number(getComputedStyle(b).opacity) > 0.9`),
        "the sibling's control", 10_000)
      await click('See how SIFT + geometry works')
      await until(() => page(`return document.querySelector('.story .eyebrow')?.textContent === 'How SIFT + geometry works' &&
        document.querySelector('.story__stage')?.dataset.scene === 'alike-mutual'`), "the sibling's story")
      check("the closing scene opens SIFT + geometry's story at its first scene of its own", true)
      await page(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
      await until(() => page(`return !document.querySelector('.story') && Boolean(${card('sift-geometry')})`), 'the story to close')
      check('the stories wrote nothing to the console', messages.length === storyMessages, messages.slice(storyMessages))
      await pause(600)
      await home()
    }

    // H78, stage 2 (2026-12-13): the stories of Pore SIFT and Pore CNN, from the same choice of method. Their data is a
    // chunk of its own; Pore CNN's story opens from its card's info and draws its first frame in time; each scene of both
    // stories keeps to the words at rest and fits the smallest window, and the stage keeps one size through every scene and
    // change of scene; each count ends on the data file's score (the engine's), said against the server's threshold; the
    // closing scene opens the sibling's story at its first scene of its own; Escape closes it; nothing reaches the
    // console.
    {
      const data = JSON.parse(fs.readFileSync(path.join(client, 'src/renderer/src/stories/pores/data/story.json'), 'utf8')) as
        { counted: Record<string, { score: number }> }
      const card = (code: string) => `document.querySelector('.method-option:has(input[value="${code}"])')`
      const dot = (i: number) => `document.querySelectorAll('.story__rail button')[${i}]`
      const sceneNow = () => page(`return document.querySelector('.story__stage')?.dataset.scene ?? ''`) as Promise<string>
      const thresholdOf = async (code: string) =>
        Number(await page(`return ${card(code)}.querySelector('.method-threshold').textContent.match(/\\d+/)?.[0]`))
      const storyMessages = messages.length
      await openFingers()
      await click('Identify (1:N)')
      await until(() => page(`return Boolean(${card('pore-sift')}) && Boolean(${card('learned-pore')})`), "the pore methods' cards")
      const thresholds = { 'pore-sift': await thresholdOf('pore-sift'), 'learned-pore': await thresholdOf('learned-pore') }
      const assets = path.join(client, 'out/renderer/assets')
      const scripts = fs.readdirSync(assets).filter((file) => file.endsWith('.js'))
      const holding = scripts.filter((file) => /\bstory:\s*"pores"/.test(fs.readFileSync(path.join(assets, file), 'utf8')))
      const entries = scripts.filter((file) => /^index-.*\.js$/.test(file))
      check("the pore stories' data is a chunk of its own, which the page imports only when a story opens", holding.length === 1 &&
        !entries.includes(holding[0]!) && entries.some((file) => fs.readFileSync(path.join(assets, file), 'utf8').includes(`import("./${holding[0]}")`)),
        { holding })
      const opened = Date.now()
      await page(`${card('learned-pore')}.querySelector('.method-info button').click()`)
      await click('Watch how it works')
      await until(() => page(`return Boolean(document.querySelector('.story__stage[data-time]'))`), "the story's first frame")
      const firstFrame = Date.now() - opened
      check("Pore CNN's story opens from its card's info and draws its first frame within 3 s", firstFrame < 3000, { firstFrame })
      // every scene of a story, from the rail: its words and fit, and the stage's size through every change
      const sweep = async () => {
        const fit: Array<{ scene: string; all: number; small: number; fits: boolean }> = []
        const sizes = new Set<string>()
        const dots = await page(`return document.querySelectorAll('.story__rail button').length`) as number
        for (let i = 0; i < dots; i += 1) {
          await page(`window.__sizes = new Set(); const box = document.querySelector('.story__stage'), t0 = performance.now()
            const look = () => { const r = box.getBoundingClientRect(); window.__sizes.add(Math.round(r.width) + 'x' + Math.round(r.height))
              if (performance.now() - t0 < 900) requestAnimationFrame(look) }
            requestAnimationFrame(look)`)
          await until(async () => {
            if (await page(`return ${dot(i)}.getAttribute('aria-current') === 'step'`)) return true
            await page(`${dot(i)}.click()`)
            return false
          }, `the story's scene ${i + 1}`)
          await pause(1000)
          for (const size of await page(`return [...window.__sizes]`) as string[]) sizes.add(size)
          fit.push({ scene: await sceneNow(), ...await atSmallest() })
        }
        return { dots, fit, sizes: [...sizes] }
      }
      const cnn = await sweep()
      check("each of Pore CNN's ten scenes keeps to the words at rest and fits 1024 x 680 without scrolling", cnn.dots === 10 &&
        cnn.fit.every((f) => f.fits && f.all <= 60), cnn.fit)
      check("Pore CNN's stage keeps one size through every scene and every change of scene", cnn.sizes.length === 1, cnn.sizes)
      const counting = cnn.fit.findIndex((f) => f.scene === 'count-cnn')
      const cnnScore = String(data.counted['learned-pore/same']!.score)
      // the count's block keeps its last words while another scene shows, so the count is read once it has started again
      await page(`${dot(counting)}.click()`)
      await until(() => page(`return ${dot(counting)}.getAttribute('aria-current') === 'step' &&
        document.querySelector('.story__count strong')?.textContent !== ${JSON.stringify(cnnScore)}`), "Pore CNN's count to start")
      await until(() => page(`return document.querySelector('.story__count strong')?.textContent === ${JSON.stringify(cnnScore)} &&
        document.querySelector('.story__verdict')?.classList.contains('shown')`), "Pore CNN's count to end on the engine's score", 15_000)
      const cnnSaid = await page(`return [document.querySelector('.story__verdict').textContent, document.querySelector('.story__result .match-ends > span + span').textContent]`) as string[]
      check("Pore CNN's count ends on the data file's score, against the server's threshold",
        cnnSaid[0] === 'Match' && cnnSaid[1]?.includes(String(thresholds['learned-pore'])), { cnnScore, thresholds, cnnSaid })
      await shot('03t-story-pores')
      // the closing scene's control opens Pore SIFT's story at its first scene of its own
      await page(`${dot(cnn.dots - 1)}.click()`)
      await until(() => page(`const b = document.querySelector('.story__sibling'); return b !== null && Number(getComputedStyle(b).opacity) > 0.9`),
        "the sibling's control", 10_000)
      await click('See how Pore SIFT works')
      await until(() => page(`return document.querySelector('.story .eyebrow')?.textContent === 'How Pore SIFT works' &&
        document.querySelector('.story__stage')?.dataset.scene === 'sift-pore'`), "Pore SIFT's story")
      check("Pore CNN's closing scene opens Pore SIFT's story at its first scene of its own", true)
      await pause(800)
      const sift = await sweep()
      check("each of Pore SIFT's seven scenes keeps to the words at rest and fits 1024 x 680 without scrolling", sift.dots === 7 &&
        sift.fit.every((f) => f.fits && f.all <= 60), sift.fit)
      check("Pore SIFT's stage keeps one size through every scene and every change of scene", sift.sizes.length === 1, sift.sizes)
      const siftCounting = sift.fit.findIndex((f) => f.scene === 'count-sift')
      const siftScore = String(data.counted['pore-sift/same']!.score)
      await page(`${dot(siftCounting)}.click()`)
      await until(() => page(`return ${dot(siftCounting)}.getAttribute('aria-current') === 'step' &&
        document.querySelector('.story__count strong')?.textContent !== ${JSON.stringify(siftScore)}`), "Pore SIFT's count to start")
      await until(() => page(`return document.querySelector('.story__count strong')?.textContent === ${JSON.stringify(siftScore)} &&
        document.querySelector('.story__verdict')?.classList.contains('shown')`), "Pore SIFT's count to end on the engine's score", 15_000)
      const siftSaid = await page(`return [document.querySelector('.story__verdict').textContent, document.querySelector('.story__result .match-ends > span + span').textContent]`) as string[]
      check("Pore SIFT's count ends on the data file's score, against the server's threshold",
        siftSaid[0] === 'Match' && siftSaid[1]?.includes(String(thresholds['pore-sift'])), { siftScore, thresholds, siftSaid })
      await page(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
      await until(() => page(`return !document.querySelector('.story') && Boolean(${card('pore-sift')})`), 'the story to close')
      check("Escape closes the sibling's story back to the choice of method", true)
      check('the pore stories wrote nothing to the console', messages.length === storyMessages, messages.slice(storyMessages))
      await pause(600)
      await home()
    }

    // 3b. Fingerprint enrolment (H33), when the throwaway server has the real engines and stored captures
    // (MBS_CHECK_CAPTURES): only the scanner is replaced, by one that hands over three placements of a finger.
    if (server.fingerprint) {
      await openFingers()
      if (process.env.MBS_CHECK_IDENTIFY) {
        await click('Identify (1:N)')
        await waitText('Enrol at least one of your fingers')
        check('identification offers enrolment before the caller has an enrolled finger', !await has('Start identification'))
        await click('Choose a finger to enrol')
      }
      const leftHand = `document.querySelector('.hand__box[aria-label="Left hand"]')`
      await until(() => page(`return Boolean(${leftHand})`), 'the hands')
      await page(`${leftHand}.querySelectorAll('button')[1].click()`)
      await shot('03a-fingers')
      // Flow 3 (Light Table 3, 2026-11-30): the chosen fingertip grows into the scanner's glass; the kept placements fly
      // from the tray to the stored template, which shows its layers one at a time.
      await record()
      await click('Enrol this finger')
      const toGlass = (await recorded())[0]
      check('the chosen fingertip grows into the scanner’s glass',
        ran(toGlass, 'old glass', '-ua-view-transition-fade-out') && ran(toGlass, 'new glass', '-ua-view-transition-fade-in'), toGlass)
      await waitText('How it is stored', 90_000)
      check('three stored placements enrol the finger with the real engines and open the stored template', true)
      const toTemplate = (await recorded(0)).find((entry) => entry.some((a) => a.part === 'new template'))
      check('the kept placements fly from the tray to the stored template',
        ran(toTemplate, 'old template', '-ua-view-transition-fade-out') && ran(toTemplate, 'new template', '-ua-view-transition-fade-in'), toTemplate)
      await pause(1600)
      const templateWords = await words()
      check('the stored template says what it is in a few words', templateWords.all <= 60 && templateWords.small <= 15, templateWords)
      await shot('03b-template')
      await layer('The capture')
      await click('About this layer: The capture')
      const quality = await page(`return [...document.querySelectorAll('.popover .checks li')].map((li) => li.innerText).join(' | ')`)
      check("the capture's info shows H7's checks and the NFIQ 2 score", quality.includes('Quality (NFIQ 2)') && quality.includes('NFIQ 2 score'), quality)
      await click('About this layer: The capture')
      await layer('Points')
      await page(`const c = document.querySelector('.template-sheet__canvas--points'); const r = c.getBoundingClientRect();
        c.dispatchEvent(new MouseEvent('click', { clientX: r.left + r.width * 0.52, clientY: r.top + r.height * 0.48, bubbles: true, detail: 1 }))`)
      await waitText('The numbers')
      check('a point chosen on the print opens its 128 values', await page(`return Boolean(document.querySelector('.point-values canvas.compasses'))
        && document.querySelector('.point-values__title').textContent.startsWith('Point ')`))
      await shot('03b-template-points')
      await layer('Sealed')
      check('the sealed layer shows the row’s parts', await has('MBS1 header · 4 bytes'))
      await shot('03b-template-sealed')
      await click('Why it was accepted')
      // H72: the first row is the check's, SIFT + geometry's; OpenCV SIFT's own count follows with the other methods'.
      const checked = await page(`const first = document.querySelector('.popover .popover__rows > div')
        return { name: first?.querySelector('dt')?.textContent ?? '', marks: first?.querySelectorAll('.tag[data-tone="mark"]').length ?? 0 }`)
      check('the three pair scores are above the threshold of SIFT + geometry, which checks the placements',
        checked.marks === 3 && /^SIFT \+ geometry · above \d+$/.test(checked.name), checked)
      await shot('03b-template-why')
      await click('Done')
      await waitText('Enrol again')
      check('after the enrolment the finger shows as enrolled', await page(`return document.querySelector('[data-finger="7"]').classList.contains('is-on')`))
      await home()
      await waitText('1 of 10 fingers')
      check('the home tile shows the enrolled finger on its hands',
        await page(`return document.querySelectorAll('a.tile[data-tile="fingerprint"] .hand__dot.is-on').length`) === 1)
      // H34: deleting the finger's enrolment, after a confirmation, with no new enrolment.
      await openFingers()
      await until(() => page(`return Boolean(${leftHand})`), 'the hands')
      await page(`${leftHand}.querySelectorAll('button')[1].click()`)
      // H35: a different finger, the same finger, cancellation and retry, with real engines.
      const captures = process.env.MBS_CHECK_CAPTURES
      if (!captures) throw new Error('the fingerprint steps need MBS_CHECK_CAPTURES')
      const captureFiles = fs.readdirSync(captures)
      // A stored capture by finger position and placement, named as ScannerCapture names them (SESSION_fNN_pN_...).
      const captureFile = (finger: number, placement: number) => {
        const label = `_f${String(finger).padStart(2, '0')}_p${placement}_`
        const name = captureFiles.find((file) => file.includes(label) && file.endsWith('.png'))
        if (!name) throw new Error(`MBS_CHECK_CAPTURES has no capture of finger ${finger}, placement ${placement}`)
        return path.join(captures, name)
      }
      const nextScan = (file: string) => fs.writeFileSync(path.join(run, 'scanner.json'), JSON.stringify([{ wait: 'finger', file }]))
      nextScan(captureFile(2, 1))
      await record()
      await click('Verify (1:1)')
      // The method's view arrives by a view transition, which keeps the fingers on screen a frame or two after the press.
      await waitText('Which method should compare?')
      // Flow 2 (2026-11-30): the finger's name flies to the method's headline; the capture flies from the scanner's glass
      // to the result's stage; every screen of the flow keeps to the words at rest.
      const toMethods = (await recorded())[0]
      check("the finger's name flies to the method's headline",
        ran(toMethods, 'old title', '-ua-view-transition-fade-out') && ran(toMethods, 'new title', '-ua-view-transition-fade-in'), toMethods)
      const methodWords = await words()
      check("the method's choice keeps to the words at rest", methodWords.all <= 60 && methodWords.small <= 15, methodWords)
      check('choosing a method does not start the scanner', !await has('Place your'))
      await record()
      await click('Start verification')
      await waitText('Fingerprint does not match', 90_000)
      const landing = (await recorded(100)).at(-1)
      check("the capture flies from the scanner's glass to the result's stage",
        ran(landing, 'old plate', '-ua-view-transition-fade-out') && ran(landing, 'new plate', '-ua-view-transition-fade-in'), landing)
      check('a different finger is a completed non-match', Boolean(await saved()))
      check('all three comparison scores are behind the result\'s info control', (await details()).match(/Placement \d/g)?.length === 3)
      await shot('03d-verification-non-match')
      if (process.env.MBS_CHECK_MATCH_VIEW) {
        await checkStage('a completed non-match')
        await page('document.querySelector(".match-stage").scrollIntoView({ block: "center" })')
        await shot('03m-non-match')
      }
      nextScan(captureFile(7, 3))
      await click('Verify again')
      await waitText('Fingerprint matches', 90_000)
      if (process.env.MBS_CHECK_MATCH_VIEW) {
        // H22: Escape anywhere on the page plays out the rest of the moment, here one that skips the tilt because
        // a result was shown before it, and ends in 800 ms on its own.
        const pressed = Date.now()
        await page(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
        await until(() => page(`return Boolean(document.querySelector('.match-stage[data-done]'))`), 'the moment to end after Escape', 5_000)
        const ended = Date.now() - pressed
        check('Escape on the page plays out the rest of the moment at once', ended < 500, `${ended} ms`)
      }
      check('the same finger matches the stored templates', Boolean(await saved()))
      nativeTheme.themeSource = 'light'
      await shot('03e-verification-match-light')
      await page(`document.querySelector('.flow-result .flow__actions .info button').click()`)
      await shot('03f-verification-details')
      await page(`document.querySelector('.flow-result .flow__actions .info button').click()`)
      nativeTheme.themeSource = 'dark'
      await shot('03g-verification-match-dark')
      nativeTheme.themeSource = 'light'
      if (process.env.MBS_CHECK_MATCH_VIEW) {
        await checkStage('a match')
        await page('document.querySelector(".match-stage").scrollIntoView({ block: "center" })')
        await shot('03m-matches-light')
        const key = (name: string) => page(`document.querySelector('.match-stage').dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(name)}, bubbles: true }))`)
        await key('ArrowRight')
        await key('ArrowRight')
        await waitText('Pair 2 of')
        const chosenBefore = await page('return document.querySelector(".match-pair").textContent')
        check('the arrow keys follow one pair, with its places in the native image frames', /^Pair 2 of \d+: new \(\d+, \d+\), stored \(\d+, \d+\)$/.test(chosenBefore), chosenBefore)
        await page(`const stage = document.querySelector('.match-stage'); const box = stage.getBoundingClientRect();
          stage.dispatchEvent(new PointerEvent('pointermove', { clientX: box.left + box.width * 0.3, clientY: box.top + box.height * 0.5, bubbles: true }))`)
        await pause(300)
        const chosenAfter = await page('return document.querySelector(".match-pair").textContent')
        check('the pointer follows the pair nearest to it', chosenAfter.startsWith('Pair ') && chosenAfter !== chosenBefore, chosenAfter)
        nativeTheme.themeSource = 'dark'
        await shot('03m-highlight-dark')
        nativeTheme.themeSource = 'light'
      }
      await click('Back to the fingers')
      if (process.env.MBS_CHECK_PORE) {
        fs.writeFileSync(path.join(run, 'enable-pore'), 'yes')
        await home()
        await openFingers()
        await until(() => page(`return Boolean(${leftHand})`), 'the fingers before method choice')
        await page(`${leftHand}.querySelectorAll('button')[1].click()`)
        await click('Verify (1:1)')
        const poreRadio = `document.querySelector('input[value="pore-sift"]')`
        // The method's choice enters as a change of screen: its cards are looked at once they are there.
        const methodCards = () => until(() => page(`return Boolean(${poreRadio})`), 'the method cards')
        await methodCards()
        // Reopening the page reloads availability after the test server enables the new method.
        await until(async () => {
          if (await page(`return !${poreRadio}.disabled`)) return true
          await home()
          await openFingers()
          await until(() => page(`return Boolean(${leftHand})`), 'the fingers before refreshed method choice')
          await page(`${leftHand}.querySelectorAll('button')[1].click()`)
          await click('Verify (1:1)')
          await methodCards()
          return false
        }, 'Pore SIFT availability', 60_000)
        await page(`${poreRadio}.click()`)
        check('the method cards fit the page, the chosen one framed', await page(`return document.documentElement.scrollWidth <= innerWidth &&
          document.querySelectorAll('.method-frame').length === 1 &&
          document.querySelector('input[value="pore-sift"]').closest('.method-option').querySelector('.method-frame') !== null`))
        await shot('03p-method-choice')
        nextScan(captureFile(7, 3))
        await click('Start verification')
        await waitText('Preparing Pore SIFT', 90_000)
        await shot('03p-preparing-existing')
        await waitText('Fingerprint matches', 90_000)
        check('Pore SIFT prepares existing captures and saves its own verification', await has('Matching pores'))
        check('Pore SIFT marks its threshold provisional', await has('provisional threshold'))
        await shot('03p-result-light')
        nativeTheme.themeSource = 'dark'
        await shot('03p-result-dark')
        nativeTheme.themeSource = 'light'
        if (process.env.MBS_CHECK_MATCH_VIEW) await checkPoreView('Pore SIFT', '03q-pore-sift')
        nextScan(captureFile(2, 1))
        await click('Verify again')
        await waitText('Fingerprint does not match', 90_000)
        check('Pore SIFT rejects a different finger', Boolean(await saved()))
        if (process.env.MBS_CHECK_MATCH_VIEW) await checkStage('a Pore SIFT non-match')
        // H59: a non-match offers another method too, which compares the same capture again: no scan is queued, so a
        // new scan would wait for a finger that never comes.
        await click('Change method')
        await waitText('The capture from')
        check('a result\'s capture is offered to another method, marked with the method that compared it',
          await has('Pore SIFT: no match') && await has('already compared'))
        await page(`document.querySelector('input[value="opencv-sift"]').click()`)
        await shot('03r-capture-again')
        const scans = JSON.parse(fs.readFileSync(path.join(run, 'scanner.json'), 'utf8')).length
        await click('Compare the same capture')
        await waitText('Fingerprint does not match', 90_000)
        check('OpenCV SIFT compares the same capture again without the scanner (H59)',
          JSON.parse(fs.readFileSync(path.join(run, 'scanner.json'), 'utf8')).length === scans &&
          /The same capture as at .*\(Pore SIFT\)\./.test(await details()))
        await shot('03r-capture-again-result')
        await click('Back to the fingers')
      }
      if (process.env.MBS_CHECK_LEARNED) {
        await click('Verify (1:1)')
        await until(() => page(`return Boolean(document.querySelector('input[value="learned-pore"]'))`), 'the method cards')
        await page(`document.querySelector('input[value="learned-pore"]').click()`)
        await shot('03l-method-choice-light')
        nativeTheme.themeSource = 'dark'
        await shot('03l-method-choice-dark')
        nativeTheme.themeSource = 'light'
        nextScan(captureFile(7, 3))
        await click('Start verification')
        await waitText('Preparing Pore CNN', 90_000)
        await shot('03l-preparing-existing')
        await waitText('Fingerprint matches', 90_000)
        check('Pore CNN prepares existing captures and matches its own native templates', await has('Matching pores') && await has('Match above 21'))
        await shot('03l-result-light')
        nativeTheme.themeSource = 'dark'
        await shot('03l-result-dark')
        nativeTheme.themeSource = 'light'
        if (process.env.MBS_CHECK_MATCH_VIEW) await checkPoreView('Pore CNN', '03q-learned')
        nextScan(captureFile(2, 1))
        await click('Verify again')
        await waitText('Fingerprint does not match', 90_000)
        check('Pore CNN rejects a different finger', Boolean(await saved()))
        await click('Back to the fingers')
        const placements = captureFiles.filter((name) => /_f07_p[123]_.*\.png$/.test(name)).sort()
        if (placements.length !== 3) throw new Error('expected three stored left-index placements')
        const steps = placements.flatMap((name) => [{ wait: 'finger', file: path.join(captures, name) }, { wait: 'lift' }])
        fs.writeFileSync(path.join(run, 'scanner.json'), JSON.stringify(steps.slice(0, -1)))
        await click('Enrol again')
        await waitText('How it is stored', 90_000)
        await pause(1600)
        await click('About this screen')
        check('a new generic enrolment stores templates for all three methods', await has('Templates stored for: OpenCV SIFT, Pore SIFT, Pore CNN.'))
        await click('About this screen')
        // H22, flow 3: the pores Pore SIFT found, sent once with the saved enrolment, are a layer of their own.
        await layer('Pores')
        const poresHead = String(await page(`return document.querySelector('.template__title').innerText`)).trim()
        check('the pores Pore SIFT found are a layer of the stored template', /^[\d,]+ pores$/.test(poresHead) && Number(poresHead.replace(/\D/g, '')) > 100, poresHead)
        await shot('03l-template-pores')
        await click('Why it was accepted')
        check('enrolment approval and the other two methods have separate pair scores',
          await page('return document.querySelectorAll(".popover .popover__list li").length === 9 && document.querySelectorAll(".popover .template__method").length === 2'))
        await shot('03l-enrolment-comparisons-light')
        nativeTheme.themeSource = 'dark'
        await shot('03l-enrolment-comparisons-dark')
        nativeTheme.themeSource = 'light'
        await click('Done')
      }
      await settings()
      await page(`window.__t.choose('עברית')`)
      await waitText('הגדרות')
      await home('מסך הבית')
      await openFingers()
      const leftHebrew = `document.querySelector('.hand__box[aria-label="יד שמאל"]')`
      await until(() => page(`return Boolean(${leftHebrew})`), 'the Hebrew hands')
      await page(`${leftHebrew}.querySelectorAll('button')[1].click()`)
      nextScan(captureFile(7, 3))
      await click('אימות (1:1)')
      await until(() => page(`return Boolean(document.querySelector('input[value="opencv-sift"]'))`), 'the Hebrew method cards')
      if (process.env.MBS_CHECK_LEARNED) await page(`document.querySelector('input[value="learned-pore"]').click()`)
      else if (process.env.MBS_CHECK_PORE) await page(`document.querySelector('input[value="pore-sift"]').click()`)
      await shot('03l-method-choice-hebrew')
      // H22 after the motion review: with reduced motion the result is drawn finished, and the lines that explain
      // it appear with the verdict by their fade alone, without rising or waiting. Chromium's own emulation sets it.
      if (process.env.MBS_CHECK_MATCH_VIEW) await reduce(true)
      await click('התחלת האימות')
      await waitText('נמצאה התאמה לטביעת האצבע', 90_000)
      if (process.env.MBS_CHECK_MATCH_VIEW) {
        const arrived = Date.now()
        await until(() => page(`return Boolean(document.querySelector('.match-stage[data-done]'))`), 'the result with reduced motion', 5_000)
        const settled = Date.now() - arrived
        check('with reduced motion the result is drawn finished, and its lines neither rise nor wait', settled < 600 && await page(`
          const lines = [...document.querySelectorAll('.match-later')]
          return document.querySelector('.match-headline h2.shown') !== null &&
            lines.every((line) => line.classList.contains('shown') && getComputedStyle(line).transitionDelay === '0s')`),
        `${settled} ms`)
        await reduce(false)
      }
      check('verification runs in Hebrew and right to left', await direction() === 'rtl')
      if (process.env.MBS_CHECK_PORE) check('Pore SIFT result is explained in Hebrew', await has('נקבוביות תואמות') && await has('סף זמני'))
      await shot('03g-verification-hebrew-light')
      nativeTheme.themeSource = 'dark'
      await shot('03g-verification-hebrew-dark')
      if (process.env.MBS_CHECK_MATCH_VIEW) {
        await stageSettled()
        check('the Hebrew stage keeps both captures in their own left and right', await page('return getComputedStyle(document.querySelector(".match-plates")).direction === "ltr"'))
        await page('document.querySelector(".match-stage").scrollIntoView({ block: "center" })')
        await shot('03m-matches-hebrew-dark')
      }
      nativeTheme.themeSource = 'light'
      await settings('הגדרות')
      await page(`window.__t.choose('English')`)
      await waitText('Settings')
      await home()
      await openFingers()
      await until(() => page(`return Boolean(${leftHand})`), 'the hands again')
      await page(`${leftHand}.querySelectorAll('button')[1].click()`)
      fs.writeFileSync(path.join(run, 'scanner.json'), JSON.stringify([{ hang: true }]))
      await click('Verify (1:1)')
      await click('Start verification')
      await waitText('Place your left index')
      await shot('03h-verification-capture')
      await click('Cancel')
      await waitText('Verification cancelled')
      check('cancelling a real stream ends the scanner wait', true)
      nextScan(captureFile(7, 3))
      await click('Try again')
      await waitText('Fingerprint matches', 90_000)
      check('a verification after cancellation completes', true)
      win.setContentSize(1024, 680)
      check('the result fits the minimum window width', await page('return document.documentElement.scrollWidth <= innerWidth'))
      await shot('03i-verification-small')
      win.setContentSize(1280, 820)
      await click('Back to the fingers')
      if (process.env.MBS_CHECK_IDENTIFY) {
        nextScan(captureFile(7, 3))
        await click('Identify (1:N)')
        await waitText('Search every enrolled finger')
        check('identification waits for an explicit start without selecting a finger',
          JSON.parse(fs.readFileSync(path.join(run, 'scanner.json'), 'utf8')).length === 1)
        await shot('03n-ready')
        await click('Start identification')
        await waitText('Match found', 90_000)
        check('1:N finds the callers finger in the real two-account gallery',
          await has('Your left index') && (await details()).includes('2 finger enrolments, 6 templates'))
        check('the ranking contains anonymous candidates without other account details',
          await has('Another registered user') && !await has('gallery-user') && !await has('gallery@example.org') &&
          await page('return document.querySelectorAll(".ranking li").length === 2'))
        await shot('03n-own-result-light')
        nativeTheme.themeSource = 'dark'
        await shot('03n-own-result-dark')
        nativeTheme.themeSource = 'light'
        // H45: the drawing shows the caller's own highest-ranked print, one line per point of its score.
        // Flow 2: the drawing is the result's stage, with as many threads as the own print's score.
        const ownDrawing = (rank: number) => page(`
          const row = [...document.querySelectorAll('.ranking li')].find((li) => li.innerText.includes('Your left index'))
          const score = Number(row?.querySelector('.ranking__score')?.textContent ?? -1)
          const stage = document.querySelector('.search-result .match-stage')
          return document.body.innerText.includes('Your left index, rank ${rank}') && score >= 0 && stage !== null &&
            Number(stage.dataset.pairs) === score
        `)
        if (process.env.MBS_CHECK_MATCH_VIEW) {
          check('the 1:N result draws the caller’s own leading print', await ownDrawing(1))
          await page('document.querySelector(".search-result .match-stage").scrollIntoView({ block: "center" })')
          await shot('03r-own-matches-light')
          await page('window.scrollTo(0, 0)')
        }
        nextScan(captureFile(2, 3))
        await click('Identify again')
        // The earlier result also says "Match found": the new one is awaited once the earlier has left.
        await until(() => page('return !document.querySelector(".search-result")'), 'the next identification')
        await waitText('Match found', 90_000)
        check('1:N can match a different account while keeping it anonymous',
          await page('return document.querySelector(".search-result").innerText.includes("Another registered user")'))
        await shot('03n-other-result')
        if (process.env.MBS_CHECK_MATCH_VIEW) {
          check('when another user leads, only the caller’s own print is drawn', await ownDrawing(2))
          await page('document.querySelector(".search-result .match-stage").scrollIntoView({ block: "center" })')
          await shot('03r-other-leads')
          await page('window.scrollTo(0, 0)')
        }
        nextScan(captureFile(4, 1))
        await click('Identify again')
        await waitText('No match found', 90_000)
        check('1:N saves a completed non-match', Boolean(await saved()))
        await shot('03n-not-found')
        fs.writeFileSync(path.join(run, 'scanner.json'), JSON.stringify([{ hang: true }]))
        await click('Identify again')
        await waitText('Place a finger')
        await shot('03n-capture-progress')
        await click('Cancel')
        await waitText('Identification cancelled')
        check('1:N cancellation ends the real streamed capture', !await has('The result and its encrypted capture were saved.'))
        await pause(300)
        nextScan(captureFile(7, 3))
        await click('Try again')
        await waitText('Match found', 90_000)
        check('1:N completes after cancellation', await has('Your left index'))
        if (process.env.MBS_CHECK_IDENTIFY_METHODS) {
          const poreRadio = 'document.querySelector(\'input[value="pore-sift"]\')'
          const learnedRadio = 'document.querySelector(\'input[value="learned-pore"]\')'
          const lastRun = () => {
            const trace = identifyRuns.at(-1)
            if (!trace) throw new Error('no identification ran')
            return trace
          }
          const preparation = () => lastRun().events.filter((event) => event.type === 'preparing_templates')
          await click('Change method')
          await until(() => page(`return Boolean(${poreRadio} && ${learnedRadio})`), 'the identification methods')
          check('identification disables the unavailable pore engines', await page(`return ${poreRadio}.disabled && ${learnedRadio}.disabled`))
          fs.writeFileSync(path.join(run, 'enable-pore'), 'yes')
          await until(async () => {
            const result = await serverClient.call('fingerprintMethods')
            // H71: SIFT + geometry runs in OpenCV SIFT's engine, so four methods are then available
            return result.ok && (result.data as { methods: { available: boolean }[] }).methods.filter((method) => method.available).length === 4
          }, 'all three engines to be configured')
          await click('Back to the fingers')
          await home()
          await openFingers()
          await click('Identify (1:N)')
          await until(() => page(`return ${poreRadio} && !${poreRadio}.disabled && ${learnedRadio} && !${learnedRadio}.disabled`), 'all three identification choices')
          nextScan(captureFile(7, 3))
          const count = identifyRuns.length
          await page(`${poreRadio}.click()`)
          check('choosing Pore SIFT does not start identification or the scanner',
            identifyRuns.length === count && JSON.parse(fs.readFileSync(path.join(run, 'scanner.json'), 'utf8')).length === 1)
          await shot('03n-pore-method-choice-light')
          nativeTheme.themeSource = 'dark'
          await shot('03n-pore-method-choice-dark')
          nativeTheme.themeSource = 'light'
          await click('Start identification')
          await waitText('Preparing Pore SIFT', 90_000)
          await until(() => preparation().some((event) => event.completed === 1), 'a completed pore template', 90_000)
          await shot('03n-pore-gallery-preparation')
          await click('Cancel')
          await waitText('Identification cancelled')
          check('cancelling 1:N gallery preparation leaves the scanner unused',
            JSON.parse(fs.readFileSync(path.join(run, 'scanner.json'), 'utf8')).length === 1 &&
            !lastRun().events.some((event) => event.type === 'identified'))
          await pause(350)
          await click('Try again')
          await waitText('Match found', 120_000)
          check('Pore SIFT prepares both accounts and finds the enrolled finger on retry',
            lastRun().algorithm === 'pore-sift' && preparation().at(-1)?.completed === 6 &&
            await has('Your left index') && await has('Match above 37') && await has('Matching pores') &&
            await has('provisional threshold'))
          await shot('03n-pore-identification-light')
          nextScan(captureFile(2, 3))
          await click('Identify again')
          await waitText('Match found', 90_000)
          check('Pore SIFT reuses prepared templates and finds another account anonymously',
            preparation().length === 0 && await page('return document.querySelector(".search-result").innerText.includes("Another registered user")'))
          await click('Change method')
          await until(() => page(`return ${learnedRadio} && !${learnedRadio}.disabled`), 'the Pore CNN choice')
          check('the change-method shortcut keeps the previous choice until it is changed', await page(`return ${poreRadio}.checked`))
          // H59: Pore CNN searches the same capture again instead of a new scan.
          check('the search\'s capture is offered to another method', await has('The capture from') && await has('already compared'))
          await page(`${learnedRadio}.click()`)
          await shot('03s-capture-again-identification')
          const scans = JSON.parse(fs.readFileSync(path.join(run, 'scanner.json'), 'utf8')).length
          await click('Compare the same capture')
          await waitText('Match found', 90_000)
          check('Pore CNN prepares its own gallery and shows its threshold and ranking',
            lastRun().algorithm === 'learned-pore' && preparation().at(-1)?.completed === 6 &&
            await has('Pore CNN') && await has('Match above 21') && await has('Matching pores') &&
            await page('return document.querySelector(".search-result").innerText.includes("Another registered user")'))
          check('Pore CNN searches the same capture again without the scanner (H59)',
            typeof lastRun().captureFrom === 'string' &&
            JSON.parse(fs.readFileSync(path.join(run, 'scanner.json'), 'utf8')).length === scans &&
            /The same capture as at .*\(Pore SIFT\)\./.test(await details()))
          await shot('03n-learned-identification-light')
          nextScan(captureFile(4, 1))
          await click('Identify again')
          await waitText('No match found', 90_000)
          check('Pore CNN records a non-match and reuses prepared templates',
            preparation().length === 0 && Boolean(await saved()))
        }
        await settings()
        await page(`window.__t.choose('עברית')`)
        await home('מסך הבית')
        await openFingers()
        nextScan(captureFile(2, 3))
        await click('זיהוי (1:N)')
        if (process.env.MBS_CHECK_IDENTIFY_METHODS) {
          const radio = 'document.querySelector(\'input[value="learned-pore"]\')'
          await until(() => page(`return ${radio} && !${radio}.disabled`), 'the Pore CNN choice in Hebrew')
          await page(`${radio}.click()`)
        }
        await click('התחלת הזיהוי')
        await waitText('נמצאה התאמה', 90_000)
        check('1:N is anonymous and right to left in Hebrew', await direction() === 'rtl' && await has('משתמש רשום אחר'))
        if (process.env.MBS_CHECK_IDENTIFY_METHODS) check('the Hebrew result shows the selected method, pore score and threshold',
          await has('Pore CNN') && await has('נקבוביות תואמות') && await has('התאמה מעל 21'))
        check('the Hebrew identification keeps the 1:N notation left to right', await page(`const notation = document.querySelector('.search-result .eyebrow bdi'); return notation?.textContent === '1:N' && getComputedStyle(notation).direction === 'ltr'`))
        await shot('03n-result-hebrew-light')
        nativeTheme.themeSource = 'dark'
        await shot('03n-result-hebrew-dark')
        win.setContentSize(1024, 680)
        check('1:N results fit the minimum window width', await page('return document.documentElement.scrollWidth <= innerWidth'))
        await shot('03n-result-hebrew-small')
        win.setContentSize(1280, 820)
        nativeTheme.themeSource = 'light'
        await settings('הגדרות')
        await page(`window.__t.choose('English')`)
        await home()
        await openFingers()
        await until(() => page(`return Boolean(${leftHand})`), 'the fingers after identification')
        await page(`${leftHand}.querySelectorAll('button')[1].click()`)
      }
      // H33, H35 (step 0, b1): reloading the page during an enrolment cancels it in the main process, so the
      // scanner's wait ends at once (the stand-in scanner writes scanner.closed when its input is closed) and the
      // next enrolment finds the scanner free.
      const closedMark = path.join(run, 'scanner.closed')
      fs.rmSync(closedMark, { force: true })
      fs.writeFileSync(path.join(run, 'scanner.json'), JSON.stringify([{ hang: true }]))
      await click('Enrol again')
      await waitText('Place your left index')
      await shot('03c-enrolment-waiting')
      check('an enrolment waits for the finger before the reload', !fs.existsSync(closedMark))
      const reloadedDuringEnrolment = loaded()
      const reloadAt = Date.now()
      win.webContents.reload()
      await reloadedDuringEnrolment
      await page(HELPERS)
      await until(() => fs.existsSync(closedMark), 'the scanner wait to end after the reload', 10_000)
      check('a reload during an enrolment ends the scanner wait at once', Date.now() - reloadAt < 10_000, `${Date.now() - reloadAt} ms`)
      await until(() => page(`return Boolean(${leftHand})`), 'the fingers after the reload')
      await page(`${leftHand}.querySelectorAll('button')[1].click()`)
      const againSteps = captureFiles.filter((name) => /_f07_p[123]_.*\.png$/.test(name)).sort()
        .flatMap((name) => [{ wait: 'finger', file: path.join(captures, name) }, { wait: 'lift' }])
      fs.writeFileSync(path.join(run, 'scanner.json'), JSON.stringify(againSteps.slice(0, -1)))
      await click('Enrol again')
      await waitText('How it is stored', 90_000)
      check('an enrolment after the reload finds the scanner free and completes', !await has('busy'))
      await click('Why it was accepted')
      await click('Done')
      await waitText('Enrol again')
      await page(`window.__t.named('Delete this finger’s enrolment').click()`)
      await waitText('Delete the enrolment of the left index?')
      await shot('03c-delete-confirm')
      await click('Delete')
      await waitText('The enrolment of the left index was deleted')
      check('a finger’s enrolment is deleted after a confirmation (H34)', await has('Enrol this finger'))
      await home()
      await waitText('Not enrolled yet')
      const none = await page(`return document.body.innerText.split('Not enrolled yet').length - 1`)
      check('after the deletion no modality is enrolled', none === 3, none)
    }

    // 3c. The face (H48 to H53) in Light Table 3, flow 4 (2026-12-01), when the throwaway server has the real face engine
    // (MBS_CHECK_FACE). The camera is Chromium's synthetic one, which shows no face: the glass must open it, have the
    // engine look at its frames and keep the take off. Enrolling a real face and its results are the researcher's
    // manual check; the results are also the client's tests.
    if (server.face) {
      const video = `document.querySelector('.camera-glass__frame video')`
      const menuItem = (label: string) => page(`
        const item = [...document.querySelectorAll('[role=menuitem]')].find((b) => b.querySelector('.pill-menu__label')?.textContent === ${JSON.stringify(label)})
        if (!item) return false
        item.click()
        return true`)
      const openMenu = async (pill: string, item: string) => {
        await click(pill)
        await until(() => menuItem(item), `the menu item ${item}`)
      }
      const aboutFace = async (label: string) => {
        await until(() => page(`return Boolean(window.__t.named(${JSON.stringify(label)}))`), label)
        await page(`window.__t.named(${JSON.stringify(label)}).click()`)
        await until(() => page(`return Boolean(document.querySelector('.popover'))`), 'the face’s info')
        const text = await page(`return document.querySelector('.popover').innerText`)
        await page(`window.__t.named(${JSON.stringify(label)}).click()`)
        await pause(250)
        return text as string
      }
      await waitText('Not enrolled yet')
      await record()
      await openTile('face')
      await waitText('Enrol my face')
      const flight = (await recorded()).flat().filter((ran) => ran.part.endsWith(' face')).map((ran) => ran.part)
      check('the home’s face tile flies to the face’s page (flow 4)', flight.includes('old face') && flight.includes('new face'), flight)
      const about = await aboutFace('About the face')
      check('the face’s page offers only the enrolment, SFace and its threshold behind its info control (H15, H48, flow 4)',
        about.includes('Accepts above 0.363') && about.includes('99.4%') && !(await has('Verify (1:1)')), about)
      const pageWords = await words()
      check('the face’s page has few words at rest (flow 4)', pageWords.all <= 25, pageWords)
      await shot('h48-a-face-light')
      nativeTheme.themeSource = 'dark'
      await shot('h48-a-face-dark')
      nativeTheme.themeSource = 'light'
      await record()
      await click('Enrol my face')
      await waitText('Look at the camera', 30_000)
      const grown = (await recorded()).flat().filter((ran) => ran.part.endsWith(' face')).map((ran) => ran.part)
      await pause(1500)
      const glass = await page(`
        const element = ${video}
        const take = window.__t.button('Take the image') ?? [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Take the image')
        return { width: element.videoWidth, height: element.videoHeight, playing: !element.paused, mirrored: getComputedStyle(element).transform,
                 disabled: take.disabled, title: document.querySelector('.scan__title').innerText.trim(),
                 file: document.querySelector('[data-testid=face-file]') !== null }`)
      check('the page’s ring grows into the camera’s glass, which opens the camera at 1280 x 720, mirrored (H48, flow 4)',
        grown.includes('old face') && grown.includes('new face') && glass.width === 1280 && glass.height === 720 && glass.playing &&
        glass.mirrored === 'matrix(-1, 0, 0, 1, 0, 0)', { grown, glass })
      check('the engine answers the live frames: no face in the synthetic picture, so no image can be taken, and no file',
        glass.disabled === true && glass.title === 'Look at the camera' && !glass.file, glass)
      const enrolWords = await words()
      check('the enrolment has few words at rest (flow 4)', enrolWords.all <= 30, enrolWords)
      await shot('h48-b-face-camera-light')
      nativeTheme.themeSource = 'dark'
      await shot('h48-b-face-camera-dark')
      nativeTheme.themeSource = 'light'
      await click('Cancel')
      await waitText('Enrol my face')
      check('cancelling stops the camera', await page(`return ${video} === null`))
      // H51, H53: an enrolment of synthetic numbers (no image of a person) opens Verify's and Identify's menus: the
      // camera or an image file. The camera's glass takes no file; the file's plate takes a dragged image, and an image
      // without a face is refused with its reason, its checks behind the glass's info control.
      fs.writeFileSync(path.join(run, 'seed-face'), 'dana')
      await until(() => fs.existsSync(path.join(run, 'seed-face.done')), 'the seeded face enrolment', 20_000)
      check('the throwaway server seeded a synthetic face enrolment (H51)',
        fs.readFileSync(path.join(run, 'seed-face.done'), 'utf8') === 'ok', fs.readFileSync(path.join(run, 'seed-face.done'), 'utf8'))
      await home()
      await pause(500)
      await openTile('face')
      await waitText('Enrol again', 20_000)
      await click('Verify (1:1)')
      await until(() => page(`return document.querySelectorAll('[role=menuitem]').length === 2`), 'Verify’s menu')
      const items = await page(`return [...document.querySelectorAll('[role=menuitem] .pill-menu__label')].map((l) => l.textContent)`)
      check('Verify opens a menu of the camera or an image file, with no camera yet (H40, H53, flow 4)',
        JSON.stringify(items) === '["Camera","Image file"]' && (await page(`return ${video} === null`)), items)
      await shot('h53-a-menu-light')
      nativeTheme.themeSource = 'dark'
      await shot('h53-a-menu-dark')
      nativeTheme.themeSource = 'light'
      await until(() => menuItem('Camera'), 'the menu item Camera')
      await waitText('Look at the camera', 30_000)
      check('the camera’s glass offers no file (H53)', await page(`return document.querySelector('[data-testid=face-file]') === null`))
      const captureWords = await words()
      check('the capture has few words at rest (flow 4)', captureWords.all <= 30, captureWords)
      await click('Cancel')
      await waitText('Enrol again')
      await openMenu('Verify (1:1)', 'Image file')
      await waitText('Choose an image')
      check('the file’s plate takes a file and opens no camera (H53)',
        (await has('Choose an image file')) && (await page(`return ${video} === null`)))
      await shot('h53-b-file-screen')
      await page(`
        const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480
        const context = canvas.getContext('2d'); context.fillStyle = '#808080'; context.fillRect(0, 0, 640, 480)
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
        const transfer = new DataTransfer(); transfer.items.add(new File([blob], 'grey.png', { type: 'image/png' }))
        window.__transfer = transfer
        window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: transfer, bubbles: true, cancelable: true }))`)
      await pause(300)
      const target = await has('Drop the image')
      await shot('h53-c-dragging')
      await page(`window.dispatchEvent(new DragEvent('drop', { dataTransfer: window.__transfer, bubbles: true, cancelable: true }))`)
      await waitText('This image cannot be used', 20_000)
      const checks = await aboutFace('The image’s checks')
      check('a dropped image without a face is refused with its reason, its checks behind the glass’s info (H51, H53, flow 4)',
        target && (await has('It needs exactly one face')) && checks.includes('A JPEG or PNG image: PNG') &&
        checks.includes('640 × 480 pixels') && checks.includes('One face: 0 found') && (await has('Choose another image')), checks)
      await shot('h53-d-refused')
      await click('Cancel')
      await waitText('Enrol again')
      await openMenu('Identify (1:N)', 'Image file')
      await waitText('Choose an image')
      check('Identify opens the same menu (H53)', await has('Identification (1:N)'))
      await click('Cancel')
      await waitText('Enrol again')
      await click('Enrol again')
      await waitText('Look at the camera', 30_000)
      check('enrolment offers no file (H27, H53)', !(await has('Choose an image file')) &&
        (await page(`return document.querySelector('[data-testid=face-file]') === null`)))
      await click('Cancel')
      await waitText('Enrol again')
      // The seeded enrolment is deleted from its glass popover, so the Hebrew steps start from a face that is not enrolled.
      await page(`window.__t.named('Delete the face enrolment').click()`)
      await until(() => page(`return Boolean(document.querySelector('[role=alertdialog] button.danger'))`), 'the deletion’s popover')
      await page(`document.querySelector('[role=alertdialog] button.danger').click()`)
      await waitText('The face enrolment was deleted')
      // Hebrew, right to left, through the account's language and a reload (the address keeps the screen).
      await page(`await window.mbs.call('changeLanguage', { language: 'he' })`)
      let reloaded = loaded()
      win.webContents.reload()
      await reloaded
      await page(HELPERS)
      await waitText('רישום הפנים שלי', 20_000)
      check('the face’s page in Hebrew is right to left (H31, H48)', (await direction()) === 'rtl' &&
        (await aboutFace('על הפנים')).includes('מקבל מעל 0.363'))
      await shot('h48-c-face-hebrew-light')
      await click('רישום הפנים שלי')
      await waitText('מסתכלים למצלמה', 30_000)
      check('the Hebrew glass guides in Hebrew', await has('רישום · פנים'))
      nativeTheme.themeSource = 'dark'
      await shot('h48-d-face-camera-hebrew-dark')
      nativeTheme.themeSource = 'light'
      await click('ביטול')
      await waitText('רישום הפנים שלי')
      await page(`await window.mbs.call('changeLanguage', { language: 'en' })`)
      reloaded = loaded()
      win.webContents.reload()
      await reloaded
      await page(HELPERS)
      await waitText('Enrol my face', 20_000)
      await home()
      await waitText('Not enrolled yet')
    }

    // 3d. The voice (H54 to H57) in Light Table 3, flow 4 (2026-12-01), when the throwaway server has the real voice
    // engine (MBS_CHECK_VOICE). The microphone is Chromium's synthetic one, playing a synthetic recording in a loop
    // (MBS_CHECK_VOICE_WAV: tones in bursts, never a person's voice), so its recordings pass the checks and match each
    // other: the check enrols that synthetic voice through the real engine, verifies and identifies it from the
    // microphone and from files, and deletes the enrolment again.
    if (server.voice) {
      const voiceItem = (label: string) => page(`
        const item = [...document.querySelectorAll('[role=menuitem]')].find((b) => b.querySelector('.pill-menu__label')?.textContent === ${JSON.stringify(label)})
        if (!item) return false
        item.click()
        return true`)
      const voiceMenu = async (pill: string, item: string) => {
        await click(pill)
        await until(() => voiceItem(item), `the menu item ${item}`)
      }
      const aboutVoice = async (label: string) => {
        await until(() => page(`return Boolean(window.__t.named(${JSON.stringify(label)}))`), label)
        await page(`window.__t.named(${JSON.stringify(label)}).click()`)
        await until(() => page(`return Boolean(document.querySelector('.popover'))`), 'the voice’s info')
        const text = await page(`return document.querySelector('.popover').innerText`)
        await page(`window.__t.named(${JSON.stringify(label)}).click()`)
        await pause(250)
        return text as string
      }
      const flew = async (ms?: number) => (await recorded(ms)).flat().filter((ran) => ran.part.endsWith(' voice')).map((ran) => ran.part)
      const listening = () => until(() => page(`return Boolean(document.querySelector('.voice-glass__level'))`), 'the microphone', 30_000)
      const title = (): Promise<string> => page(`return document.querySelector('.scan__title')?.innerText.trim() ?? ''`)
      const titled = async (text: string) => {
        for (let n = 0; n < 30 && (await title()) !== text; n += 1) await pause(100)
        return title()
      }
      // A new screen's own listeners (the window's drag and drop) start once its change of screen is over, as React runs
      // its effects; the file's pill takes the focus at the same moment.
      const fileReady = () => until(() => page(`return document.activeElement?.textContent === 'Choose a recording file'`), 'the file’s plate')
      const settled = (what: string) => until(() => page(`return Boolean(document.querySelector('.voice-result .pair-stage[data-done]'))`), what, 60_000)
      const playable = (): Promise<number> => page(`return [...document.querySelectorAll('button.voice-plate')].filter((b) => !b.disabled).length`)
      const dropFile = async (file: string, name: string, type: string) => {
        const encoded = fs.readFileSync(file).toString('base64')
        await page(`const bytes = Uint8Array.from(atob(${JSON.stringify(encoded)}), (c) => c.charCodeAt(0))
          const transfer = new DataTransfer(); transfer.items.add(new File([bytes], ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} }))
          window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: transfer, bubbles: true, cancelable: true }))
          window.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }))`)
      }
      await waitText('Not enrolled yet')
      await record()
      await openTile('voice')
      await waitText('Enrol my voice')
      const flight = await flew()
      check('the home’s voice tile flies to the voice’s page (flow 4)', flight.includes('old voice') && flight.includes('new voice'), flight)
      const about = await aboutVoice('About the voice')
      check('the voice’s page offers only the enrolment, ECAPA-TDNN and its threshold behind its info control (H15, H54, flow 4)',
        about.includes('Accepts above 0.25') && about.includes('0.80%') && !(await has('Verify (1:1)')), about)
      const pageWords = await words()
      check('the voice’s page has few words at rest (flow 4)', pageWords.all <= 25, pageWords)
      await shot('h54-a-voice-light')
      nativeTheme.themeSource = 'dark'
      await shot('h54-a-voice-dark')
      nativeTheme.themeSource = 'light'
      await record()
      await click('Enrol my voice')
      await listening()
      const grown = await flew(0)
      // The level follows the synthetic recording's bursts: its highest over a second, sampled every 100 ms.
      let loudest = 0
      for (let n = 0; n < 12; n += 1) {
        await pause(100)
        loudest = Math.max(loudest, await page(`return Number(document.querySelector('.voice-glass__level')?.style.getPropertyValue('--level') || 0)`))
      }
      const glass = await page(`
        const frame = document.querySelector('.voice-glass__frame')
        return { level: ${loudest},
                 quote: document.querySelector('.scan__title').classList.contains('is-quote'),
                 rim: getComputedStyle(frame, '::after').opacity, row: getComputedStyle(document.querySelector('.voice-glass__row')).direction,
                 file: document.querySelector('[data-testid=voice-file]') !== null }`)
      const first = await titled('The sun rises over the hills, and the wind blows in from the sea.')
      check('the page’s ring grows into the microphone’s glass; its first bar follows the microphone, its rim is not red yet (H54, flow 4)',
        grown.includes('old voice') && grown.includes('new voice') && glass.level > 0.06 && glass.rim === '0' && glass.row === 'ltr' && !glass.file,
        { grown, glass })
      check('the enrolment’s headline is the sentence to read (H54, flow 4)',
        glass.quote && first === 'The sun rises over the hills, and the wind blows in from the sea.', first)
      const inputs: string[] = await page(`return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput').map((d) => d.label)`)
      check('the page sees the microphones, and the permission is audio only for the voice (H54)', inputs.length > 0 && inputs.every((label) => label !== ''), inputs)
      const enrolWords = await words()
      check('the enrolment has few words at rest beside its sentence (flow 4)', enrolWords.all <= 36, enrolWords)
      await shot('h54-b-voice-glass-light')
      nativeTheme.themeSource = 'dark'
      await shot('h54-b-voice-glass-dark')
      nativeTheme.themeSource = 'light'
      const sentences: string[] = []
      for (let n = 1; n <= 3; n += 1) {
        await until(() => page(`return Boolean(window.__t.button('Record'))`), 'the Record pill', 30_000)
        sentences.push(await title())
        if (n === 3) await record()
        await click('Record')
        if (n === 1) {
          await pause(2000)
          const recording = await page(`
            const frame = document.querySelector('.voice-glass__frame')
            return { state: document.querySelector('.voice-glass').dataset.state, rim: getComputedStyle(frame, '::after').opacity,
                     bars: (document.querySelector('.voice-glass__bars path')?.getAttribute('d') ?? '').split('M').length - 1 }`)
          check('while it records, the glass’s rim is the sensor’s and the bars are drawn as the samples come (H22, flow 4)',
            recording.state === 'recording' && Number(recording.rim) > 0.5 && recording.bars > 10 && recording.bars < 100, recording)
          await shot('h54-c-voice-recording-light')
          nativeTheme.themeSource = 'dark'
          await shot('h54-c-voice-recording-dark')
          nativeTheme.themeSource = 'light'
        }
        if (n < 3) await waitText(`Recording ${n} kept`, 30_000)
      }
      check('each recording reads another sentence (H54)', new Set(sentences).size === 3, sentences)
      await until(() => page(`return Boolean(document.querySelector('.voice-stored .stored-plate'))`), 'the stored enrolment', 60_000)
      const plates = await flew(1500)
      const stored = await page(`return {
        plates: document.querySelectorAll('.voice-stored .stored-plate').length,
        rings: document.querySelectorAll('.voice-stored .stored-plate .value-ring path').length,
        line: document.querySelector('.voice-stored .flow__line').textContent }`)
      check('three synthetic recordings enrol the voice through the real engine and fly from the tray to the stored enrolment, each inside its ring (H54, flow 4)',
        stored.plates === 3 && stored.rings === 3 && stored.line === '3 recordings, 192 features each' &&
        plates.filter((part) => part === 'new voice').length >= 3 && (await playable()) === 3, { stored, plates })
      const storedAbout = await aboutVoice('About this enrolment')
      check('the stored enrolment’s pairs and what is stored are behind its info control (H54, flow 4)',
        storedAbout.includes('Stored: 3 recordings, each sealed with AES-256-GCM, and 3 embeddings of 192 numbers each') &&
        (storedAbout.match(/above the threshold/g) ?? []).length === 3, storedAbout)
      const storedWords = await words()
      check('the stored enrolment has few words at rest (flow 4)', storedWords.all <= 25, storedWords)
      await shot('h54-d-voice-stored-light')
      nativeTheme.themeSource = 'dark'
      await shot('h54-d-voice-stored-dark')
      nativeTheme.themeSource = 'light'
      await click('Done')
      await waitText('Enrol again', 10_000)
      check('the voice page shows the new enrolment (H54)', (await has('Since')) &&
        (await page(`return Boolean(window.__t.named('Delete the voice enrolment'))`)))
      // H55: verification of the same synthetic microphone through the real engine, from the menu of Verify.
      await click('Verify (1:1)')
      await until(() => page(`return document.querySelectorAll('[role=menuitem]').length === 2`), 'Verify’s menu')
      const items = await page(`return [...document.querySelectorAll('[role=menuitem] .pill-menu__label')].map((l) => l.textContent)`)
      check('Verify opens a menu of the microphone or a recording file, with no microphone yet (H40, H53, flow 4)',
        JSON.stringify(items) === '["Microphone","Recording file"]' && (await page(`return document.querySelector('.voice-glass') === null`)), items)
      await record()
      await until(() => voiceItem('Microphone'), 'the menu item Microphone')
      await listening()
      const opened = await flew(0)
      const last = await titled('The numbers seven, four and nine are written on the board.')
      check('the page’s ring grows into the glass, which reads the last sentence (H55, flow 4)',
        opened.includes('new voice') && last === 'The numbers seven, four and nine are written on the board.', { opened, last })
      check('the microphone’s glass offers no file (H53)', await page(`return document.querySelector('[data-testid=voice-file]') === null`))
      const captureWords = await words()
      check('the capture has few words at rest beside its sentence (flow 4)', captureWords.all <= 34, captureWords)
      await shot('h55-a-voice-capture-light')
      await record()
      await click('Record')
      await settled('the verification')
      const landed = await flew(0)
      const verified = await page(`return {
        heading: document.querySelector('.match-headline h2')?.textContent,
        figure: document.querySelector('.match-count strong')?.textContent,
        features: document.querySelector('.product-ring__label')?.textContent }`)
      check('the synthetic voice is verified through the real engine: the new recording flies to the result, both play, and the products sum to the score (H55, flow 4)',
        verified.heading === 'Your voice matches' && /^0\.\d{3}$/.test(verified.figure ?? '') && verified.features === '192 features compared' &&
        landed.includes('new voice') && (await playable()) === 2, { verified, landed })
      const verifyDetails = await details()
      check('the result’s comparisons and source are behind its info control (H55, flow 4)',
        (verifyDetails.match(/Enrolled recording [123]/g) ?? []).length === 3 && verifyDetails.includes('Source: the microphone.'), verifyDetails)
      await until(() => has('The result was saved'), 'the saved toast', 8_000)
      const resultWords = await words()
      check('the 1:1 result has few words at rest (flow 4)', resultWords.all <= 34, resultWords)
      await shot('h55-b-voice-verified-light')
      nativeTheme.themeSource = 'dark'
      await shot('h55-b-voice-verified-dark')
      nativeTheme.themeSource = 'light'
      await click('Back')
      await waitText('Enrol again')
      // H56: identification of the same synthetic microphone: found, its own enrolment first and beside the new one.
      await voiceMenu('Identify (1:N)', 'Microphone')
      await listening()
      await click('Record')
      await settled('the identification')
      const identified = await page(`return {
        heading: document.querySelector('.search-result__head')?.textContent,
        rows: [...document.querySelectorAll('.ranking li')].map((li) => li.textContent) }`)
      const identifyDetails = await details()
      check('the synthetic voice is identified through the real engine, its own enrolment first, both recordings playable (H56, flow 4)',
        identified.heading === 'A match was found' && identified.rows.length === 1 && (identified.rows[0] ?? '').startsWith('1Your voice') &&
        (await playable()) === 2 && identifyDetails.includes('One voice enrolment, 3 recordings, in this search.'), { identified, identifyDetails })
      const foundWords = await words()
      check('the 1:N result has few words at rest (flow 4)', foundWords.all <= 48, foundWords)
      await shot('h56-a-voice-identified-light')
      nativeTheme.themeSource = 'dark'
      await shot('h56-a-voice-identified-dark')
      nativeTheme.themeSource = 'light'
      await click('Back')
      await waitText('Enrol again')
      // H57: recording files, the synthetic voice as an MP3 of 44.1 kHz and two channels (made from the synthetic WAV)
      // and an 8 kHz copy that its header refuses; never a person's voice. A file is dropped on the window.
      const voiceWav = process.env.MBS_CHECK_VOICE_WAV
      if (!voiceWav) throw new Error('the voice steps need MBS_CHECK_VOICE_WAV')
      const mp3 = path.join(path.dirname(voiceWav), 'voice-synthetic.mp3')
      const narrow = path.join(path.dirname(voiceWav), 'voice-synthetic-8k.wav')
      await voiceMenu('Verify (1:1)', 'Recording file')
      await waitText('Choose a recording')
      await fileReady()
      check('the file’s plate takes a file and opens no microphone (H57)',
        (await has('Choose a recording file')) && (await page(`return document.querySelector('.voice-glass__level') === null`)))
      await shot('h57-a-voice-file-light')
      await dropFile(mp3, 'synthetic.mp3', 'audio/mpeg')
      await settled('the verification of a file')
      const fileDetails = await details()
      check('the synthetic voice from an MP3 file is verified through the real engine, with its source (H57, flow 4)',
        (await page(`return document.querySelector('.match-headline h2')?.textContent`)) === 'Your voice matches' && (await playable()) === 2 &&
        fileDetails.includes('Source: a recording file, MP3, 44.1 kHz, 2 channels, 10.0 seconds; compared at 16 kHz, one channel.'), fileDetails)
      await shot('h57-b-voice-file-verified-light')
      await click('Back')
      await waitText('Enrol again')
      await voiceMenu('Identify (1:N)', 'Recording file')
      await waitText('Choose a recording')
      await fileReady()
      await dropFile(narrow, 'phone.wav', 'audio/wav')
      await waitText('This recording cannot be used', 30_000)
      const narrowChecks = await aboutVoice('The recording’s checks')
      check('an 8 kHz file is refused by its header: its reason in the column, its checks behind the glass’s info (H57, flow 4)',
        (await has('Its sample rate is too low: 16 kHz or more is needed')) && narrowChecks.includes('Sample rate: 8 kHz; 16 to 192 kHz needed') &&
        (await has('Choose another recording')), narrowChecks)
      await shot('h57-c-voice-file-refused-light')
      await dropFile(mp3, 'synthetic.mp3', 'audio/mpeg')
      await settled('the identification of a file')
      const fileFound = await page(`return [...document.querySelectorAll('.ranking li')].map((li) => li.textContent)`)
      check('the synthetic voice from an MP3 file is identified through the real engine, its own enrolment first (H57, flow 4)',
        (fileFound[0] ?? '').startsWith('1Your voice') && (await details()).includes('Source: a recording file, MP3, 44.1 kHz'), fileFound)
      await shot('h57-d-voice-file-identified-light')
      await click('Back')
      await waitText('Enrol again')
      // Hebrew, right to left, through the account's language and a reload; the bars still run left to right.
      await page(`await window.mbs.call('changeLanguage', { language: 'he' })`)
      let reloaded = loaded()
      win.webContents.reload()
      await reloaded
      await page(HELPERS)
      await waitText('רישום מחדש', 20_000)
      check('the voice’s page in Hebrew is right to left (H31, H54)', (await direction()) === 'rtl' &&
        (await aboutVoice('על הקול')).includes('מקבל מעל 0.25'))
      await click('רישום מחדש')
      await listening()
      const hebrew = await page(`return { row: getComputedStyle(document.querySelector('.voice-glass__row')).direction }`)
      check('the Hebrew enrolment reads the first Hebrew sentence, its bars left to right (H31, H54, flow 4)',
        (await titled('השמש זורחת מעל הגבעות, והרוח נושבת מן הים.')) === 'השמש זורחת מעל הגבעות, והרוח נושבת מן הים.' && (await has('רישום · קול')) && hebrew.row === 'ltr', hebrew)
      await shot('h54-e-voice-hebrew-light')
      nativeTheme.themeSource = 'dark'
      await shot('h54-e-voice-hebrew-dark')
      nativeTheme.themeSource = 'light'
      await click('ביטול')
      await waitText('רישום מחדש')
      await page(`await window.mbs.call('changeLanguage', { language: 'en' })`)
      reloaded = loaded()
      win.webContents.reload()
      await reloaded
      await page(HELPERS)
      await waitText('Enrol again', 20_000)
      // The synthetic voice is deleted from its glass popover, so the later steps see no enrolment.
      await page(`window.__t.named('Delete the voice enrolment').click()`)
      await until(() => page(`return Boolean(document.querySelector('[role=alertdialog] button.danger'))`), 'the deletion’s popover')
      await page(`document.querySelector('[role=alertdialog] button.danger').click()`)
      await waitText('The voice enrolment was deleted', 10_000)
      check('the synthetic voice enrolment is deleted again (H54)', await has('Not enrolled yet'))
      await home()
      await waitText('Not enrolled yet')
    }

    // 4. The account's theme, the opposite of Windows' setting here, kept across a reload; its language.
    const other = nativeTheme.shouldUseDarkColors ? 'light' : 'dark'
    await settings()
    await waitText('Appearance')
    const settingsRest = await atSmallest()
    check('the settings fit 1024 x 680 without scrolling, with about 25 words at rest', settingsRest.fits && settingsRest.all <= 30, settingsRest)
    await record()
    await press(`[...document.querySelectorAll('[role=radio]')].find((r) => r.textContent === ${JSON.stringify(other === 'dark' ? 'Dark' : 'Light')})`)
    await until(() => nativeTheme.themeSource === other, `the ${other} theme`)
    const spread = await recorded()
    check('a theme chosen by the pointer spreads in a circle from it over the whole window (flow 6)',
      spread.length === 1 && ran(spread[0], 'new', 'whole-reveal', 520), spread)
    const dark = await page(`return matchMedia('(prefers-color-scheme: dark)').matches`)
    check(`choosing ${other} turns the window ${other}`, dark === (other === 'dark'))
    await shot(`04-settings-${other}`)
    const reloaded = loaded()
    win.webContents.reload()
    await reloaded
    await page(HELPERS)
    await waitText('Appearance')
    check('a reload keeps the session and the screen', true)
    check('the account keeps its theme after the reload', nativeTheme.themeSource === other, nativeTheme.themeSource)
    await record()
    await press(`[...document.querySelectorAll('[role=radio]')].find((r) => r.textContent === 'עברית')`)
    await waitText('מראה')
    const crossing = await recorded()
    check("a language chosen by the pointer changes the window's words in place, old and new crossing at once (flow 6)",
      crossing.length === 1 && ran(crossing[0], 'old', 'words-out', 280, 0) && ran(crossing[0], 'new', 'words-in', 280, 0), crossing)
    await until(() => win.getTitle() === 'מערכת הזיהוי', 'the Hebrew title').catch(() => {})
    check('Hebrew in the settings turns every screen right to left (H31)', (await direction()) === 'rtl' &&
      win.getTitle() === 'מערכת הזיהוי', win.getTitle())
    await shot(`04b-settings-hebrew-${other}`)
    await page(`window.__t.choose('English')`)
    await waitText('Appearance')
    // The password is changed in the settings (H28), on a screen of their own since flow 6, which moves forward from them.
    await record()
    await click('Change the password')
    await headline('Change your password')
    const toPassword = await recorded(500)
    check("the settings' password screen moves forward from them", toPassword.length === 1 &&
      ran(toPassword[0], 'new', 'vt-arrive', 300, 50) && (await page(`return document.documentElement.dataset.route`)) === 'forward', toPassword)
    await fill('Current password', 'Dana password 1')
    await fill('New password', 'Dana new password 2')
    await fill('New password again', 'Dana new password 2')
    const passwordRest = await atSmallest()
    check("the password's screen fits 1024 x 680, its rules shown", passwordRest.fits, passwordRest)
    await shot(`04c-settings-password-${other}`)
    await click('Change the password')
    await waitText('The password was changed')
    await headline('dana')
    check('the settings replace the password, return with a toast, and the session goes on', serverClient.signedIn &&
      (await page(`return Boolean(document.querySelector('.toast'))`)))
    await home()
    await waitText('Hello, dana')
    await shot(`05-home-${other}`)
    const drawnEnglish = await drawnMidway(`window.__t.button('Settings').click()`)
    await until(() => page(`return location.hash === '#/settings' && Boolean(document.querySelector('.settings__rows [role=radio]'))`), 'the settings')
    check('a change of screen is drawn mid-way, not an empty window', drawnEnough(drawnEnglish), drawnEnglish)

    // 5. Sign-out returns to sign-in, in Windows' setting again: one view transition, in which the screen steps back, the
    // bar rises away and sign-in arrives (the gate, Light Table 3).
    await record()
    await signOutWith('Sign out')
    await waitText(signInPage)
    await until(() => nativeTheme.themeSource === 'system', "Windows' setting")
    check("sign-out returns to sign-in and to Windows' setting", !serverClient.signedIn)
    const leaving = await recorded()
    check("sign-out is one view transition: the screen steps back, the bars cross, the mark flies back to the stage while the name takes its place, sign-in arrives",
      leaving.length === 1 && ran(leaving[0], 'old', 'vt-gate-leave', 200) && ran(leaving[0], 'old app-bar', 'vt-fade-out', 160) &&
      ran(leaving[0], 'new app-bar', 'vt-fade-in', 240, 80) && ran(leaving[0], 'new mark', '-ua-view-transition-fade-in', 420) &&
      ran(leaving[0], 'old name', '-ua-view-transition-fade-out', 420) && ran(leaving[0], 'new name', '-ua-view-transition-fade-in', 420) &&
      ran(leaving[0], 'new', 'vt-gate-arrive', 420, 80) && (await page(`return Boolean(document.querySelector('.gate-plate .mark'))`)), leaving)

    // 6. Password recovery by email (H32): the outbox's link opens the new-password screen. The screens before sign-in
    // change as the frame's do: the one before leaves at once, the next arrives from its side.
    await record()
    await click('Forgot your password?')
    await headline('Forgot your password?')
    const recovery = await recorded(500)
    check('a screen before sign-in leaves at once and the next arrives from its side',
      recovery.length === 1 && ran(recovery[0], 'old', 'vt-leave', 160, 0) && ran(recovery[0], 'new', 'vt-arrive', 300, 50) &&
      (await page(`return document.documentElement.dataset.route`)) === 'forward', recovery)
    await page(`window.__t.choose('Email')`)
    await fill('Your email', 'dana@example.com')
    await click('Send the link')
    await headline('Check your email')
    await waitText('If this address belongs to an account')
    await shot('06-forgot-password')
    const sent = await until(() => {
      const files = fs.existsSync(server.outbox) ? fs.readdirSync(server.outbox).filter((f) => f.endsWith('.html')) : []
      return files[0] ? fs.readFileSync(path.join(server.outbox, files[0]), 'utf8') : null
    }, 'the message in the outbox')
    const [, resetToken, lang] = sent.match(/href="mbs:\/\/reset-password\?token=([\w-]+)&amp;lang=(\w+)"/) ?? []
    check('the outbox holds the email with its link', Boolean(resetToken) && lang === 'en' && sent.includes('dana@example.com'))
    if (!resetToken || lang !== 'en') throw new Error('the outbox has no link to open')
    serverClient.openLink({ token: resetToken, language: lang })
    win.webContents.send('mbs:link')
    await headline('Choose a new password')
    const hidden = await page(`return document.documentElement.outerHTML.includes(${JSON.stringify(resetToken)})`)
    check("the link's token stays in the main process", !hidden)
    await fill('New password', 'Dana reset password 3')
    await fill('New password again', 'Dana reset password 3')
    await shot('07-reset-password')
    await click('Save the new password')
    await waitText('Your password was changed')
    check('the link sets the new password', true)
    await click('Sign in')
    await waitText(signInPage)

    // 7. Hebrew chosen at sign-in: right to left, the eye on the left, and saved in the account (H31).
    await click('עברית')
    await waitText('נכנסים עם שם המשתמש או האימייל.')
    const eyeSide = await page(`const input = window.__t.field('סיסמה').getBoundingClientRect()
      const button = window.__t.named('הצגת הסיסמה').getBoundingClientRect()
      return button.left - input.left < input.right - button.right ? 'left' : 'right'`)
    check('Hebrew turns the sign-in right to left, with the eye at the end of the line', (await direction()) === 'rtl' && eyeSide === 'left', eyeSide)
    await fill('שם משתמש או אימייל', 'dana')
    await fill('סיסמה', 'Dana reset password 3')
    await shot('08-sign-in-hebrew')
    await record()
    await click('כניסה')
    await waitText('שלום, dana')
    check('the account signs in with the new password, in Hebrew', true)
    const entering = await recorded()
    check("sign-in is one view transition: sign-in steps back, the bars cross, the mark flies into the bar while the name makes room, the frame arrives",
      entering.length === 1 && ran(entering[0], 'old', 'vt-gate-leave') && ran(entering[0], 'new', 'vt-gate-arrive') &&
      ran(entering[0], 'new app-bar', 'vt-fade-in', 240, 80) && ran(entering[0], 'old mark', '-ua-view-transition-fade-out', 420) &&
      ran(entering[0], 'old name', '-ua-view-transition-fade-out', 420) && ran(entering[0], 'new name', '-ua-view-transition-fade-in', 420) &&
      (await page(`return Boolean(document.querySelector('.top .brand .mark'))`)), entering)
    await shot('09-home-hebrew')
    const drawnHebrew = await drawnMidway(`window.__t.button('הגדרות').click()`)
    await until(() => page(`return location.hash === '#/settings' && Boolean(document.querySelector('.settings__rows [role=radio]'))`), 'ההגדרות')
    check('in Hebrew too a change of screen is drawn mid-way, under a page root that stays left to right',
      drawnEnough(drawnHebrew) && (await direction()) === 'rtl' && (await page(`return document.documentElement.dir`)) !== 'rtl', drawnHebrew)
    await signOutWith('יציאה')
    await waitText('נכנסים עם שם המשתמש או האימייל.')
    check('after sign-out the screens stay in the last language', (await direction()) === 'rtl')
    await click('English')
    await waitText(signInPage)

    // 8. The first administrator signs in with the one-time password and must replace it first.
    await fill('Username or email', server.administrator)
    await fill('Password', server.one_time_password)
    await click('Sign in')
    await waitText('Choose your own password')
    check('a one-time password leads to its replacement, with no navigation', !(await page(`return Boolean(document.querySelector('nav'))`)))
    const oneTimeRest = await atSmallest()
    check('the replacement fits 1024 x 680 with about 25 words', oneTimeRest.fits && oneTimeRest.all <= 30, oneTimeRest)
    // Asked for by address, the administration area sends the account straight back: two changes of screen, each a view
    // transition that waits for the one before, so the check waits for the replacement screen to return.
    await page(`location.hash = '#/admin'`)
    await until(() => page(`return location.hash === '#/password' && document.body.innerText.includes('Choose your own password')`), 'the replacement again')
    check('the administration area stays closed until then', (await has('Choose your own password')) && !(await has('Audit log')))
    await shot('10-one-time-password')
    await fill('One-time password', server.one_time_password)
    await fill('New password', 'Admin password 1')
    await fill('New password again', 'Admin password 1')
    await click('Save and continue')
    await waitText('Audit log')
    check('once replaced, the administration area arrives from ahead (flow 6)', (await page(`return document.documentElement.dataset.route`)) === 'forward')
    // The audit log has a section of its own since H61, and arrives after it, so the check waits for its first row.
    await click('Audit log')
    await until(() => has('First administrator created'), 'the audit log')
    check('after the replacement the administrator lands in the administration area', true)
    await click('Accounts')
    await until(() => page(`return Boolean(window.__t.row('dana@example.com'))`), 'the accounts')
    await shot('11-admin')

    // The frame in Light Table 3 (H22, 2026-11-29): the bar's thumb stands on the administration area, and the area keeps
    // to the words at rest: at most 60, at most 15 of them under 14 px.
    check("the bar's thumb stands on the administration area", await page(`
      const here = document.querySelector('.places__item[aria-current=page]')
      return here?.textContent === 'Administration' && Boolean(here.querySelector('.places__thumb'))`))
    const accountsWords = await words()
    check('the accounts keep to the words at rest', accountsWords.all <= 60 && accountsWords.small <= 15, accountsWords)

    // 9. Disabling an account asks for the administrator's password again, in the popover of its status.
    const row = "window.__t.row('dana@example.com')"
    const ask = "document.querySelector('.pop[role=dialog]')"
    await page(`${row}.querySelector('.status__pill').click()`)
    await until(() => page(`return Boolean(${ask}?.querySelector('input'))`), 'the status popover')
    await pause(300)
    const statusAt = await beside(ask, `${row}.querySelector('.status__pill')`)
    check('the status popover stands beside its pill, inside the window', placed(statusAt), statusAt)
    await fill('Your password, to confirm', 'not the password', ask)
    await click('Disable', ask)
    await waitText('The password is wrong.')
    check('a wrong password does not disable the account, and the popover keeps the refusal',
      !(await page(`return ${row}.getAttribute('data-status') === 'disabled'`)) && await page(`return Boolean(${ask})`))
    await shot('12a-admin-status')
    await fill('Your password, to confirm', 'Admin password 1', ask)
    await click('Disable', ask)
    await until(() => page(`return ${row}.getAttribute('data-status') === 'disabled' && !document.querySelector('.pop[role=dialog]')`), 'the account disabled')
    check("the status pill says so", await page(`return ${row}.querySelector('.status__pill')?.getAttribute('aria-label') === 'Disabled: change the status of dana'`))
    await shot('12-admin-disabled')
    await click('Audit log')
    check('the account is disabled, and the audit log records it', await until(() => has('Account disabled'), 'its audit entry'))
    await click('Accounts')
    await until(() => page(`return Boolean(document.querySelector('.new-admin__open'))`), 'the accounts')

    // 10. A new administrator gets a one-time password, shown once, in the popover that grew out of its pill; a press
    // outside cannot lose it, and only Done puts it away.
    await page(`document.querySelector('.new-admin__open').click()`)
    const form = "document.querySelector('.pop[role=dialog]')"
    await until(() => page(`return Boolean(${form}?.querySelector('input'))`), 'the new administrator popover')
    await fill('Username', 'rotem', form)
    await fill('Email', 'rotem@example.com', form)
    await fill('Your password, to confirm', 'Admin password 1', form)
    await click('Create', form)
    await waitText('Administrator rotem was created')
    const shown = await page(`return document.querySelector('[role=status] code')?.textContent ?? ''`)
    check("the new administrator's one-time password is shown", shown.length > 0, shown.length)
    await until(() => page(`return Boolean(window.__t.row('rotem@example.com'))`), "the new administrator's row")
    await shot('13-admin-new')
    await page(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`)
    await pause(200)
    check('a press outside keeps the one-time password', await page(`return Boolean(document.querySelector('.otp__value'))`))
    await click('Done')
    await until(() => page(`return !document.querySelector('.pop[role=dialog]')`), 'the popover put away')

    // 10b. The attempt history (H61): this run's attempts if it made any, else the empty history; nothing sealed is
    // shown; a type filter narrows the list and is cleared again.
    await click('Attempt history')
    await waitText('Every comparison, newest first')
    const listed = await until(() => page(`
      if (document.querySelector('.history__table')) return document.querySelectorAll('.history__table tr.attempt').length
      return document.body.innerText.includes('No attempts yet.') ? -1 : 0`), 'the history')
    check('the history lists the attempts of this run, or says there are none', listed !== 0, listed)
    check('the history shows no image, recording or print', await page(`return !document.querySelector('.history img, .history canvas, .history audio')`))
    await pause(400)
    const historyWords = await words()
    check('the history keeps to the words at rest, one line per attempt', historyWords.all <= 60 && historyWords.small <= 15 &&
      await page(`return [...document.querySelectorAll('.history__table tr.attempt')].every((row) => !row.querySelector('.sub'))`), historyWords)
    await shot('13h-history')
    // An attempt's details are behind its info control, in a popover that floats over the list (Light Table 3).
    if (await page(`return Boolean(document.querySelector('.history__open .info .icon-btn'))`)) {
      await page(`document.querySelector('.history__open .info .icon-btn').click()`)
      check("an attempt's details open in a popover over the list", await until(() => page(`
        const pop = document.querySelector('.popover--floating')
        return pop !== null && getComputedStyle(pop).position === 'fixed' && (pop.textContent ?? '').length > 0`), 'the details'))
      await pause(300)
      const detailsAt = await beside(`document.querySelector('.popover--floating')`, `document.querySelector('.history__open .info .icon-btn')`)
      check("an attempt's details stand beside their control, inside the window", placed(detailsAt), detailsAt)
      await page(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
      await until(() => page(`return !document.querySelector('.popover--floating')`), 'the details closed')
    }
    // A combined test opens as its own result: the points, the rail and a line per modality.
    if (await page(`return Boolean(document.querySelector('.disclose'))`)) {
      await page(`document.querySelector('.disclose').click()`)
      check('a combined test opens to its points, its rail and its parts', await until(() => page(`
        const parts = document.querySelector('.parts')
        return parts !== null && parts.querySelector('.parts__score') !== null && parts.querySelectorAll('.stack-rail__piece').length >= 2 &&
          parts.querySelectorAll('.parts__item').length >= 2`), 'the opened test'))
      await shot('13h-history-combined')
      await page(`document.querySelector('.disclose').click()`)
      await until(() => page(`return !document.querySelector('.parts')`), 'the test closed')
    }
    await click('Type')
    await page(`[...document.querySelectorAll('[role=option]')].find((o) => o.textContent === 'Fingerprint').click()`)
    await until(() => page(`return Boolean(window.__t.button('Type: Fingerprint'))`), 'the type filter')
    // The rows of the filters before stay, marked busy, until the new answer comes.
    await until(() => page(`return document.querySelector('.history__list')?.getAttribute('aria-busy') === 'false'`), 'the filtered history')
    check('the type filter leaves only fingerprint comparisons', await page(`
      return [...document.querySelectorAll('.history__table tr.attempt td:nth-child(3)')].every((cell) => cell.textContent.startsWith('Fingerprint'))`))
    await shot('13i-history-fingerprint')
    await click('Clear filters')
    await until(() => page(`return !window.__t.button('Type: Fingerprint')`), 'the filters cleared')

    // 10c. The reports (H62), in Light Table 3 (H22): the six reports beside the chosen one, each counting exactly the
    // attempts the history lists under the same filters; a report with attempts draws its scores on the rail with its
    // threshold's handle, reads a bar out from the keys, and opens the history with its own filters; nothing sealed is
    // shown; at most 60 words at rest, at most 15 of them under 14 px; and choosing another report moves within the
    // frame budget.
    await click('Reports')
    // Eight reports since H74: five fingerprint methods, the face, the voice and the combined test.
    await until(() => page(`return document.querySelectorAll('.report-list__item').length === 8 &&
      Boolean(document.querySelector('.report #report-name'))`), 'the reports')
    type Counted = { code: string; n: number; modality: string }
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const midnight = new Date()
    midnight.setHours(0, 0, 0, 0)
    const sameAttempts: Record<string, Record<string, string>> = {
      'opencv-sift': { type: 'fingerprint', method: 'opencv-sift' }, 'sift-geometry': { type: 'fingerprint', method: 'sift-geometry' },
      'dense-cnn': { type: 'fingerprint', method: 'dense-cnn' }, 'pore-sift': { type: 'fingerprint', method: 'pore-sift' },
      'learned-pore': { type: 'fingerprint', method: 'learned-pore' }, sface: { type: 'face', method: 'sface' },
      'ecapa-voxceleb': { type: 'voice', method: 'ecapa-voxceleb' }, combined: { type: 'combined' },
    }
    const differences: string[] = []
    let everything: Counted[] = []
    for (const [asked, listed] of [[{}, {}], [{ dates: 'today' }, { since: midnight.toISOString() }], [{ mode: 'identify' }, { mode: 'identify' }],
      [{ source: 'device', mode: 'verify' }, { source: 'device', mode: 'verify' }]] as const) {
      const answer = await serverClient.call('reports', { zone, ...asked })
      if (!answer.ok) throw new Error(`the reports were refused: ${answer.error}`)
      const counted = (answer.data as { reports: Counted[] }).reports
      if (Object.keys(asked).length === 0) everything = counted
      for (const report of counted) {
        const history = await serverClient.call('attempts', { ...sameAttempts[report.code], ...listed, limit: 1 })
        const total = history.ok ? (history.data as { total: number }).total : -1
        if (total !== report.n) differences.push(`${report.code} ${JSON.stringify(asked)}: ${report.n} against ${total}`)
      }
    }
    check('every report counts exactly the attempts the history lists under the same filters', differences.length === 0 && everything.length === 8, differences)
    const listCounts = await page(`return [...document.querySelectorAll('.report-list__count')].map((count) => count.textContent)`)
    check('the list shows each report with its attempts', JSON.stringify(listCounts) === JSON.stringify(everything.map((report) => report.n.toLocaleString('en-GB'))), listCounts)
    check('the reports show no image, recording or print', await page(`return !document.querySelector('.reports-page img, .reports-page canvas, .reports-page audio')`))
    const atRest = await words()
    check('the report keeps to Light Table 3’s words at rest: at most 60, at most 15 of them small', atRest.all <= 60 && atRest.small <= 15, atRest)
    await shot('13j-reports')
    const busiest = [...everything].sort((a, b) => b.n - a.n)[0]
    if (busiest !== undefined && busiest.n > 0) {
      // Frames while the report changes: the time between animation frames, from the press until the chart settles.
      await page(`window.__frames = []; let last = performance.now(); const until = last + 900
        const tick = (now) => { window.__frames.push(now - last); last = now; if (now < until) requestAnimationFrame(tick) }
        requestAnimationFrame(tick)
        ;[...document.querySelectorAll('.report-list__item')][${everything.indexOf(busiest)}].click()`)
      await until(() => page(`return document.querySelector('.report-list__item[aria-current=true]') === [...document.querySelectorAll('.report-list__item')][${everything.indexOf(busiest)}]`), 'the busiest report')
      await new Promise((resolve) => setTimeout(resolve, 1000))
      const frames = await page(FRAMES) as Frames
      check("choosing another report keeps its frames: at most one dropped at the machine's pace", smooth(frames), frames)
      check('the busiest report draws its scores on the rail with its threshold, without a grid', await until(() => page(`
        const chart = document.querySelector('.chart')
        const threshold = chart?.querySelector('.handle__slider')?.getAttribute('aria-valuetext') ?? chart?.querySelector('.chart__label-inner')?.textContent ?? ''
        return chart !== null && chart.querySelectorAll('.bar').length > 0 && threshold.length > 0 && chart.querySelector('.chart__tick') !== null &&
          document.querySelector('.perday__bar') !== null && !chart.querySelector('svg:not(.icon)')`), 'the chart drawn'))
      const readout = `(() => { const plot = document.querySelector('.chart__plot'); return document.getElementById(plot.getAttribute('aria-describedby')).textContent })()`
      await page(`const plot = document.querySelector('.chart__plot'); plot.focus()
        plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`)
      const read = await until(() => page(`const text = ${readout}; return text.length > 0 && text`), 'a bar read out')
      check('the arrow keys read a bar out: its range and its counts', /: /.test(String(read)), read)
      await shot('13k-reports-bar')
      await click(`Show in the history (${busiest.n.toLocaleString('en-GB')})`)
      await waitText('Every comparison, newest first')
      // The foot's numbers roll (Light Table 3), so the total is read from the foot itself.
      const historyTotal = await until(() => page(`if (document.querySelector('.history__list')?.getAttribute('aria-busy') !== 'false') return null
        const total = document.querySelector('.history__foot')?.getAttribute('data-total')
        return total ? Number(total) : null`), 'the history of the report')
      const names: Record<string, string> = {
        'opencv-sift': 'OpenCV SIFT', 'sift-geometry': 'SIFT + geometry', 'pore-sift': 'Pore SIFT', 'learned-pore': 'Pore CNN',
        sface: 'SFace', 'ecapa-voxceleb': 'ECAPA-TDNN',
      }
      const kinds: Record<string, string> = { fingerprint: 'Fingerprint', face: 'Face', voice: 'Voice', combined: 'Combined' }
      const expected = busiest.code === 'combined' ? ['Type: Combined'] : [`Type: ${kinds[busiest.modality]}`, `Method: ${names[busiest.code]}`]
      const pills = await until(() => page(`const shown = [...document.querySelectorAll('.filter[data-on] .filter__open')].map((pill) => pill.textContent)
        return JSON.stringify(shown) === ${JSON.stringify(JSON.stringify(expected))} && shown`), 'the history’s filters')
      check('a report opens the history with its filters, and the history lists as many', historyTotal === busiest.n && Boolean(pills), { historyTotal, pills })
      await click('Clear filters')
      await until(() => page(`return document.querySelectorAll('.filter[data-on]').length === 0`), 'the filters cleared')
    } else {
      check('without attempts each report says so', await has('No attempts yet.'))
    }

    // 10d. A method's threshold (H63): SFace's is changed on its own rail: its edit icon grows the handle into the editor,
    // the value is typed and moved by the knob's keys, where it comes from is chosen, the preview counts, and the
    // password is asked again; a toast says it was saved, the report's details name its origin and day, and the audit log
    // records the change. It is set back after, a second entry, so the run keeps the installed value.
    const sfaceOrigin = "OpenCV's SFace sample, cosine similarity"
    const setSface = async (value: string, origin: string, shots: boolean) => {
      await click('Reports')
      await until(() => page(`return document.querySelectorAll('.report-list__item').length === 8`), 'the reports again')
      await page(`document.querySelector('.report-list__item[data-code="sface"]').click()`)  // by its code: H71 added a report before it
      await until(() => page(`return document.querySelector('#report-name')?.textContent === 'SFace'`), 'the SFace report')
      const edit = `window.__t.named('Change the threshold of SFace')`
      await until(() => page(`return Boolean(${edit})`), 'the threshold’s handle')
      await page(`${edit}.click()`)
      await until(() => page(`return Boolean(document.querySelector('.editor .tedit__figure')) && Boolean(document.querySelector('.knob'))`), 'the editor')
      await fill('New threshold', value)
      const knob = `document.querySelector('.knob')`
      const synced = await until(() => page(`return ${knob}.getAttribute('aria-valuenow') === String(Number(${JSON.stringify(value)}))`), 'the knob at the typed value')
      await page(`${knob}.focus(); ${knob}.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`)
      const stepped = await until(() => page(`const v = document.querySelector('.tedit__figure').value
        return v !== ${JSON.stringify(Number(value).toFixed(3))} && v`), 'the field after the knob moved')
      await page(`${knob}.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))`)
      check('the knob and the field move together, a thousandth a key', Boolean(synced) &&
        stepped === (Number(value) + 0.001).toFixed(3) && await until(() => page(`return document.querySelector('.tedit__figure').value === ${JSON.stringify(Number(value).toFixed(3))}`), 'the field back'), stepped)
      await until(() => page(`return document.querySelector('.tedit__preview')?.getAttribute('aria-busy') === 'false'`), 'the preview')
      check('the preview says how many stored decisions would change', await page(`
        return /would have been decided otherwise|No stored decision would change/.test(document.querySelector('.tedit__preview p')?.textContent ?? '')`))
      await click('Other')
      await until(() => page(`return Boolean(document.querySelector('.tedit__other'))`), 'the field for the origin')
      await fill('Where the new value comes from', origin)
      if (shots) await shot('13l-threshold-edit')
      await until(() => page(`return Boolean(window.__t.button('Continue'))`), 'Continue')
      await click('Continue')
      await until(() => page(`return Boolean(document.querySelector('.tedit--confirm'))`), 'the password step')
      check('the knob stays while the password is asked', await page(`return ${knob}.getAttribute('aria-disabled') === 'true'`))
      await fill('Your password, to confirm', 'Admin password 1')
      await click('Save')
      await until(() => page(`return (document.querySelector('.toast')?.textContent ?? '').includes('Threshold saved: match above a similarity of')`), 'the threshold saved')
      if (shots) await shot('13m-threshold-saved')
    }
    await setSface('0.300', 'Lower for this office camera, until it is calibrated', true)
    await page(`window.__t.named('About this report').click()`)
    check('after a change the report’s details name its value, its day and its origin', await until(() => page(`
      const details = document.querySelector('.popover')?.textContent ?? ''
      return details.includes('Match above a similarity of 0.3') && details.includes('Set on') && details.includes('Lower for this office camera')`), 'the report’s details'))
    await page(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
    await click('Audit log')
    // What changed is behind the row's info control (Light Table 3, 2026-11-29).
    await until(() => page(`return Boolean(document.querySelector('.audit__target .icon-btn'))`), 'the change in the audit log')
    await page(`document.querySelector('.audit__target .icon-btn').click()`)
    check('the audit log records the change with its details', await until(() => page(`
      return document.body.innerText.includes('Threshold changed') &&
        (document.querySelector('.popover')?.textContent ?? '') === 'From 0.363 to 0.3, not provisional. Origin: Lower for this office camera, until it is calibrated.'`), 'the change in the audit log'))
    await shot('13n-audit-threshold')
    await page(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
    await setSface('0.363', sfaceOrigin, false)
    await click('Audit log')
    check('setting it back is a second entry', await until(() => page(`
      return [...document.querySelectorAll('tbody tr')].filter((r) => r.innerText.includes('Threshold changed')).length === 2`), 'the second entry'))
    const restored = await serverClient.call('reports', { zone })
    const sface = restored.ok ? (restored.data as { reports: Array<{ code: string; threshold: number; origin?: string }> })
      .reports.find((report) => report.code === 'sface') : undefined
    check('the installed value is back for the rest of the run', sface?.threshold === 0.363 && sface.origin === sfaceOrigin, sface)

    // 10e. A new version of the combined test's policy (H64): the edit icon on the combined test's rail grows its handle
    // into the editor; the dividers move two shares at a time by the keys (Shift for five), the finger's rule follows,
    // a threshold a photo and a recording would reach is held before any preview, a valid one is previewed over the
    // stored tests while the bars move to where it would place them, and the password saves it: a toast, the report on
    // the new version, and the audit log's words. The first version's values are saved back after, a third version and
    // a second entry, so the rest of the run keeps them.
    const setPolicy = async (toward: 'ArrowRight' | 'ArrowLeft', threshold: string, shots: boolean) => {
      await click('Reports')
      await until(() => page(`return document.querySelectorAll('.report-list__item').length === 8`), 'the reports again')
      await page(`document.querySelector('.report-list__item[data-code="combined"]').click()`)  // by its code (H71)
      await until(() => page(`return document.querySelector('#report-name')?.textContent === 'Combined test'`), 'the combined test’s report')
      const edit = `window.__t.named('Change the combined test’s policy')`
      await until(() => page(`return Boolean(${edit})`), 'the policy’s handle')
      await page(`${edit}.click()`)
      await until(() => page(`return document.querySelectorAll('.editor .wbar__cut').length === 2`), 'the policy’s editor')
      const press = (which: number, times: number) => page(`const cut = document.querySelectorAll('.wbar__cut')[${which}]
        cut.focus()
        for (let i = 0; i < ${times}; i += 1) cut.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(toward)}, shiftKey: true, bubbles: true }))`)
      await press(0, 3)
      await press(1, 1)
      const shares = await page(`return [...document.querySelectorAll('.wbar__cut')].map((cut) => cut.getAttribute('aria-valuetext'))`)
      const value = (text: string) => page(`const input = document.querySelector('.pedit .tedit__figure')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(text)})
        input.dispatchEvent(new Event('input', { bubbles: true }))`)
      // Each share's figure rolls to its value, even where a share went down and then up before it arrived.
      const rolled = await until(() => page(`return [...document.querySelectorAll('.pedit__legend li')].every((item) => {
        const value = item.querySelector('.roll .visually-hidden')?.textContent ?? ''
        const shown = [...item.querySelectorAll('.roll__strip')].map((strip) => {
          const cell = strip.firstElementChild.getBoundingClientRect().height || 1
          return String(Math.round(-new DOMMatrix(getComputedStyle(strip).transform).m42 / cell) % 10)
        }).join('')
        return shown === value
      })`), 'the shares’ figures', 3000).catch(() => false)
      if (toward === 'ArrowRight') check('each share’s figure rolls to its value, also after a share went down and then up', rolled)
      if (toward === 'ArrowRight') {
        check('the dividers move two shares at a time, and the finger’s rule follows them',
          JSON.stringify(shares) === JSON.stringify(['Fingerprint 70, Face 15', 'Face 15, Voice 15']) &&
          await until(() => page(`return document.querySelector('.pedit__rule')?.textContent === 'Without a matching finger, a photo and a recording reach at most 65.'`), 'the rule'), shares)
        await value('60')
        check('a threshold a photo and a recording would reach is held in alert, before any preview', await until(() => page(`
          return Boolean(document.querySelector('.pedit__rule--broken')) && window.__t.button('Continue') === null &&
            document.querySelector('.tedit__preview p')?.textContent === ''`), 'the rule in alert'))
      }
      await value(threshold)
      await until(() => page(`return document.querySelector('.tedit__preview')?.getAttribute('aria-busy') === 'false' &&
        /would have been decided otherwise|No stored decision would change/.test(document.querySelector('.tedit__preview p')?.textContent ?? '')`), 'the version’s preview')
      await click('Measured on this system')
      if (shots) await shot('13o-policy-edit')
      await until(() => page(`return Boolean(window.__t.button('Continue'))`), 'Continue')
      await click('Continue')
      await until(() => page(`return Boolean(document.querySelector('.tedit--confirm'))`), 'the password step')
      await fill('Your password, to confirm', 'Admin password 1')
      await click('Save')
      await until(() => page(`return /^Version \\d+ saved: accepted above ${threshold} points$/.test(document.querySelector('.toast')?.textContent ?? '')`), 'the version saved')
      return shares
    }
    await setPolicy('ArrowRight', '78', true)
    const second = await serverClient.call('reports', { zone })
    const versioned = second.ok ? (second.data as { reports: Array<{ code: string; threshold: number; policy?: { id: number; weights: Record<string, number> } }> })
      .reports.find((report) => report.code === 'combined') : undefined
    // H72's migration made version 2 (SIFT + geometry for the finger), so an administrator's first is version 3.
    check('the report reads the new version', versioned?.threshold === 78 && versioned.policy?.id === 3 &&
      JSON.stringify(versioned.policy.weights) === JSON.stringify({ fingerprint: 70, face: 15, voice: 15 }), versioned)
    await click('Audit log')
    await until(() => page(`return [...document.querySelectorAll('tbody tr')].some((r) => r.innerText.includes('Combined test’s policy changed'))`), 'the version in the audit log')
    await page(`[...document.querySelectorAll('tbody tr')].find((r) => r.innerText.includes('Combined test’s policy changed')).querySelector('.audit__target .icon-btn').click()`)
    check('the audit log records the version with both sets of values', await until(() => page(`
      return (document.querySelector('.popover')?.textContent ?? '') === 'From version 2 (55, 25, 20; above 75) to version 3 (70, 15, 15; above 78). Origin: Measured on this system.'`), 'the version’s words'))
    await shot('13p-audit-policy')
    await page(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
    await setPolicy('ArrowLeft', '75', false)
    await click('Audit log')
    check('the first values saved back are a fourth version and a second entry', await until(() => page(`
      return [...document.querySelectorAll('tbody tr')].filter((r) => r.innerText.includes('Combined test’s policy changed')).length === 2`), 'the second entry'))
    const third = await serverClient.call('reports', { zone })
    const back = third.ok ? (third.data as { reports: Array<{ code: string; threshold: number; policy?: { id: number; weights: Record<string, number> } }> })
      .reports.find((report) => report.code === 'combined') : undefined
    check('the first version’s values are back for the rest of the run', back?.threshold === 75 && back.policy?.id === 4 &&
      JSON.stringify(back.policy.weights) === JSON.stringify({ fingerprint: 55, face: 25, voice: 20 }), back)

    // 10f. Deleting attempts (H65). With attempts, the lowest row in view deletes itself from its own control after the
    // password again: its popover stands beside the control and inside the window, the list is read again one row
    // shorter, a toast says so, the server lists one fewer, and the audit log names the attempt in words. Without
    // attempts (the run without engines) the history has no foot and no delete control.
    await click('Attempt history')
    await waitText('Every comparison, newest first')
    const listedBefore = await until(() => page(`
      const foot = document.querySelector('.history__foot')
      if (foot) return Number(foot.dataset.total)
      return document.body.innerText.includes('No attempts yet.') ? -1 : 0`), 'the history again')
    if (listedBefore > 0) {
      const lowest = `(() => {
        const list = document.querySelector('.history__list').getBoundingClientRect()
        return [...document.querySelectorAll('.history__table tr.attempt')].filter((r) => r.getBoundingClientRect().bottom <= list.bottom).at(-1)
      })()`
      await page(`${lowest}.querySelector('.row-delete .icon-btn').click()`)
      const ask = "document.querySelector('.pop[role=dialog]')"
      await until(() => page(`return Boolean(${ask}?.querySelector('input'))`), 'the delete popover')
      await pause(300)
      const deleteAt = await beside(ask, `${ask}.parentElement.querySelector('.row-delete__anchor')`)
      check("a row's delete popover stands beside its control, inside the window", placed(deleteAt), deleteAt)
      check('it names what goes with the row, and what stays', await page(`
        return /deleted with it\\. Enrolments and accounts stay\\.$/.test(${ask}.querySelector('.pop__text')?.textContent ?? '')`))
      await shot('13q-delete-attempt')
      await fill('Your password, to confirm', 'Admin password 1', ask)
      await click('Delete', ask)
      await until(() => page(`return !document.querySelector('.pop[role=dialog]')`), 'the attempt deleted')
      check('the list is read again one row shorter, and a toast says so', await until(() => page(`
        const shown = Number(document.querySelector('.history__foot')?.dataset.total ?? (document.body.innerText.includes('No attempts yet.') ? 0 : -1))
        return shown === ${listedBefore - 1} && (document.querySelector('.toast')?.textContent ?? '') === 'Attempt deleted'`), 'the shorter list'))
      const left = await serverClient.call('attempts', {})
      check('the server lists one attempt fewer', left.ok && (left.data as { total: number }).total === listedBefore - 1, left)
      await click('Audit log')
      await until(() => page(`return [...document.querySelectorAll('tbody tr')].some((r) => r.innerText.includes('Attempts deleted'))`), 'the deletion in the audit log')
      await page(`[...document.querySelectorAll('tbody tr')].find((r) => r.innerText.includes('Attempts deleted')).querySelector('.audit__target .icon-btn').click()`)
      check('the audit log names the attempt deleted in words', await until(() => page(`
        return / by .+, .+: (Accepted|Rejected|Found|Not found)\\.$/.test(document.querySelector('.popover')?.textContent ?? '')`), 'the deletion’s words'))
      await page(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
    } else {
      check('without attempts the history has no delete control', await page(`return !document.querySelector('.foot-delete, .row-delete')`))
    }

    // 11. The administration area in both themes, then sign-out. A change of screen through the bar is one view
    // transition, forward to the settings and back again, and keeps its frames: the screen before leaves at once
    // (160 ms, eased out), the next arrives from its side (300 ms from 50 ms). In a window too low for them the settings
    // scroll and show the scroll rule: no thumb at rest, a thin one while the page scrolls, and the lower edge fading
    // while more waits below.
    for (const [theme, label] of [['light', 'Light'], ['dark', 'Dark']] as const) {
      await record()
      const toSettings = await frames(700, `window.__t.button('Settings').click()`)
      await waitText('Appearance')
      if (theme === 'light') {
        const forward = await recorded(0)
        check("a change of screen moves forward to the settings, and keeps its frames: at most one dropped at the machine's pace",
          (await page(`return document.documentElement.dataset.route`)) === 'forward' && smooth(toSettings), toSettings)
        check('the screen before leaves at once and the settings arrive from their side, under the page edge of their own',
          forward.length === 1 && ran(forward[0], 'old', 'vt-leave', 160, 0) && ran(forward[0], 'new', 'vt-arrive', 300, 50) &&
          ran(forward[0], 'new page-edge', '-ua-view-transition-fade-in'), forward)
        check("the bar's name stays inside the bar's picture: it moves only when signing in or out",
          forward.length === 1 && !(forward[0] ?? []).some((a) => a.part.endsWith(' name')), forward)
        check("the bar's thumb moves to the settings", await page(`return document.querySelector('.places__item[aria-current=page]')?.textContent === 'Settings'`))
        // Since flow 6 the settings fit every window the client allows; the scroll rule shows in one too low for them.
        win.setContentSize(1280, 440)
        await pause(500)
        const scrolling = await page(`
          const root = document.documentElement
          const look = () => ({ marked: root.hasAttribute('data-scrolling'), thumb: getComputedStyle(root).scrollbarColor.split(') ')[0] + ')',
            edge: Number(getComputedStyle(document.querySelector('.page-edge')).opacity) })
          const max = root.scrollHeight - innerHeight
          const rest = look()
          scrollTo(0, 40)
          await new Promise((resolve) => setTimeout(resolve, 250))
          const moving = look()
          scrollTo(0, root.scrollHeight)
          await new Promise((resolve) => setTimeout(resolve, 1700))
          const end = look()
          scrollTo(0, 0)
          return { max, rest, moving, end }`) as { max: number; rest: Scrolled; moving: Scrolled; end: Scrolled }
        const clear = (s: Scrolled) => s.thumb === 'rgba(0, 0, 0, 0)'
        check('in a window too low for them the settings scroll, and their bar shows no thumb at rest while the lower edge fades',
          scrolling.max > 40 && !scrolling.rest.marked && clear(scrolling.rest) && scrolling.rest.edge === 1, scrolling)
        check('while the page scrolls, a thin thumb shows; after it, the thumb goes and the edge at the end is clear',
          scrolling.moving.marked && !clear(scrolling.moving) && !scrolling.end.marked && clear(scrolling.end) && scrolling.end.edge === 0, scrolling)
        win.setContentSize(1280, 820)
        await pause(300)
      }
      await page(`window.__t.choose(${JSON.stringify(label)})`)
      await until(() => nativeTheme.themeSource === theme, `the ${theme} theme`)
      await record()
      // The accounts' rows are watched for from the press: a screen asks for its data as it is placed, so they show
      // while the change of screen is still moving, not after it (frame/route.ts).
      await page(`window.__shownAt = null; window.__vtFinishedAt = null
        new MutationObserver((_, observer) => {
          if (document.querySelector('.accounts__table tbody tr')) { window.__shownAt = performance.now(); observer.disconnect() }
        }).observe(document.body, { childList: true, subtree: true })`)
      await click('Administration')
      await waitText('Audit log')
      if (theme === 'light') {
        const back = await recorded(500)
        const timing = await page(`return { shown: window.__shownAt, finished: window.__vtFinishedAt }`) as { shown: number | null; finished: number | null }
        check("the accounts arrive while the change of screen is still moving, not after it",
          timing.shown !== null && timing.finished !== null && timing.shown < timing.finished, timing)
        check('and back to the administration area, arriving from the other side',
          (await page(`return document.documentElement.dataset.route`)) === 'back' && back.length === 1 && ran(back[0], 'old', 'vt-leave') &&
          ran(back[0], 'new', 'vt-arrive'), back)
        // A section of the area changes as a screen does, in the tabs' own order.
        await record()
        await click('Attempt history')
        await until(() => page(`return location.hash === '#/admin/history'`), 'the attempt history')
        const tab = await recorded(500)
        check('a tab leaves at once and the next section arrives from its side',
          (await page(`return document.documentElement.dataset.tabs`)) === 'forward' && tab.length === 1 && ran(tab[0], 'old', 'vt-leave', 160) &&
          ran(tab[0], 'new', 'vt-arrive', 300, 50), tab)
        await click('Accounts')
        await until(() => page(`return location.hash === '#/admin' && Boolean(document.querySelector('.accounts__table'))`), 'the accounts')
      }
      await shot(`14-admin-${theme}`)
    }
    await signOutWith('Sign out')
    await waitText(signInPage)

    // 12. The disabled account cannot sign in.
    await fill('Username or email', 'dana')
    await fill('Password', 'Dana reset password 3')
    await click('Sign in')
    await waitText('This account is disabled')
    check('the disabled account cannot sign in', !serverClient.signedIn)
    await shot('15-sign-in-disabled')

    // 13. Sign-in when Windows is set to light, and to dark.
    for (const theme of ['light', 'dark'] as const) {
      nativeTheme.themeSource = theme
      await shot(`16-sign-in-${theme}`)
    }
    nativeTheme.themeSource = 'system'

    // 14. Deleting accounts (H66). An administrator deletes a user account from its row's end after the password again:
    // only user rows offer it, its popover stands beside the control, the row leaves with a toast, and the audit log
    // names the account and what went with it. A user deletes their own account from the settings: a wrong password
    // stays under the field, then the window goes back to sign-in, which says so, and the same national ID registers
    // again. The throwaway accounts are registered through the main process's own client.
    const throwaway = (username: string, nationalId: string, phone: string) => serverClient.call('register', {
      username, email: `${username}@example.org`, phone, password: 'Throwaway pass 1', national_id: nationalId })
    const firstGone = await throwaway('gone.one', '000000042', '050-123-4580')
    check('a throwaway account registers for the deletion', firstGone.ok, firstGone)
    await serverClient.call('logout')
    await fill('Username or email', server.administrator)
    await fill('Password', 'Admin password 1')
    await click('Sign in')
    const goneRow = "window.__t.row('gone.one@example.org')"
    await until(() => page(`return location.hash === '#/admin' && Boolean(${goneRow})`), 'the accounts with the throwaway account')
    check("only user rows offer deletion, never an administrator's or one's own", await page(`
      const rows = [...document.querySelectorAll('.account-row')]
      return rows.length > 2 && rows.every((row) => Boolean(row.querySelector('.account-delete')) === Boolean(row.querySelector('.account-cell__role')))`))
    await page(`${goneRow}.querySelector('.account-delete .icon-btn').click()`)
    const removal = "document.querySelector('.pop[role=dialog]')"
    await until(() => page(`return Boolean(${removal}?.querySelector('input'))`), "the account's delete popover")
    await pause(300)
    const removalAt = await beside(removal, `${removal}.parentElement.querySelector('.row-delete__anchor')`)
    check("an account's delete popover stands beside its control, inside the window", placed(removalAt), removalAt)
    await fill('Your password, to confirm', 'Admin password 1', removal)
    await click('Delete account', removal)
    check('the account leaves the list with a toast', await until(() => page(`
      return !${goneRow} && (document.querySelector('.toast')?.textContent ?? '') === 'Account gone.one deleted'`), 'the account deleted'))
    await shot('17-account-deleted')
    await click('Audit log')
    await until(() => page(`return [...document.querySelectorAll('tbody tr')].some((r) => r.innerText.includes('Account deleted'))`), 'the deletion in the audit log')
    await page(`[...document.querySelectorAll('tbody tr')].find((r) => r.innerText.includes('Account deleted')).querySelector('.audit__target .icon-btn').click()`)
    check('the audit log names the account and what went with it', await until(() => page(`
      const row = [...document.querySelectorAll('tbody tr')].find((r) => r.innerText.includes('Account deleted'))
      return row.innerText.includes('gone.one') && (document.querySelector('.popover')?.textContent ?? '') === 'It had no enrolments or attempts.'`), "the deletion's words"))
    await page(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
    await signOutWith('Sign out')
    await waitText(signInPage)
    const secondGone = await throwaway('gone.two', '000000059', '050-123-4581')
    check('a second throwaway account registers', secondGone.ok, secondGone)
    // Registering signs no one in: the main process's client signs the account in, and the window finds it after a reload.
    const signedInGone = await serverClient.call('login', { login: 'gone.two', password: 'Throwaway pass 1' })
    check('the second throwaway account signs in', signedInGone.ok, signedInGone)
    const reopened = loaded()
    win.webContents.reload()
    await reopened
    await page(HELPERS)
    await until(() => page(`return location.hash === '#/' && Boolean(document.querySelector('.tiles .tile'))`), "the throwaway account's home")
    await settings()
    await click('Delete account')
    await waitText('Delete your account?')
    const deletionRest = await atSmallest()
    check('the deletion fits 1024 x 680 with few words', deletionRest.fits && deletionRest.all <= 60, deletionRest)
    await fill('Your password, to confirm', 'Wrong password 1')
    await click('Delete my account')
    await waitText('The password is wrong.')
    await fill('Your password, to confirm', 'Throwaway pass 1')
    await click('Delete my account')
    await waitText('Your account was deleted.')
    check('the window is back at sign-in, saying so, and signed out',
      (await page(`return location.hash === '#/sign-in'`)) && !serverClient.signedIn)
    await shot('18-own-account-deleted')
    const again = await throwaway('gone.again', '000000059', '050-123-4582')
    check('the same national ID registers again', again.ok, again)
  } catch (e) {
    await shot('failure').catch(() => {})
    check('the flow ran to its end', false, String((e instanceof Error && e.message) || e))
  }

  console.log('console', JSON.stringify(messages, null, 1))
  const failed = results.filter((r) => !r.passed).length
  console.log(`${results.length - failed} of ${results.length} checks passed`)
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ page: pageUrl ?? 'built', results, messages }, null, 2))
  if (process.env.MBS_CHECK_SHOTS) {
    fs.writeFileSync(path.join(out, 'layout.json'), JSON.stringify(layout, null, 1))
    console.log(`layout: ${layout.filter((entry) => entry.problems.length > 0).length} of ${layout.length} screenshots with findings`)
  }
  process.exit(failed ? 1 : 0)
})
