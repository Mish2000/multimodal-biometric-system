// The stored template (H33) in Light Table 3, flow 3 (H22, 2026-11-30), as Light Table v2 designed it: the capture, and
// what the methods made of it, as glass sheets over it. Once the screen opens they rise from the capture, which has just
// flown here from the enrolment's tray; choosing a layer turns the stack to face the reader with that sheet in front, and
// on the points one point's 128 values open from it. The column names the layer in a few words; the rest is behind info
// controls. The data came once from the server's memory before sealing, and lives only in this screen (H14).
import { AnimatePresence, animate, motion } from 'motion/react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, ViewTransition, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import type { SavedEnrolment, SavedTemplate } from '../../../shared/bridge'
import { Chip, InfoRows, InfoTip, TextSwap, useBox } from '../motion/parts'
import { D, EASE, instant, ms, spring, tween, useReduced } from '../motion/time'
import { useSession } from '../session'
import { Plate } from '../ui/Plate'
import { Tag } from '../ui/Tag'
import { Checks, type Captured } from './checks'
import { decodePoints, descriptorOf, fromBase64, heatmapLines, megabytes, nearest, sealedBytes, SIFT_BINS, SIFT_CELLS, type Points } from './data'
import { templatePlate } from './Enrolment'
import { viewTransitionDone } from './flow'

type Layer = 'capture' | 'pores' | 'points' | 'template' | 'sealed'
const ORDER: Layer[] = ['capture', 'pores', 'points', 'template', 'sealed']
/** The isometric view of the stack: tilted back, then turned in its plane; Hebrew turns the other way. */
const TILT = 54
const TURN = -34
/** The gap between two sheets, as a share of the sheet's side. */
const GAP = 0.17

function cssColor(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}
const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.trim().slice(at, at + 2), 16))
const pairsOf = (text: string | null | undefined): Float32Array => {
  if (!text) return new Float32Array(0)
  const raw = fromBase64(text)
  return new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 8) * 2)
}

// Where each sheet goes: how far it lies above the capture, in sheets, and how much of it shows.
function placeOf(layer: Layer, chosen: Layer | null, reduced: boolean, layers: Layer[]): { z: number; opacity: number } {
  const at = layers.indexOf(layer)
  if (chosen === null) {
    if (!reduced) return { z: at, opacity: 1 }
    return { z: at * 0.002, opacity: layer === 'capture' || layer === 'pores' || layer === 'points' ? 1 : 0 }
  }
  const focus = layers.indexOf(chosen)
  if (at > focus) return { z: reduced ? at * 0.002 : at + 4, opacity: 0 }
  if (at === focus) return { z: at * 0.002, opacity: 1 }
  // Under the chosen sheet: the capture shows through the pores and the points, faintly under the rest.
  if (layer === 'capture') return { z: 0, opacity: chosen === 'pores' || chosen === 'points' ? 1 : 0.12 }
  return { z: at * 0.002, opacity: 0 }
}

export function Template({ saved, captures, finger, onDone }: {
  saved: SavedEnrolment
  captures: Record<number, Captured>
  finger: number
  onDone: () => void
}) {
  const { t, language } = useSession()
  const f = t.fingerprint
  const tt = f.template
  const reduced = useReduced()
  const rtl = language === 'he'
  const locale = language === 'he' ? 'he-IL' : 'en-GB'
  const number = (value: number) => value.toLocaleString(locale)
  const [tab, setTab] = useState(0)
  const [layer, setLayer] = useState<Layer | null>(null)
  const [via, setVia] = useState<'pointer' | 'keyboard'>('pointer')
  const [entered, setEntered] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const template = saved.templates[tab]
  const capture = template ? captures[template.placement] : undefined
  const points = useMemo(() => (template ? decodePoints(template.points, template.descriptors) : null), [template])
  const pores = useMemo(() => pairsOf(template?.pores), [template])
  const withPores = saved.templates.some((each) => Boolean(each.pores))
  const layers = withPores ? ORDER : ORDER.filter((each) => each !== 'pores')

  useEffect(() => heading.current?.focus(), [])

  // The stack: its rig turns, its sheets rise and fall. Each change animates from where things stand now.
  const rig = useRef<HTMLDivElement>(null)
  const sheets = useRef(new Map<Layer, HTMLDivElement>())
  const running = useRef<Array<{ stop(): void }>>([])
  const moment = useRef(false)
  const momentEnds = useRef(0)
  function arrange(chosen: Layer | null, how: 'moment' | 'turn' | 'instant' | 'fast') {
    for (const each of running.current) each.stop()
    running.current = []
    const element = rig.current
    if (element === null) return
    const side = element.offsetWidth || 360
    const dir = rtl ? -1 : 1
    const flat = reduced || chosen !== null
    // Tilted, the stack rises from its capture, so it stands a little lower to stay in the middle of the stage.
    const rigTo = { rotateX: flat ? 0 : TILT, rotateZ: flat ? 0 : TURN * dir, y: flat ? 0 : side * 0.12 }
    // A layer is reached in 550 ms on H22's ease-out, which never overshoots. A spring here, animated on the element
    // itself, swung the stack past its angle (to 112 degrees on its way from 54 to 0, measured frame by frame in
    // Electron), so the turn is a fixed curve.
    const options = (index: number) =>
      how === 'instant' ? instant
        : how === 'fast' ? tween(150)
        : reduced ? tween(160, EASE.colour)
        : how === 'moment' ? tween(450, EASE.out, 360 + 60 * index)
        : tween(550, EASE.out)
    const rigOptions = how === 'instant' ? instant : how === 'fast' ? tween(150) : reduced ? instant
      : how === 'moment' ? tween(600, EASE.inOut) : tween(550, EASE.out)
    running.current.push(animate(element, rigTo, rigOptions))
    layers.forEach((each, index) => {
      const sheet = sheets.current.get(each)
      if (!sheet) return
      const place = placeOf(each, chosen, reduced, layers)
      running.current.push(animate(sheet, { z: place.z * side * GAP, opacity: place.opacity }, options(index)))
    })
    moment.current = how === 'moment'
    window.clearTimeout(momentEnds.current)
    if (how === 'moment') momentEnds.current = window.setTimeout(() => { moment.current = false }, ms(1200))
  }

  // The moment starts once the captures have landed: after the change of screen.
  useEffect(() => {
    let current = true
    void viewTransitionDone().then(() => {
      if (!current) return
      setEntered(true)
      arrange(null, reduced ? 'instant' : 'moment')
    })
    return () => {
      current = false
      for (const each of running.current) each.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // A press or Escape ends the moment at once; Escape then leaves a layer, and the values before it.
  useEffect(() => {
    const press = () => {
      if (moment.current) arrange(layer, 'fast')
    }
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') press()
    }
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('keydown', key, true)
    }
  })

  function choose(next: Layer | null, how: 'pointer' | 'keyboard') {
    setVia(how)
    setLayer(next)
    arrange(next, how === 'keyboard' ? 'instant' : 'turn')
  }

  if (!template || !capture || !points) return null
  const heads: Record<Layer, string> = {
    capture: tt.heads.capture,
    pores: tt.heads.pores(number(pores.length / 2)),
    points: tt.heads.points(number(points.count)),
    template: tt.heads.template(number(points.count)),
    sealed: tt.heads.sealed,
  }
  const lines: Record<Layer, string> = {
    capture: tt.lines.capture,
    pores: tt.lines.pores,
    points: tt.lines.points,
    template: tt.lines.template(megabytes(template.template_length)),
    sealed: tt.lines.sealed,
  }
  const figures: Record<Layer, string> = {
    capture: '1000 ppi',
    pores: number(pores.length / 2),
    points: number(points.count),
    template: `${megabytes(template.template_length)} MB`,
    sealed: 'AES-256-GCM',
  }
  // H72: SIFT + geometry checks the placements; OpenCV SIFT's count is listed with the other methods'.
  const referee = saved.referee ?? 'opencv-sift'
  const others = (saved.method_comparisons ?? []).filter((method) => method.algorithm !== referee)
  const methods = ['opencv-sift', ...(saved.prepared_methods ?? []).map((method) => method.algorithm)]
  const fingerName = f.fingers[finger] ?? ''

  function keyList(event: KeyboardEvent<HTMLDivElement>) {
    const all: Array<Layer | null> = [null, ...layers]
    const at = all.indexOf(layer)
    const to = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? Math.min(all.length - 1, at + 1)
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? Math.max(0, at - 1)
      : event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : null
    if (to === null) return
    event.preventDefault()
    choose(all[to] ?? null, 'keyboard')
    event.currentTarget.querySelectorAll<HTMLButtonElement>('button')[to]?.focus()
  }

  return (
    <section className="flow template" onKeyDown={(event) => {
      if (event.key === 'Escape' && layer !== null && !event.defaultPrevented) choose(null, 'keyboard')
    }}>
      <div className="flow__column">
        <p className="eyebrow">{tt.eyebrow} · <bdi>{fingerName}</bdi></p>
        <h1 ref={heading} tabIndex={-1} className="flow__title template__title">
          <TextSwap text={layer === null ? tt.title : heads[layer]} />
        </h1>
        <p className="lead flow__line template__line">
          <TextSwap text={layer === null ? tt.line : lines[layer]} />
          <InfoTip label={layer === null ? tt.about : tt.aboutLayer(tt.layers[layer])}>
            {layer === null && <>
              <p className="popover__text">{tt.details.overview}</p>
              <p className="popover__text">{tt.stored(methods.map((code) => f.methodNames[code] ?? code).join(', '))}</p>
              {saved.pending_methods.length > 0 && (
                <p className="popover__text">{tt.pending(saved.pending_methods.map((code) => f.methodNames[code] ?? code).join(', '))}</p>
              )}
            </>}
            {layer === 'capture' && <>
              <p className="popover__text">{tt.details.capture}</p>
              <Checks checks={capture.checks} />
            </>}
            {layer === 'pores' && <p className="popover__text">{tt.details.pores}</p>}
            {layer === 'points' && <p className="popover__text">{tt.details.points}</p>}
            {layer === 'template' && <p className="popover__text">{tt.details.template(number(points.count), number(points.count * 128))}</p>}
            {layer === 'sealed' && <>
              <p className="popover__text">{tt.details.sealed}</p>
              <InfoRows rows={[
                [tt.row, <code key="id">{template.id}</code>],
                ['algorithm', <code key="a">{template.algorithm}</code>],
                ['version', <code key="v">{template.version.slice(0, 12)}</code>],
                ['created_at', <code key="c">{template.created_at}</code>],
                ['data', f.bytes(template.sealed.length)],
              ]} />
              <p className="popover__text">{tt.structure(methods.map((code) => f.methodNames[code] ?? code).join(', '))}</p>
            </>}
          </InfoTip>
        </p>
        <div className="layer-list" role="radiogroup" aria-label={tt.layersLabel} onKeyDown={keyList}>
          {[null, ...layers].map((each) => {
            const on = layer === each
            return (
              <button key={each ?? 'all'} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1}
                className={on ? 'layer-list__item is-on' : 'layer-list__item'}
                onClick={(event) => choose(each, event.detail === 0 ? 'keyboard' : 'pointer')}>
                {on && <motion.span className="layer-list__mark" layoutId="template-layer" aria-hidden="true"
                  transition={via === 'keyboard' || reduced ? instant : spring('slide')} />}
                <span className="layer-list__name">{each === null ? tt.overview : tt.layers[each]}</span>
                {each !== null && <span className="layer-list__figure">{figures[each]}</span>}
              </button>
            )
          })}
        </div>
        <Placements saved={saved} captures={captures} tab={tab} onTab={(index, how) => {
          setVia(how)
          setTab(index)
        }} via={via} reduced={reduced} />
        <div className="flow__actions">
          <button type="button" className="primary" onClick={onDone}>{f.done}</button>
          <InfoTip label={tt.why} floating>
            <InfoRows rows={[
              [tt.referee(f.methodNames[referee] ?? referee, saved.threshold), <PairList key="referee" pairs={saved.pairs} />],
              ...others.map((method): [ReactNode, ReactNode] => [
                <span key="name" className="template__method">{f.methodNames[method.algorithm] ?? method.algorithm} · {tt.above(method.threshold)}
                  {method.threshold_provisional && <> <Tag>{tt.provisional}</Tag></>}</span>,
                <PairList key="pairs" pairs={method.pairs} />,
              ]),
              ...(saved.not_kept.length > 0 ? [[tt.notKeptTitle, tt.notKept(saved.not_kept.join(', '))] as [ReactNode, ReactNode]] : []),
              ...(saved.enrolment.replaced_previous ? [[tt.replacedTitle, tt.replaced] as [ReactNode, ReactNode]] : []),
            ]} />
          </InfoTip>
        </div>
      </div>
      <div className="flow__stage">
        <div className="template-stage" data-entered={entered ? 'yes' : undefined} data-layer={layer ?? 'all'}>
          <div className="template-stack" ref={rig} dir="ltr">
            {layers.map((each) => (
              <div key={each} className={`template-sheet template-sheet--${each}`} data-on={layer === each ? 'yes' : undefined}
                ref={(element) => {
                  if (element === null) sheets.current.delete(each)
                  else sheets.current.set(each, element)
                }}
                style={{ opacity: each === 'capture' ? 1 : 0 }}>
                {each === 'capture' && (tab === 0
                  ? <ViewTransition name={templatePlate(template.placement, true)} share="vt-plate" default="none">
                      <div className="template-sheet__plate"><Plate image={capture.image} size={480} fill /></div>
                    </ViewTransition>
                  : <div className="template-sheet__plate"><Plate key={capture.image} image={capture.image} size={480} fill className="template-swap" /></div>)}
                {each === 'pores' && <Dots key={tab} xy={pores} kind="pores" />}
                {each === 'points' && <PointsSheet key={tab} points={points} active={layer === 'points'} number={number} />}
                {each === 'template' && <Heatmap key={tab} points={points} />}
                {each === 'sealed' && <Sealed key={tab} template={template} />}
              </div>
            ))}
          </div>
          <p className="visually-hidden" aria-live="polite">{layer === null ? '' : `${heads[layer]}. ${lines[layer]}`}</p>
        </div>
      </div>
    </section>
  )
}

// The three placements as small plates; the chosen one's template is on the stack, ringed in ink.
function Placements({ saved, captures, tab, onTab, via, reduced }: {
  saved: SavedEnrolment
  captures: Record<number, Captured>
  tab: number
  onTab: (index: number, how: 'pointer' | 'keyboard') => void
  via: 'pointer' | 'keyboard'
  reduced: boolean
}) {
  const { t } = useSession()
  const tt = t.fingerprint.template
  const buttons = useRef<Array<HTMLButtonElement | null>>([])
  return (
    <div className="placements-pick" role="radiogroup" aria-label={tt.placements} onKeyDown={(event) => {
      const to = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? Math.min(saved.templates.length - 1, tab + 1)
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? Math.max(0, tab - 1) : null
      if (to === null) return
      event.preventDefault()
      onTab(to, 'keyboard')
      buttons.current[to]?.focus()
    }}>
      <span className="placements-pick__label" aria-hidden="true">{tt.placements}</span>
      {saved.templates.map((each, index) => {
        const image = captures[each.placement]?.image
        const plate = image ? <span className="placements-pick__plate"><Plate image={image} size={112} fill /></span> : null
        return (
          <button key={each.id} ref={(element) => { buttons.current[index] = element }} type="button" role="radio"
            aria-checked={index === tab} aria-label={tt.placement(each.placement)} tabIndex={index === tab ? 0 : -1}
            className="placements-pick__item" onClick={(event) => onTab(index, event.detail === 0 ? 'keyboard' : 'pointer')}>
            {plate && index > 0 ? <ViewTransition name={templatePlate(each.placement, false)} share="vt-plate" default="none">{plate}</ViewTransition> : plate}
            <span className="placements-pick__number" aria-hidden="true">{each.placement}</span>
            {index === tab && <motion.span className="placements-pick__ring" layoutId="template-placement" aria-hidden="true"
              transition={via === 'keyboard' || reduced ? instant : spring('slide')} />}
          </button>
        )
      })}
    </div>
  )
}

function PairList({ pairs }: { pairs: SavedEnrolment['pairs'] }) {
  const { t } = useSession()
  const tt = t.fingerprint.template
  return (
    <ul className="popover__list">
      {pairs.map((pair) => (
        <li key={`${pair.probe}-${pair.reference}`}>
          <span>{tt.pair(pair.probe, pair.reference)}</span>
          <span className="number">{pair.score ?? 0}</span>
          {pair.accepted ? <Tag tone="mark">{tt.match}</Tag> : <Tag tone="ink">{tt.noMatch}</Tag>}
        </li>
      ))}
    </ul>
  )
}

// A canvas the size of its sheet, drawn again when its size or data changes; the processor draws it (Plate.tsx).
function useSheetCanvas(draw: (context: CanvasRenderingContext2D, side: number) => void, deps: unknown[]) {
  const [box, size] = useBox<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const element = canvas.current
    const context = element?.getContext?.('2d', { willReadFrequently: true }) ?? null
    if (!element || !context || size.width === 0) return
    const side = Math.round(size.width * Math.min(window.devicePixelRatio || 1, 2))
    element.width = element.height = side
    draw(context, side)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.width, ...deps])
  return [box, canvas] as const
}

function Dots({ xy, kind }: { xy: Float32Array; kind: 'pores' }) {
  const [box, canvas] = useSheetCanvas((context, side) => {
    const scale = side / 1000
    context.clearRect(0, 0, side, side)
    context.fillStyle = cssColor('--mark', '#0c97a6')
    const radius = Math.max(1.4, 2.6 * scale)
    for (let i = 0; i + 1 < xy.length; i += 2) {
      context.beginPath()
      context.arc((xy[i] ?? 0) * scale, (xy[i + 1] ?? 0) * scale, radius, 0, 2 * Math.PI)
      context.fill()
    }
  }, [xy])
  return <div ref={box} className={`template-sheet__canvas template-sheet__canvas--${kind}`}><canvas ref={canvas} aria-hidden="true" /></div>
}

// The points: where OpenCV SIFT found them; facing the reader, a point chosen by the pointer or the arrows opens its
// 128 values.
function PointsSheet({ points, active, number }: { points: Points; active: boolean; number: (value: number) => string }) {
  const { t } = useSession()
  const tt = t.fingerprint.template
  const reduced = useReduced()
  const [hover, setHover] = useState<number | null>(null)
  const [chosen, setChosen] = useState<number | null>(null)
  const [numbers, setNumbers] = useState(false)
  const byX = useMemo(() => Array.from({ length: points.count }, (_, i) => i).sort((a, b) => (points.xy[2 * a] ?? 0) - (points.xy[2 * b] ?? 0)), [points])
  const byY = useMemo(() => Array.from({ length: points.count }, (_, i) => i).sort((a, b) => (points.xy[2 * a + 1] ?? 0) - (points.xy[2 * b + 1] ?? 0)), [points])
  const [box, canvas] = useSheetCanvas((context, side) => {
    const scale = side / 1000
    context.clearRect(0, 0, side, side)
    context.strokeStyle = cssColor('--mark', '#0c97a6')
    context.globalAlpha = 0.7
    context.lineWidth = Math.max(0.8, 1 * scale)
    const radius = Math.max(1.4, 2.4 * scale)
    for (let i = 0; i < points.count; i++) {
      context.beginPath()
      context.arc((points.xy[2 * i] ?? 0) * scale, (points.xy[2 * i + 1] ?? 0) * scale, radius, 0, 2 * Math.PI)
      context.stroke()
    }
  }, [points])
  // Away from the points, nothing of them is chosen or open; coming back finds the point chosen before.
  const pointed = active ? hover : null
  const picked = active ? chosen : null

  const at = (index: number | null) => index === null ? null : { x: (points.xy[2 * index] ?? 0) / 10, y: (points.xy[2 * index + 1] ?? 0) / 10 }
  const pick = (event: MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width === 0) return null
    return nearest(points, ((event.clientX - rect.left) * 1000) / rect.width, ((event.clientY - rect.top) * 1000) / rect.height)
  }
  const step = (order: number[], from: number | null, by: number) => {
    const index = from === null ? 0 : order.indexOf(from) + by
    return order[Math.max(0, Math.min(order.length - 1, index))] ?? null
  }
  const ring = at(pointed ?? picked)
  const open = at(picked)
  const vector = picked === null ? null : descriptorOf(points, picked)
  return (
    <div ref={box} className="template-sheet__canvas template-sheet__canvas--points" tabIndex={active ? 0 : -1}
      role="img" aria-label={tt.heads.points(number(points.count))}
      onPointerMove={active ? (event) => setHover(pick(event)) : undefined}
      onPointerLeave={() => setHover(null)}
      onClick={active ? (event) => setChosen(pick(event)) : undefined}
      onKeyDown={active ? (event) => {
        const next = event.key === 'ArrowRight' ? step(byX, chosen, 1) : event.key === 'ArrowLeft' ? step(byX, chosen, -1)
          : event.key === 'ArrowDown' ? step(byY, chosen, 1) : event.key === 'ArrowUp' ? step(byY, chosen, -1) : undefined
        if (next !== undefined) {
          event.preventDefault()
          setHover(null)
          setChosen(next)
        } else if (event.key === 'Escape' && chosen !== null) {
          event.preventDefault()
          setChosen(null)
        }
      } : undefined}>
      <canvas ref={canvas} aria-hidden="true" />
      {ring && <motion.span className="point-ring" aria-hidden="true" initial={false}
        animate={{ left: `${ring.x}%`, top: `${ring.y}%` }} transition={reduced || pointed === null ? instant : tween(D.colour)} />}
      <AnimatePresence>
        {open && vector && picked !== null && (
          <motion.div key="values" className={`point-values glass${open.x > 55 ? ' is-before' : ''}${open.y > 60 ? ' is-above' : ''}`}
            style={{ left: `${open.x}%`, top: `${open.y}%` }} role="dialog" aria-label={tt.values}
            initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1, transition: tween(D.menuIn) }}
            exit={{ opacity: 0, scale: 0.98, transition: tween(D.menuOut) }}
            onClick={(event) => event.stopPropagation()}>
            <p className="point-values__title">{tt.point(number(picked + 1), number(Math.round(points.xy[2 * picked] ?? 0)), number(Math.round(points.xy[2 * picked + 1] ?? 0)))}</p>
            <Compasses values={vector} />
            <Strip values={vector} />
            <Chip on={numbers} onClick={() => setNumbers(!numbers)}>{tt.numbers}</Chip>
            {numbers && (
              <table className="numbers" dir="ltr">
                <tbody>
                  {Array.from({ length: SIFT_CELLS * SIFT_CELLS }, (_, cell) => (
                    <tr key={cell}>
                      {Array.from(vector.subarray(cell * SIFT_BINS, (cell + 1) * SIFT_BINS), (value, bin) => <td key={bin}>{value}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <p className="visually-hidden" aria-live="polite">
        {picked === null ? '' : tt.point(number(picked + 1), number(Math.round(points.xy[2 * picked] ?? 0)), number(Math.round(points.xy[2 * picked + 1] ?? 0)))}
      </p>
    </div>
  )
}

// SIFT's own layout of the 128 numbers: 4 x 4 cells, each with an arrow per orientation bin.
function Compasses({ values }: { values: Uint8Array }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const element = canvas.current
    const context = element?.getContext?.('2d', { willReadFrequently: true }) ?? null
    if (!element || !context) return
    const side = element.width
    const cell = side / SIFT_CELLS
    context.clearRect(0, 0, side, side)
    context.strokeStyle = cssColor('--mist', '#d5dbe8')
    context.lineWidth = 1
    for (let i = 0; i <= SIFT_CELLS; i++) {
      context.beginPath()
      context.moveTo(i * cell, 0)
      context.lineTo(i * cell, side)
      context.moveTo(0, i * cell)
      context.lineTo(side, i * cell)
      context.stroke()
    }
    context.strokeStyle = cssColor('--ink', '#171a4a')
    context.lineWidth = 2
    for (let row = 0; row < SIFT_CELLS; row++)
      for (let column = 0; column < SIFT_CELLS; column++) {
        const cx = (column + 0.5) * cell
        const cy = (row + 0.5) * cell
        for (let bin = 0; bin < SIFT_BINS; bin++) {
          const value = values[(row * SIFT_CELLS + column) * SIFT_BINS + bin] ?? 0
          const length = (value / 255) * cell * 0.48
          const angle = (bin * 2 * Math.PI) / SIFT_BINS
          context.beginPath()
          context.moveTo(cx, cy)
          context.lineTo(cx + Math.cos(angle) * length, cy - Math.sin(angle) * length)
          context.stroke()
        }
      }
  }, [values])
  return <canvas ref={canvas} className="compasses" width={320} height={320} aria-hidden="true" />
}

function Strip({ values }: { values: Uint8Array }) {
  return (
    <div className="strip" aria-hidden="true">
      {Array.from(values, (value, i) => <span key={i} style={{ opacity: 0.08 + (0.92 * value) / 255 }} />)}
    </div>
  )
}

// The whole template as a picture: a line per group of points, a column per value, darker for larger.
function Heatmap({ points }: { points: Points }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { values, height } = useMemo(() => heatmapLines(points, 256), [points])
  useLayoutEffect(() => {
    const element = canvas.current
    const context = element?.getContext?.('2d', { willReadFrequently: true }) ?? null
    if (!element || !context) return
    const image = context.createImageData(128, height)
    const surface = channels(cssColor('--surface', '#ffffff'))
    const ink = channels(cssColor('--ink', '#171a4a'))
    for (let line = 0; line < height; line++)
      for (let column = 0; column < 128; column++) {
        const share = Math.min(1, ((values[line * 128 + column] ?? 0) * 1.2) / 255)
        image.data.set([0, 1, 2].map((c) => surface[c]! + (ink[c]! - surface[c]!) * share).concat(255), (line * 128 + column) * 4)
      }
    context.putImageData(image, 0, 0)
  }, [values, height])
  return (
    <div className="template-sheet__canvas template-sheet__canvas--template">
      <canvas ref={canvas} width={128} height={height} aria-hidden="true" />
    </div>
  )
}

// The sealed row's first bytes and its tag, part by part (H14): what each part is says its label, not a colour.
function Sealed({ template }: { template: SavedTemplate }) {
  const { t } = useSession()
  const f = t.fingerprint
  return (
    <div className="template-sheet__sealed" dir="ltr">
      {sealedBytes(template.sealed).map((part) => (
        <span key={part.part} className={`sealed-part sealed-part--${part.part}`}>
          <span className="sealed-part__hex" data-glyphs="">{part.hex.slice(0, 16).join(' ')}{part.hex.length > 16 || part.hex.length < part.total ? ' …' : ''}</span>
          <span className="sealed-part__label">{f.parts[part.part]} · {f.bytes(part.total)}</span>
        </span>
      ))}
    </div>
  )
}
