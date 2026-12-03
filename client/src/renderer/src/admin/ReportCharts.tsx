// H62: the reports' two charts, in Light Table 3 (H22, approved on 2026-11-28): the scores standing on the results'
// rail as the one central object, and a quiet strip of attempts per day. Both run left to right in either language,
// as charts do. The marks keep Light Table's meanings: mark above the threshold, alert where another registered user
// led a search, ink not above it; no grid, no count axis and no standing counts: a bar is read out when it is pointed
// at or chosen by the keys. When the report changes, the bars reshape together on the same scale, or the old ones
// sink, the threshold slides and the new ones rise outward from it on a new scale.
// H63: a method's threshold is a handle on its rail: dragged, or moved by the arrow keys, with an edit icon that grows
// the handle into its editor (the same glass, morphing); while it is open, the new value is a knob on the rail, moved
// by dragging anywhere on the chart or by the keys, and the band between the two thresholds is shaded.
import { AnimatePresence, animate, motion, useMotionValue, type MotionValue } from 'motion/react'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import type { ReportBar, ReportCounts } from '../../../shared/bridge'
import { NumberRoll, useBox } from '../motion/parts'
import { D, EASE, spring, tween, useReduced } from '../motion/time'
import { Icon } from '../ui/Icon'

export type ScaleName = 'pairs' | 'similarity' | 'points'

// Where a score lies on the rail: pairs on ln(1 + pairs), the axis H60 calibrated the fingerprint on.
export const position = (scale: ScaleName, value: number) => (scale === 'pairs' ? Math.log1p(value) : value)
const valueAt = (scale: ScaleName, p: number) => (scale === 'pairs' ? Math.expm1(p) : p)
const TICKS: Record<ScaleName, number[]> = {
  pairs: [0, 10, 100, 1_000, 10_000, 100_000],
  similarity: [0, 0.25, 0.5, 0.75, 1],
  points: [0, 25, 50, 75, 100],
}
// Each scale's rail, the same for every report on it, so reports compare at a glance; scores beyond it widen it.
const RAIL: Record<ScaleName, [number, number]> = {
  pairs: [-0.1, Math.log1p(10_000)],
  similarity: [-0.05, 1],
  points: [0, 100],
}
export const counted = (counts: ReportCounts) => counts.accepted + counts.rejected
const ROOM = 44 // above the bars: the threshold's handle

export function railOf(scale: ScaleName, bars: ReportBar[]): [number, number] {
  const filled = bars.filter((bar) => counted(bar) > 0)
  const [low, high] = RAIL[scale]
  const first = filled[0]
  const last = filled.at(-1)
  return [Math.min(low, first === undefined ? low : position(scale, first.low)), Math.max(high, last === undefined ? high : position(scale, last.high))]
}

export interface LegendItem {
  key: 'above' | 'other' | 'below'
  label: string
}

// H63: the threshold's handle, and the change under way.
export interface ChartEdit {
  value: number // where the handle stands: the saved threshold, or the new value while it changes
  editing: boolean // a change is under way: the band shows
  open: boolean // the handle grew into its editor
  frozen: boolean // the password is asked: nothing moves
  min: number
  max: number
  step: number
  name: string // the handle's accessible name
  knob: string // the knob's, while the editor is open
  edit: string // the edit icon's
  unit: string
  valueText(value: number): string
  format(value: number): string
  onMove(value: number): void
  onRelease(): void // a drag of the handle ended
  onOpen(): void
  onCancel(): void
  editor: ReactNode
  dir: 'ltr' | 'rtl' // the editor's, as the page's
  width?: number // the editor's, where it holds more than a value (H64's policy)
}

// A value on the method's scale: within its bounds, in whole steps (a pair, or a thousandth of similarity).
export function snapped(value: number, edit: Pick<ChartEdit, 'min' | 'max' | 'step'>): number {
  const decimals = edit.step < 1 ? Math.round(-Math.log10(edit.step)) : 0
  const stepped = Math.round(Math.min(edit.max, Math.max(edit.min, value)) / edit.step) * edit.step
  return Number(stepped.toFixed(decimals))
}

const PARTS = [
  ['below', (c: ReportCounts) => c.rejected],
  ['other', (c: ReportCounts) => c.other],
  ['above', (c: ReportCounts) => c.accepted - c.other],
] as const

// A bar's parts from its top down (it stands on its floor): not above the threshold, led by another registered user,
// above the threshold.
function Parts({ counts }: { counts: ReportCounts }) {
  const total = Math.max(1, counted(counts))
  return (
    <>
      {PARTS.map(([name, part]) => {
        const n = part(counts)
        return n > 0 ? <span key={name} className={`bar__part bar__part--${name}`} style={{ flexGrow: n / total }} /> : null
      })}
    </>
  )
}

export function ScoresChart({ code, bars, scale, threshold, wide, label, caption, locale, readout, empty, edit = null }: {
  code: string // the report's: a new report resets the chosen bar
  bars: ReportBar[]
  scale: ScaleName
  threshold: number
  wide: boolean // the combined test's rail, as wide as on its result
  label: string // the threshold's words, where no handle stands
  caption: string
  locale: string
  readout(bar: ReportBar): ReactNode
  empty: ReactNode | null // said over an empty rail
  edit?: ChartEdit | null
}) {
  const reduced = useReduced()
  const [plot, box] = useBox<HTMLDivElement>()
  const w = box.width
  const h = box.height
  const [chosen, setChosen] = useState<{ k: number; by: 'pointer' | 'keys' } | null>(null)
  const [shownCode, setShownCode] = useState(code)
  if (shownCode !== code) {
    setShownCode(code)
    setChosen(null)
  }
  // The first scale appears with the page; a scale that replaces another rises from the rail.
  const [firstScale] = useState(scale)
  const [rose, setRose] = useState(false)
  if (!rose && scale !== firstScale) setRose(true)
  const line = useId()
  const dragging = useRef(false)

  const [r0, r1] = railOf(scale, bars)
  const share = (value: number) => (position(scale, value) - r0) / (r1 - r0 || 1)
  const xOf = (value: number) => Math.min(w, Math.max(0, share(value) * w))
  // A report without attempts says so over its empty rail.
  const filled = empty === null ? bars.filter((bar) => counted(bar) > 0) : []
  const most = Math.max(1, ...filled.map(counted))
  const selected = chosen === null || edit?.editing ? undefined : filled.find((bar) => bar.k === chosen.k)
  const savedX = xOf(threshold)
  const value = edit?.value ?? threshold
  const tall = Math.max(0, h - ROOM)

  // The handle and the knob follow the new value; the saved threshold's tick slides to its own. Two motion values
  // carry them, written to the chart's CSS variables (--x, --tick, the band and the fill) rather than bound to elements:
  // an element that mounts later (the editor's knob, the combined test's label) then never resets them.
  const body = useRef<HTMLDivElement>(null)
  const x = useMotionValue(0)
  const tickX = useMotionValue(0)
  const keyed = useRef(false)
  const measured = useRef(-1) // the width the positions were last set for: a new width places them at once
  const width = useRef(0)
  const target = xOf(value)
  const paint = useCallback(() => {
    const element = body.current
    if (element === null) return
    const at = x.get()
    const tick = tickX.get()
    element.style.setProperty('--x', `${at}px`)
    element.style.setProperty('--tick', `${tick}px`)
    element.style.setProperty('--band-left', `${Math.min(at, tick)}px`)
    element.style.setProperty('--band-width', `${Math.abs(at - tick)}px`)
    element.style.setProperty('--fill', String(width.current > 0 ? Math.max(0, 1 - at / width.current) : 0))
  }, [x, tickX])
  useEffect(() => {
    const off = [x.on('change', paint), tickX.on('change', paint)]
    return () => off.forEach((stop) => stop())
  }, [x, tickX, paint])
  useLayoutEffect(() => {
    const resized = measured.current !== w
    measured.current = w
    width.current = w
    if (dragging.current) return
    if (keyed.current || resized || w === 0) {
      keyed.current = false
      x.jump(target)
      tickX.jump(savedX)
      paint()
      return
    }
    const run = animate(x, target, edit?.editing ? spring('drag') : tween(D.chartMove, EASE.inOut))
    const tick = animate(tickX, savedX, tween(D.chartMove, EASE.inOut))
    return () => {
      run.stop()
      tick.stop()
    }
  }, [target, savedX, w]) // eslint-disable-line react-hooks/exhaustive-deps

  // The value under the pointer, on the scale and within the rail.
  const valueOf = (px: number) => snapped(valueAt(scale, r0 + (Math.min(w, Math.max(0, px)) / (w || 1)) * (r1 - r0)), edit ?? { min: 0, max: 1, step: 1 })

  function choose(next: { k: number; by: 'pointer' | 'keys' } | null) {
    setChosen(next)
  }

  // Bars are chosen by pointing at their column, or by the arrow keys while the chart has focus.
  function pointAt(event: PointerEvent<HTMLDivElement>) {
    const px = event.clientX - event.currentTarget.getBoundingClientRect().left
    if (edit?.open) {
      if (dragging.current && !edit.frozen) {
        x.set(Math.min(w, Math.max(0, px)))
        edit.onMove(valueOf(px))
      }
      return
    }
    if (edit?.editing) return
    const under = filled.find((bar) => px >= xOf(bar.low) && px < xOf(bar.high))
    if (under !== undefined) choose({ k: under.k, by: 'pointer' })
    else if (chosen?.by === 'pointer') choose(null)
  }

  // While the editor is open, a press anywhere on the chart moves the new value there and drags it.
  function pressPlot(event: PointerEvent<HTMLDivElement>) {
    if (!edit?.open || edit.frozen || event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    dragging.current = true
    const px = event.clientX - event.currentTarget.getBoundingClientRect().left
    x.set(Math.min(w, Math.max(0, px)))
    edit.onMove(valueOf(px))
  }

  function endDrag() {
    if (!dragging.current) return
    dragging.current = false
    if (edit !== null) void animate(x, xOf(edit.value), spring('drag'))
  }

  function keys(event: KeyboardEvent<HTMLDivElement>) {
    if (edit?.editing || filled.length === 0) return
    const now = selected === undefined ? -1 : filled.indexOf(selected)
    let next: number | null = null
    if (event.key === 'ArrowRight') next = now < 0 ? 0 : Math.min(filled.length - 1, now + 1)
    else if (event.key === 'ArrowLeft') next = now < 0 ? filled.length - 1 : Math.max(0, now - 1)
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = filled.length - 1
    else if (event.key === 'Escape' && chosen !== null) {
      event.preventDefault()
      choose(null)
      return
    }
    if (next === null) return
    event.preventDefault()
    choose({ k: filled[next]!.k, by: 'keys' })
  }

  // The keys of the handle and of the knob; Shift, or Page Up and Down, move ten steps.
  function stepKeys(event: KeyboardEvent<HTMLElement>, opensOnEnter: boolean) {
    if (edit === null || edit.frozen) return
    if (opensOnEnter && event.key === 'Enter') {
      event.preventDefault()
      edit.onOpen()
      return
    }
    if (event.key === 'Escape' && edit.editing) {
      event.preventDefault()
      edit.onCancel()
      return
    }
    const by = (event.shiftKey ? 10 : 1) * edit.step
    const moves: Record<string, number> = {
      ArrowRight: edit.value + by, ArrowUp: edit.value + by, ArrowLeft: edit.value - by, ArrowDown: edit.value - by,
      PageUp: edit.value + 10 * edit.step, PageDown: edit.value - 10 * edit.step, Home: edit.min, End: edit.max,
    }
    const next = moves[event.key]
    if (next === undefined) return
    event.preventDefault()
    event.stopPropagation()
    keyed.current = true
    edit.onMove(snapped(next, edit))
  }

  const ticks = TICKS[scale].filter((v) => position(scale, v) >= r0 - 1e-9 && position(scale, v) <= r1 + 1e-9)
  const plotClass = ['chart__plot', edit?.open && !edit.frozen ? 'chart__plot--drag' : ''].filter(Boolean).join(' ')

  return (
    <figure className={wide ? 'chart chart--wide' : 'chart'}>
      <figcaption className="visually-hidden">{caption}</figcaption>
      <div className="chart__top">
        <AnimatePresence initial={false}>
          {selected !== undefined && (
            <motion.p key="readout" className="chart__readout" aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              transition={tween(D.colour)}>
              {readout(selected)}
            </motion.p>
          )}
        </AnimatePresence>
        <p className="visually-hidden" id={line} aria-live="polite">{selected === undefined ? '' : readout(selected)}</p>
      </div>
      <div ref={body} className="chart__body" dir="ltr">
        <div ref={plot} className={plotClass} tabIndex={edit?.editing ? -1 : 0} role="group" aria-label={caption} aria-describedby={line}
          onKeyDown={keys} onPointerDown={pressPlot} onPointerMove={pointAt} onPointerUp={endDrag} onPointerCancel={endDrag}
          onPointerLeave={() => chosen?.by === 'pointer' && choose(null)}>
          {w > 0 && (
            <div className="chart__bars" style={{ top: ROOM }}>
              <AnimatePresence initial={false}>
                <motion.div key={scale} className="chart__family" style={{ originY: 1 }}
                  exit={reduced ? { opacity: 0, transition: tween(D.chartSink) } : { scaleY: 0, opacity: 0.5, transition: tween(D.chartSink) }}>
                  <AnimatePresence initial={rose}>
                    {filled.map((bar) => {
                      const left = xOf(bar.low) + 1
                      const width = Math.max(2, xOf(bar.high) - xOf(bar.low) - 3)
                      const scaleY = Math.max(0.015, counted(bar) / most)
                      const late = 110 + 40 * Math.log2(1 + Math.abs(bar.k))
                      return (
                        <motion.div key={bar.k} className={selected?.k === bar.k ? 'bar bar--chosen' : 'bar'} style={{ originY: 1 }}
                          initial={rose && reduced ? { opacity: 0, x: left, width, scaleY } : { x: left, width, scaleY: 0 }}
                          animate={{ x: left, width, scaleY, opacity: 1 }}
                          exit={reduced ? { opacity: 0, transition: tween(D.chartSink) } : { scaleY: 0, transition: tween(D.chartSink) }}
                          transition={rose
                            ? { scaleY: tween(D.chartRise, EASE.out, late), opacity: tween(200, EASE.out, late), default: spring('layout') }
                            : spring('layout')}>
                          <Parts counts={bar} />
                        </motion.div>
                      )
                    })}
                  </AnimatePresence>
                </motion.div>
              </AnimatePresence>
            </div>
          )}
          {w > 0 && selected !== undefined && (
            <span className="bar-count" style={{ left: xOf(selected.low) + (xOf(selected.high) - xOf(selected.low)) / 2, bottom: (counted(selected) / most) * tall + 6 }}>
              {counted(selected).toLocaleString(locale)}
            </span>
          )}
          {w > 0 && edit?.editing && <span className="chart__band" style={{ top: ROOM - 6 }} />}
          {w > 0 && <span className="chart__tick" />}
          <AnimatePresence>
            {empty !== null && (
              <motion.div key="empty" className="chart__empty" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween(D.enter) }} exit={{ opacity: 0, transition: tween(D.exit) }}>
                {empty}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <div className="chart__rail">
          <span className="chart__groove" />
          <span className="chart__fill" />
        </div>
        <div className="chart__ticks">
          <AnimatePresence initial={false}>
            <motion.div key={scale} className="chart__tick-set" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween(D.swapIn, EASE.out, 120) }}
              exit={{ opacity: 0, transition: tween(D.swapOut) }}>
              {w > 0 && ticks.map((tick) => (
                <span key={tick} className="chart__tick-label" style={{ left: xOf(tick) }}>{tick.toLocaleString(locale)}</span>
              ))}
            </motion.div>
          </AnimatePresence>
        </div>
        {w > 0 && (edit === null
          ? <span className="chart__label"><span className="chart__label-inner">{label}</span></span>
          : <Handle edit={edit} x={x} w={w} xOf={xOf} valueOf={valueOf} onDrag={(on) => (dragging.current = on)} onKeyed={() => (keyed.current = true)} stepKeys={stepKeys} />)}
      </div>
      <ul className="visually-hidden">
        {filled.map((bar) => <li key={bar.k}>{readout(bar)}</li>)}
      </ul>
    </figure>
  )
}

const EDITOR_WIDTH = 344

// The threshold as a handle on the rail: grabbed and dragged directly, or moved by the arrow keys; its edit icon grows
// the handle into the editor (the same object, morphing), which opens beside the threshold's line so the line and its
// knob stay in sight, and holds the password step too.
function Handle({ edit, x, w, xOf, valueOf, onDrag, onKeyed, stepKeys }: {
  edit: ChartEdit
  x: MotionValue<number>
  w: number
  xOf(value: number): number
  valueOf(px: number): number
  onDrag(on: boolean): void // a drag of the handle starts or ends
  onKeyed(): void // the next move comes from the keys, and is instant
  stepKeys(event: KeyboardEvent<HTMLElement>, opensOnEnter: boolean): void
}) {
  const reduced = useReduced()
  const grab = useRef<{ start: number; from: number } | null>(null)
  const [held, setHeld] = useState(false)
  const slider = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  // Where the editor opened: beside the line, on the side with more room; it stays there while the value moves.
  const [openedAt, setOpenedAt] = useState<number | null>(null)
  if (edit.open && openedAt === null) setOpenedAt(xOf(edit.value))
  if (!edit.open && openedAt !== null) setOpenedAt(null)
  const at = openedAt ?? 0
  const wide = Math.min(edit.width ?? EDITOR_WIDTH, w)
  const right = at < w / 2
  const left = right ? Math.min(at + 18, Math.max(0, w - wide)) : Math.max(0, at - 18 - wide)
  // An editor taller than the room under the chart's top rises as much as the window needs, so its foot stays in
  // sight in the smallest window (H64's policy holds more than a value); it follows its own height as it changes.
  const editorBox = useRef<HTMLDivElement>(null)
  const [lift, setLift] = useState(0)
  useLayoutEffect(() => {
    const element = editorBox.current
    if (!edit.open || element === null) return
    const place = () => {
      const parent = (element.offsetParent ?? document.body).getBoundingClientRect()
      const room = window.innerHeight - 12 - parent.top
      setLift(Math.max(8 - parent.top, Math.min(0, room - element.offsetHeight)))
    }
    place()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    observer?.observe(element)
    window.addEventListener('resize', place)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [edit.open])

  // The focus follows the change: into the editor's own field when it opens (ThresholdEditor), back to the handle
  // when it closes.
  const wasOpen = useRef(edit.open)
  useLayoutEffect(() => {
    if (wasOpen.current && !edit.open) {
      const active = document.activeElement
      if (active === null || active === document.body || !document.contains(active)) slider.current?.focus({ preventScroll: true })
    }
    wasOpen.current = edit.open
  }, [edit.open])

  return (
    <>
      <span className="chart__line" aria-hidden="true" />
      <AnimatePresence initial={false}>
        {!edit.open && (
          <motion.div key="handle" className={held ? 'handle handle--held' : 'handle'}
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1, transition: spring('pop') }}
            exit={reduced ? { opacity: 0, transition: tween(D.menuOut) } : { opacity: 0, scale: 0.9, transition: tween(D.menuOut) }}>
            <div
              ref={slider}
              className="handle__slider"
              role="slider"
              tabIndex={0}
              aria-label={edit.name}
              aria-valuemin={edit.min}
              aria-valuemax={edit.max}
              aria-valuenow={edit.value}
              aria-valuetext={edit.valueText(edit.value)}
              aria-orientation="horizontal"
              onKeyDown={(event) => stepKeys(event, true)}
              onPointerDown={(event) => {
                if (edit.frozen || event.button !== 0) return
                event.preventDefault()
                event.currentTarget.setPointerCapture?.(event.pointerId)
                grab.current = { start: event.clientX, from: x.get() }
                onDrag(true)
                setHeld(true)
              }}
              onPointerMove={(event) => {
                if (grab.current === null) return
                const px = Math.min(w, Math.max(0, grab.current.from + event.clientX - grab.current.start))
                x.set(px)
                const next = valueOf(px)
                if (next !== edit.value) edit.onMove(next)
              }}
              onPointerUp={() => {
                if (grab.current === null) return
                grab.current = null
                onDrag(false)
                setHeld(false)
                void animate(x, xOf(edit.value), spring('drag'))
                edit.onRelease()
              }}
              onPointerCancel={() => {
                grab.current = null
                onDrag(false)
                setHeld(false)
              }}
            >
              <Icon name="grip" className="handle__grip" />
              <span className="handle__value"><NumberRoll value={edit.value} format={edit.format} /></span>
              {edit.unit !== '' && <span className="handle__unit">{edit.unit}</span>}
            </div>
            {!edit.frozen && (
              <button type="button" className="handle__edit" aria-label={edit.edit} onClick={() => edit.onOpen()}>
                <Icon name="edit" />
              </button>
            )}
          </motion.div>
        )}
        {edit.open && (
          <motion.div key="editor" ref={editorBox} layout className="editor glass" dir={edit.dir} role="dialog" aria-label={edit.name}
            style={{ borderRadius: 18, left, top: lift, width: wide, transformOrigin: right ? 'top left' : 'top right' }}
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9, y: -6 }} animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0, transition: tween(D.menuOut) } : { opacity: 0, scale: 0.96, transition: tween(D.menuOut) }}
            transition={spring('pop')}>
            <motion.div className="editor__body" layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween(180, EASE.out, 90) }}
              exit={{ opacity: 0, transition: tween(80) }}>
              {edit.editor}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {edit.open && (
        <motion.div
          ref={knob}
          className="knob"
          role="slider"
          tabIndex={edit.frozen ? -1 : 0}
          aria-label={edit.knob}
          aria-valuemin={edit.min}
          aria-valuemax={edit.max}
          aria-valuenow={edit.value}
          aria-valuetext={edit.valueText(edit.value)}
          aria-disabled={edit.frozen || undefined}
          aria-orientation="horizontal"
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1, transition: tween(D.enter) }}
          onKeyDown={(event) => {
            onKeyed()
            stepKeys(event, false)
          }}
        />
      )}
    </>
  )
}

// The attempts of each day (each hour today, each week in a long range): bars only, quiet, under the report's figure.
// A slot under the pointer is named in the strip's title; for screen readers the title and one sentence about its
// busiest slot.
export function DaysStrip({ slots, title, describe, slotName }: {
  slots: ReportCounts[]
  title: string
  describe: string | null
  slotName(index: number, count: number): string
}) {
  const [hover, setHover] = useState<number | null>(null)
  const most = Math.max(1, ...slots.map(counted))
  const pointed = hover === null || hover >= slots.length ? null : hover
  return (
    <figure className="perday">
      <figcaption className="perday__title">
        <span aria-hidden={pointed !== null || undefined}>{pointed === null ? title : slotName(pointed, counted(slots[pointed]!))}</span>
        {describe !== null && <span className="visually-hidden"> {describe}</span>}
      </figcaption>
      <div className="perday__bars" dir="ltr" onPointerLeave={() => setHover(null)}>
        {slots.map((slot, index) => (
          <div key={index} className="perday__slot" onPointerEnter={() => setHover(index)}>
            <motion.div className={pointed === index ? 'perday__bar perday__bar--on' : 'perday__bar'} style={{ originY: 1 }} initial={false}
              animate={{ scaleY: counted(slot) === 0 ? 0 : Math.max(0.04, counted(slot) / most) }} transition={spring('layout')}>
              <Parts counts={slot} />
            </motion.div>
          </div>
        ))}
      </div>
    </figure>
  )
}

