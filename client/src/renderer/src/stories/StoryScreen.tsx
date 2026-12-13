// H78: a method's animated story, on the fingerprint screen's stage. Each method card opens its own story (approved on
// 2026-12-12: the shared scenes reused, each story ending on the comparison of real sittings, whose control opens the
// sibling's story at its first scene of its own). The story plays by itself once its screen has settled, stops on its
// last frame without looping and offers to play again; it pauses while its info is open or the window is hidden. Space
// pauses and resumes, the arrows go to the previous and the next scene (mirrored in Hebrew), the rail's dots go to any
// scene, Escape closes; a press on the stage plays out the current beat at once (H22). Between scenes the last frame of
// the scene before crosses into the new one's first, exactly (stage.ts's blend); a jump from a control fades from what
// the stage showed, and from the keyboard changes at once; reduced motion tells each scene in key moments changed by
// fades.
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { IconButton, InfoRows, InfoTip, TextSwap, useBox, Waiting } from '../motion/parts'
import { D, slow, useReduced } from '../motion/time'
import { viewTransitionDone } from '../fingerprint/flow'
import { useSession } from '../session'
import { Tag } from '../ui/Tag'
import { loadPores, loadSift } from './load'
import { beat, clamp, easeOut } from './motion'
import { type CountState, familyOf, type MethodCode, type SceneContext, type SceneOut } from './scene'
import { readColours, Stage, type Colours } from './stage'
import { layout } from './sift/layout'
import { CHANGE, facts, poreFacts, sceneAt, STORIES, timeline } from './story'
import type { PoreStory, SiftStory, StoryImages, StoryThreshold } from './types'

type Loaded = { data: SiftStory; images: StoryImages } | { data: PoreStory; images: StoryImages }

export interface ServerThreshold { value: number; provisional: boolean }

/** The count's rail reaches a little past the larger of the score and the threshold, as the result screen's does. */
function railTop(threshold: number, score: number): number {
  return Math.max(threshold * 3, score * 1.12, 20)
}

/** A jump from a control (previous, next, a dot of the rail, a press that plays out a beat, playing again) fades from
 * what the stage showed into the new moment in this time, as Light Table 3 changes a view; from the keyboard it changes
 * at once. */
const JUMP = 220
const JUMP_REDUCED = 180

type How = 'pointer' | 'keyboard'
/** A click from the keyboard (Enter or Space on a focused control) has no pointer position: its detail is 0. */
const howOf = (event: { detail: number }): How => (event.detail === 0 ? 'keyboard' : 'pointer')

export function StoryScreen({ method, thresholds, onClose, onSibling, startScene = 0 }: {
  method: MethodCode
  /** The server's current thresholds for the methods the story counts with, preferred to the data file's. */
  thresholds: Partial<Record<MethodCode, ServerThreshold>>
  onClose: () => void
  /** Opens the sibling method's story (from the closing scene's control). */
  onSibling: () => void
  /** The scene the story starts at: the sibling's control opens a story at its first scene of its own. */
  startScene?: number
}) {
  const { t, language } = useSession()
  const s = t.story
  const rtl = language === 'he'
  const reduced = useReduced()
  const scenes = STORIES[method]
  const line = useMemo(() => timeline(scenes), [scenes])
  const family = familyOf(method)
  const [story, setStory] = useState<Loaded | null | 'missing'>(null)
  const [waiting, setWaiting] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [ended, setEnded] = useState(false)
  const [sceneIndex, setSceneIndex] = useState(startScene)
  const [tag, setTag] = useState<'synthetic' | 'real' | 'research'>('synthetic')
  const [stageBox, box] = useBox<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<Stage | null>(null)
  const time = useRef(line.starts[startScene] ?? 0)
  const running = useRef(false)
  const dirty = useRef(true)
  const colours = useRef<Colours | null>(null)
  const shownScene = useRef(startScene)
  const shownTag = useRef<'synthetic' | 'real' | 'research'>('synthetic')
  const said = useRef<HTMLDivElement>(null)
  const result = useRef<HTMLDivElement>(null)
  const counter = useRef<HTMLElement>(null)
  const countLabel = useRef<HTMLSpanElement>(null)
  const verdict = useRef<HTMLParagraphElement>(null)
  const fill = useRef<HTMLElement>(null)
  const tick = useRef<HTMLElement>(null)
  const tickWords = useRef<HTMLSpanElement>(null)
  const tickValue = useRef<HTMLSpanElement>(null)
  const provisional = useRef<HTMLSpanElement>(null)
  const sibling = useRef<HTMLButtonElement>(null)
  const rail = useRef<HTMLSpanElement>(null)
  const heldBy = useRef({ popover: false, hidden: false })
  /** The jump fading now (from the stage's snapshot), the scene whose fade from the scene before a jump skips, and the
   * frame of the scene before as that fade draws it (drawn once, then kept). */
  const jump = useRef<{ start: number } | null>(null)
  const skipEntry = useRef<number | null>(null)
  const before = useRef<{ key: string; out: SceneOut } | null>(null)

  // The data loads when the story opens; Light Table 3's waiting notice only after 200 ms.
  useLayoutEffect(() => {
    let live = true
    const timer = window.setTimeout(() => live && setWaiting(true), D.busyAfter)
    const fonts = ['300 40px "IBM Plex Sans"', '400 13px "IBM Plex Sans"', '600 13px "IBM Plex Sans"',
      '300 40px "IBM Plex Sans Hebrew"', '400 13px "IBM Plex Sans Hebrew"', '600 13px "IBM Plex Sans Hebrew"']
    const load: Promise<Loaded | null> = family === 'pores' ? loadPores() : loadSift()
    void Promise.all([load, ...fonts.map((font) => document.fonts?.load(font).catch(() => []))]).then(([loaded]) => {
      if (!live) return
      window.clearTimeout(timer)
      setStory(loaded ?? 'missing')
    }, () => live && setStory('missing'))
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [family])

  const data = story !== null && story !== 'missing' ? story.data : null
  const thresholdOf = useCallback((code: MethodCode): ServerThreshold => {
    const own = data ? (data.thresholds as Partial<Record<MethodCode, StoryThreshold>>)[code] : undefined
    return thresholds[code] ?? (own ? { value: own.value, provisional: own.provisional } : { value: 0, provisional: false })
  }, [thresholds, data])

  const setRun = useCallback((value: boolean) => {
    running.current = value
    setPlaying(value)
  }, [])

  // Plays by itself once the screen's change has settled.
  useEffect(() => {
    if (data === null) return
    let live = true
    void viewTransitionDone().then(() => {
      if (live && time.current < line.total) setRun(true)
    })
    return () => {
      live = false
    }
  }, [data, setRun, line])

  /** The count's block under the stage, written straight to the DOM on every frame. */
  const showCount = useCallback((count: CountState | null, alpha: number) => {
    if (result.current) result.current.style.opacity = String(count ? alpha : 0)
    if (count === null) return
    const threshold = thresholdOf(count.method)
    const top = railTop(threshold.value, count.score)
    const passed = count.value > threshold.value
    if (counter.current) counter.current.textContent = count.value.toLocaleString(rtl ? 'he-IL' : 'en-US')
    if (countLabel.current) countLabel.current.textContent = count.label === 'kept' ? s.kept : s.counted
    if (fill.current) fill.current.style.transform = `scaleX(${Math.min(1, count.value / top)})`
    if (tick.current) tick.current.style.insetInlineStart = `${(threshold.value / top) * 100}%`
    if (tickWords.current) tickWords.current.style.insetInlineStart = `max(${(threshold.value / top) * 100}%, 6rem)`
    if (tickValue.current) tickValue.current.textContent = s.threshold(threshold.value)
    if (provisional.current) provisional.current.hidden = !threshold.provisional
    if (verdict.current) {
      verdict.current.textContent = passed ? s.match : s.noMatch
      verdict.current.classList.toggle('shown', (passed || count.decided) && alpha > 0)
    }
    result.current?.classList.toggle('below', !passed)
  }, [rtl, s, thresholdOf])

  const drawAt = useCallback((at: number) => {
    const p = stage.current
    if (p === null || data === null || box.width === 0) return
    let c = colours.current
    if (c === null) {
      // a new theme: the prints are tinted again now, before any moment of the story needs them
      c = colours.current = readColours()
      p.prepare(c)
      before.current = null
    }
    if (!p.begin(c, { rtl, locale: rtl ? 'he-IL' : 'en-US',
      font: rtl ? "'IBM Plex Sans Hebrew', 'IBM Plex Sans', sans-serif" : "'IBM Plex Sans', 'IBM Plex Sans Hebrew', sans-serif" })) return
    const ctx = { data, W: box.width, H: box.height, method, labels: s.stage } as unknown as SceneContext<never>
    const { index, local } = sceneAt(scenes, line, at)
    const scene = scenes[index]!
    if (skipEntry.current !== null && (skipEntry.current !== index || local >= (scene.enter ?? CHANGE) + 180)) skipEntry.current = null
    // what this moment draws: the scene's frame, and while a scene (or a key moment) begins, the frame before it, which
    // crosses into it; a jump skips that fade, since the frame before was never on the stage
    let draw = (): SceneOut => scene.draw(p, local, ctx)
    let from: { key: string; draw: () => SceneOut } | null = null
    let fade = 1
    if (reduced) {
      // the scene in its key moments, each changed by a fade of 180 ms; the scene before's last moment fades too
      let key = 0
      scene.keys.forEach(([start], i) => {
        if (local >= start) key = i
      })
      const shown = scene.keys[key]![1]
      draw = () => scene.draw(p, shown, ctx)
      fade = beat(local, scene.keys[key]![0], scene.keys[key]![0] + 180)
      if (fade < 1 && (key > 0 || index > 0) && skipEntry.current === null) {
        const last = scenes[index - 1]
        from = key > 0
          ? { key: `${index}:${key - 1}`, draw: () => scene.draw(p, scene.keys[key - 1]![1], ctx) }
          : { key: `${index - 1}:last`, draw: () => last!.draw(p, last!.keys.at(-1)![1], ctx) }
      }
    } else {
      const enter = scene.enter ?? CHANGE
      if (index > 0 && local < enter && skipEntry.current === null) {
        fade = easeOut(local / enter)
        const last = scenes[index - 1]!
        from = { key: `${index - 1}:end`, draw: () => last.draw(p, last.duration, ctx) }
      }
    }
    const jumped = jump.current === null ? 1 : clamp((performance.now() - jump.current.start) / ((reduced ? JUMP_REDUCED : JUMP) * slow()))
    let out: SceneOut = {}
    let previous: SceneOut | null = null
    if (from === null && jumped >= 1) out = draw()
    else {
      // one weighted sum of the frames that show: this moment's, the frame before it while it crosses, and what the
      // stage showed before a jump while that fades
      const k = jumped < 1 ? easeOut(jumped) : 1
      const now = p.layer('now', () => {
        out = draw()
      })
      const parts: Array<[HTMLCanvasElement, number]> = []
      if (from !== null) {
        const key = `${from.key}|${p.width}x${p.height}|${p.dpr}|${rtl}`
        if (before.current?.key !== key) {
          let kept: SceneOut = {}
          const drawFrom = from.draw
          p.layer('before', () => {
            kept = drawFrom()
          })
          before.current = { key, out: kept }
        }
        previous = before.current.out
        if (now) parts.push([now, fade * k])
        parts.push([p.canvasOf('before'), (1 - fade) * k])
      } else if (now) parts.push([now, k])
      if (k < 1) parts.push([p.canvasOf('jump'), 1 - k])
      p.blend(parts)
      if (jumped < 1) dirty.current = true
      else jump.current = null
    }
    // the count's block: this scene's, or the scene before's while it fades, whichever shows more
    let count = out.count ?? null
    let countAlpha = count ? count.alpha : 0
    if (previous?.count && previous.count.alpha * (1 - fade) > countAlpha) {
      count = previous.count
      countAlpha = previous.count.alpha * (1 - fade)
    }
    showCount(count, countAlpha)
    const siblingAlpha = out.sibling ?? 0
    if (sibling.current) {
      sibling.current.style.opacity = String(siblingAlpha)
      sibling.current.style.visibility = siblingAlpha > 0.01 ? 'visible' : 'hidden'
    }
    if (shownScene.current !== index) {
      shownScene.current = index
      setSceneIndex(index)
    }
    const nextTag = out.tag ?? 'synthetic'
    if (shownTag.current !== nextTag) {
      shownTag.current = nextTag
      setTag(nextTag)
    }
  }, [box.width, box.height, data, reduced, rtl, s, method, scenes, line, showCount])

  // The stage: one canvas, drawn on every animation frame while the story plays, and once after any change otherwise.
  useEffect(() => {
    const element = canvas.current
    if (element === null || story === null || story === 'missing') return
    stage.current = new Stage(element, story.images)
    colours.current = null
    dirty.current = true
    return () => {
      stage.current = null
    }
  }, [story])
  useEffect(() => {
    if (stage.current === null || box.width === 0) return
    stage.current.resize(box.width, box.height, window.devicePixelRatio || 1)
    dirty.current = true
  }, [box.width, box.height, story])
  useEffect(() => {
    // a theme or a language change reads the colours again
    const observer = new MutationObserver(() => {
      colours.current = null
      dirty.current = true
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style', 'lang'] })
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    dirty.current = true
  }, [drawAt])
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const step = Math.min(64, now - last)
      last = now
      if (running.current) {
        time.current = Math.min(line.total, time.current + step / slow())
        dirty.current = true
        if (time.current >= line.total) {
          setRun(false)
          setEnded(true)
        }
      }
      if (dirty.current) {
        dirty.current = false
        drawAt(time.current)
        stageBox.current?.setAttribute('data-time', String(Math.round(time.current)))
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [drawAt, setRun, stageBox, line])

  /** Moves the clock. A jump (`how` given) skips the fade from the scene before, which was never on the stage; from a
   * pointer it fades from what the stage shows, from the keyboard it changes at once, and the rail's pill likewise. */
  const seek = useCallback((at: number, play: boolean, how: How | null = null) => {
    const target = Math.max(0, Math.min(line.total, at))
    if (how !== null) {
      skipEntry.current = sceneAt(scenes, line, target).index
      jump.current = how === 'pointer' && stage.current?.snapshot('jump') ? { start: performance.now() } : null
      const element = rail.current
      if (element !== null) {
        if (how === 'keyboard') {
          element.dataset.instant = ''
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => delete element.dataset.instant)))
        } else delete element.dataset.instant
      }
    }
    time.current = target
    dirty.current = true
    setEnded(target >= line.total)
    setRun(play && target < line.total)
  }, [setRun, line, scenes])
  // The checks' hook (biometric-storytelling, checks.md), in a development build only: any moment can be drawn.
  useEffect(() => {
    if (!import.meta.env.DEV) return
    // frame(at) draws a moment and holds the clock there without changing the controls, so a recording made frame by
    // frame shows the story as it plays
    const hook = {
      seek: (at: number, play = false) => seek(at, play),
      frame: (at: number) => {
        running.current = false
        time.current = Math.max(0, Math.min(line.total, at))
        dirty.current = true
      },
      time: () => time.current,
      starts: line.starts,
      total: line.total,
      scenes: scenes.map((scene) => scene.id),
    }
    ;(window as unknown as { mbsStory?: typeof hook }).mbsStory = hook
    return () => {
      delete (window as unknown as { mbsStory?: typeof hook }).mbsStory
    }
  }, [seek, line, scenes])
  const toggle = useCallback((how: How) => {
    if (ended) return seek(0, true, how)
    setRun(!running.current)
  }, [ended, seek, setRun])
  // Previous: back to the start of the scene, or to the scene before when it has only just begun; next: the next scene,
  // or the story's last frame.
  const previous = useCallback((how: How) => {
    const { index, local } = sceneAt(scenes, line, time.current)
    seek(line.starts[local > 1200 || index === 0 ? index : index - 1]!, running.current || ended, how)
  }, [scenes, line, seek, ended])
  const next = useCallback((how: How) => {
    const { index } = sceneAt(scenes, line, time.current)
    if (index + 1 < scenes.length) seek(line.starts[index + 1]!, running.current || ended, how)
    else seek(line.total, false, how)
  }, [scenes, line, seek, ended])
  const completeBeat = useCallback(() => {
    const { index, local } = sceneAt(scenes, line, time.current)
    const end = scenes[index]!.beats.find((at) => at > local + 1)
    if (end !== undefined) seek(line.starts[index]! + end, running.current || time.current === 0, 'pointer')
  }, [scenes, line, seek])

  // Keys (approved on 2026-12-12): Space, the arrows (mirrored in Hebrew) and Escape; a key changes at once.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      const target = event.target as HTMLElement | null
      if (event.key === 'Escape') {
        if (heldBy.current.popover) return
        event.preventDefault()
        onClose()
      } else if (event.key === ' ') {
        if (target?.closest('button, input, select, textarea, a')) return
        event.preventDefault()
        toggle('keyboard')
      } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault()
        if ((event.key === 'ArrowRight') !== rtl) next('keyboard')
        else previous('keyboard')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle, next, previous, onClose, rtl])

  // Pauses while the scene's info is open or the window is hidden, and resumes after, if it was playing.
  const resumeAfter = useRef(false)
  const hold = useCallback((why: 'popover' | 'hidden', on: boolean) => {
    const held = heldBy.current
    const was = held.popover || held.hidden
    held[why] = on
    const now = held.popover || held.hidden
    if (!was && now) {
      resumeAfter.current = running.current
      setRun(false)
    } else if (was && !now && resumeAfter.current) setRun(true)
  }, [setRun])
  useEffect(() => {
    const element = said.current
    if (element === null) return
    const observer = new MutationObserver(() => hold('popover', element.querySelector('[aria-expanded="true"]') !== null))
    observer.observe(element, { attributes: true, subtree: true, attributeFilter: ['aria-expanded'] })
    const visibility = () => hold('hidden', document.hidden)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [hold, story])

  const heading = useRef<HTMLElement>(null)
  useEffect(() => heading.current?.focus(), [])
  const scene = scenes[sceneIndex] ?? scenes[0]!
  const rows = useMemo(() => {
    if (data === null) return null
    if (data.story === 'pores') return s.poreInfo[scene.id]?.(poreFacts(data), method) ?? null
    return s.info[scene.id]?.(facts(data)) ?? null
  }, [data, s, scene.id, method])
  const L = box.width > 0 ? layout(box.width, box.height) : null

  return (
    <section className="story" ref={heading} tabIndex={-1} aria-label={s.eyebrow[method]}>
      <header className="story__top">
        <IconButton icon="back" label={s.close} className="icon-btn--back" onClick={onClose} />
        <p className="eyebrow">{s.eyebrow[method]}</p>
        <span className="story__tag"><Tag>{tag === 'real' ? s.real : tag === 'research' ? s.research : s.synthetic}</Tag></span>
      </header>
      <div className="story__stage" ref={stageBox} data-scene={scene.id} onPointerDown={(event) => {
        if (event.button === 0 && data !== null && !(event.target as HTMLElement).closest('button')) completeBeat()
      }}>
        {story === 'missing' ? <p className="story__missing">{s.unavailable}</p>
          : story === null ? (waiting && <Waiting text={t.loading} />)
            : <canvas ref={canvas} aria-hidden="true" />}
        {data !== null && L !== null && (
          <div className="story__result below" ref={result} dir="ltr" aria-hidden="true"
            style={{ left: L.x1, width: L.x2 + L.s - L.x1, top: L.y + L.s + 22, opacity: 0 }}>
            <p className="story__count"><strong ref={counter}>0</strong><span ref={countLabel}>{s.kept}</span></p>
            <p className="story__verdict" ref={verdict}>{s.noMatch}</p>
            <div className="match-rail">
              <div className="match-track">
                <div className="match-groove"><i ref={fill} /></div>
                <b ref={tick} />
              </div>
              <div className="match-ends">
                <span>0</span>
                <span ref={tickWords}>
                  <span ref={tickValue}>{s.threshold(0)}</span>
                  <span ref={provisional} hidden><Tag>{t.fingerprint.methods.provisional}</Tag></span>
                </span>
              </div>
            </div>
          </div>
        )}
        {data !== null && (
          <button type="button" className="small story__sibling" ref={sibling} style={{ opacity: 0, visibility: 'hidden' }}
            onClick={onSibling}>{s.sibling[method]}</button>
        )}
      </div>
      <footer className="story__bottom">
        <div className="story__say" ref={said}>
          <p className="story__sentence">
            <TextSwap text={s.say[scene.id] ?? ''} />
            {rows !== null && (
              <InfoTip label={s.details} align="start">
                <InfoRows rows={rows} />
              </InfoTip>
            )}
          </p>
        </div>
        <div className="story__controls">
          <IconButton icon={ended ? 'replay' : playing ? 'pause' : 'play'} label={ended ? s.again : playing ? s.pause : s.play}
            className="story__play" onClick={(event) => toggle(howOf(event))} disabled={data === null} />
          <IconButton icon="previous" label={s.previous} className="icon-btn--flip" onClick={(event) => previous(howOf(event))}
            disabled={data === null} />
          <IconButton icon="next" label={s.next} className="icon-btn--flip" onClick={(event) => next(howOf(event))} disabled={data === null} />
          <span className="story__rail" ref={rail} role="group" aria-label={s.scene(sceneIndex + 1, scenes.length)}>
            {scenes.map((item, index) => (
              <button key={`${item.id}-${index}`} type="button" className={index === sceneIndex ? 'is-current' : undefined}
                aria-label={s.goTo(index + 1)} aria-current={index === sceneIndex ? 'step' : undefined}
                disabled={data === null} onClick={(event) => seek(line.starts[index]!, true, howOf(event))}><i /></button>
            ))}
            {/* the current scene: one pill that slides along the rail */}
            <span className="story__pill" aria-hidden="true" style={{ '--scene': sceneIndex } as CSSProperties} />
          </span>
        </div>
      </footer>
    </section>
  )
}
