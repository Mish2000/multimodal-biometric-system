// H22: a fingerprint result on its stage. The new capture and the stored one are joined by the pairs the method
// counted (H43, H44); the verdict's words enter the moment the count decides them, and a press or Escape anywhere plays
// out whatever is left of the motion at once. In flow 2 (Light Table 3, 2026-11-30) the capture lands on the stage from
// the scan: the two captures lie flat where the stage's first frame draws them, the scan's glass flies onto the new one
// (CAPTURE), and only once that change of screen has ended does the stage take over and tilt them into reliefs.
import { useEffect, useEffectEvent, useMemo, useRef, useState, ViewTransition, type KeyboardEvent, type PointerEvent } from 'react'
import type { MatchViewData, VerificationResult } from '../../../shared/bridge'
import { countsPoints } from '../../../shared/bridge'
import { useSession } from '../session'
import { Plate } from '../ui/Plate'
import { Tag } from '../ui/Tag'
import { CAPTURE, skipViewTransition, viewTransitionDone } from './flow'
import { MatchView } from './MatchView'
import { decodeMatchPairs } from './match-data'
import { decodedCapture } from './relief'
import { PRINT_SIDE } from './Scan'
import { MatchStage, type StageColors, type StageState } from './stage'

const WAITING: StageState = { verdict: false, done: false }

/** The stage's colours of the current theme. A non-match is a result said in ink, its threads and points too (H22). */
function colorsNow(accepted: boolean): StageColors {
  const style = getComputedStyle(document.documentElement)
  const of = (name: string) => style.getPropertyValue(name)
  return { canvas: of('--canvas'), surface: of('--surface'), ink: of('--ink'), mist: of('--mist'), mark: of(accepted ? '--mark' : '--ink') }
}

/** The rail's length in pairs: a little beyond the larger of the count and the threshold. */
export const railOf = (count: number, threshold: number) => Math.max(count, threshold, 1) * 1.12

/**
 * The stage of a comparison: the two captures, the threads between the counted pairs, the pair the pointer or the
 * arrow keys follow. Without the stage's drawing the same comparison is drawn flat (MatchView).
 */
export function MatchStageView({ image, view, threshold, accepted, algorithm, tilted = false, shared = false, onCount, onState }: {
  image: string
  view: MatchViewData
  threshold: number
  accepted: boolean
  algorithm: string
  /** A result after an earlier one on the same screen: its moment starts from the reliefs, and nothing flies to it. */
  tilted?: boolean
  /** The new capture's plate is where the scan's glass lands. */
  shared?: boolean
  onCount?: (count: number) => void
  onState?: (state: StageState) => void
}) {
  const { t } = useSession()
  const m = t.fingerprint.matches
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<MatchStage | null>(null)
  const skipped = useRef(false)
  const pairs = useMemo(() => decodeMatchPairs(view.pairs, view.count), [view.pairs, view.count])
  const [shown, setShown] = useState<StageState>(WAITING)
  const [live, setLive] = useState(false)
  // The capture carries the shared name only while it arrives: once the stage draws it as a relief, the flat plate under
  // it no longer looks like what the eye sees, so leaving the result never flies from it.
  const arriving = shared && !tilted && !live
  const [selected, setSelected] = useState(-1)
  const [failed, setFailed] = useState(false)
  const counted = useEffectEvent((count: number) => onCount?.(count))
  const changed = useEffectEvent((state: StageState) => {
    setShown(state)
    onState?.(state)
  })

  // React runs this once the change of screen has ended, so the stage takes over from the flat plates only then.
  useEffect(() => {
    const element = canvas.current
    // Without the stage the same comparison is drawn flat, and the verdict and the count are there at once.
    const flat = () => {
      changed({ verdict: true, done: true })
      counted(view.count)
    }
    if (!pairs) {
      queueMicrotask(flat)
      return
    }
    if (!element) return
    let made: MatchStage | null = null
    let left = false
    const dark = matchMedia('(prefers-color-scheme: dark)')
    const recolor = () => made?.setColors(colorsNow(accepted))
    // React may run this before the change of screen has ended (any update during it runs the effects first), so the
    // stage waits for it: until then the capture is still flying to its flat plate.
    void viewTransitionDone().then(() => Promise.all([decodedCapture(image), decodedCapture(view.reference_image)])).then(([fresh, stored]) => {
      if (left) return
      made = new MatchStage(element, { fresh: fresh.image, stored: stored.image, pairs, threshold }, colorsNow(accepted), {
        reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
        tilted,
        onChange: (state) => changed(state),
        // Written outside React, so that the number lands in the frame that draws its thread.
        onCount: (count) => counted(count),
      })
      stage.current = made
      dark.addEventListener('change', recolor)
      setLive(true)
      made.play()
      if (skipped.current) made.finish()
    }).catch(() => {
      if (left) return
      setFailed(true)
      flat()
    })
    return () => {
      left = true
      dark.removeEventListener('change', recolor)
      made?.dispose()
      stage.current = null
    }
  }, [image, view.reference_image, view.count, pairs, threshold, accepted, tilted])

  // While the moment plays, a press or Escape anywhere on the page plays out the rest, the landing included.
  useEffect(() => {
    if (shown.done) return
    const skip = (event: Event) => {
      if (event.type === 'keydown' && (event as globalThis.KeyboardEvent).key !== 'Escape') return
      skipViewTransition()
      if (!stage.current?.finish()) skipped.current = true
    }
    window.addEventListener('keydown', skip)
    window.addEventListener('pointerdown', skip)
    return () => {
      window.removeEventListener('keydown', skip)
      window.removeEventListener('pointerdown', skip)
    }
  }, [shown.done])

  if (!pairs || failed) return <MatchView view={view} image={image} algorithm={algorithm} />

  const count = pairs.length / 4
  const choose = (index: number, instant = false) => {
    setSelected(index)
    stage.current?.select(index, instant)
  }
  const fine = () => matchMedia('(hover: hover) and (pointer: fine)').matches
  const at = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    return stage.current?.pick(event.clientX - box.left, event.clientY - box.top) ?? -1
  }
  const onKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') return void stage.current?.finish()
    const step = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[event.key]
    if (!step || count === 0) return
    event.preventDefault()
    if (stage.current?.finish() || !shown.done) return
    choose(selected < 0 ? (step > 0 ? 0 : count - 1) : (selected + step + count) % count, true)
  }
  const native = (offset: number) => `${Math.round(pairs[selected * 4 + offset]!)}, ${Math.round(pairs[selected * 4 + offset + 1]!)}`
  const fresh = <Plate image={image} size={PRINT_SIDE} fill />

  return (
    <>
      <div className={live ? 'match-stage ready' : 'match-stage'} tabIndex={0} role="group" aria-label={m.stage.label} onKeyDown={onKey}
        data-pairs={count} data-done={shown.done ? 'yes' : undefined}
        onPointerDown={(event) => { if (!stage.current?.finish() && shown.done && !fine()) choose(at(event)) }}
        onPointerMove={(event) => { if (shown.done && fine()) { const index = at(event); if (index !== selected) choose(index) } }}
        onPointerLeave={() => { if (fine() && selected !== -1) choose(-1) }}>
        {!tilted && (
          <div className="match-flat" aria-hidden="true">
            <div className="match-flat__plate is-fresh">
              {arriving ? <ViewTransition name={CAPTURE} share="vt-plate" default="none">{fresh}</ViewTransition> : fresh}
            </div>
            <div className="match-flat__plate is-stored"><Plate image={view.reference_image} size={PRINT_SIDE} fill /></div>
          </div>
        )}
        <canvas ref={canvas} aria-hidden="true" />
        <div className="match-plates" dir="ltr" aria-hidden="true">
          <span dir="auto">{m.probe}</span>
          <span dir="auto">{m.reference(view.placement)}</span>
        </div>
      </div>
      <p className="match-pair">
        {shown.done && selected >= 0 ? m.stage.pair(selected + 1, count, native(0), native(2)) : ''}
      </p>
    </>
  )
}

/** The result of a 1:1 verification: the verdict and the count over the stage, and the count's rail under it. */
export function MatchResult({ result, view, image, tilted = false, shared = false }: {
  result: VerificationResult
  view: MatchViewData
  image: string
  tilted?: boolean
  shared?: boolean
}) {
  const { t } = useSession()
  const f = t.fingerprint
  const v = f.verification
  const counter = useRef<HTMLElement>(null)
  const fill = useRef<HTMLElement>(null)
  const [shown, setShown] = useState<StageState>(WAITING)
  const rail = railOf(view.count, result.threshold)
  const verdict = result.accepted ? v.accepted : v.rejected
  const explanation = v.explanation(result.score, result.threshold)
  // What explains the verdict enters with it: the hint after a non-match just after the heading.
  const later = (part = '') => `match-later${part ? ` ${part}` : ''}${shown.verdict ? ' shown' : ''}`

  return (
    <div className={result.accepted ? 'match-result' : 'match-result below'}>
      <div className="match-headline">
        <h2 className={shown.verdict ? 'shown' : undefined}>{verdict}</h2>
        <p className="match-count" aria-hidden="true">
          <strong ref={counter}>0</strong>
          <span>{countsPoints(result.algorithm) ? v.score : v.pores}</span>
        </p>
      </div>
      {/* Read out once, when the verdict is shown: the count that climbs to it is not spoken. */}
      <p className="visually-hidden" role="status">{shown.verdict ? `${verdict}. ${explanation}` : ''}</p>
      <MatchStageView image={image} view={view} threshold={result.threshold} accepted={result.accepted} algorithm={result.algorithm}
        tilted={tilted} shared={shared} onState={setShown} onCount={(count) => {
          if (counter.current) counter.current.textContent = String(count)
          if (fill.current) fill.current.style.transform = `scaleX(${count / rail})`
        }} />
      <div className="match-rail" aria-hidden="true">
        <div className="match-track">
          <div className="match-groove"><i ref={fill} /></div>
          <b style={{ insetInlineStart: `${(result.threshold / rail) * 100}%` }} />
        </div>
        <div className="match-ends">
          <span>0</span>
          <span style={{ insetInlineStart: `max(${(result.threshold / rail) * 100}%, 6rem)` }}>
            {v.threshold(result.threshold)}
            {result.threshold_provisional && <Tag>{f.provisional}</Tag>}
          </span>
        </div>
      </div>
      {!result.accepted && <p className={later('match-note')}>{result.press ? v.pressHint[result.press.advice] : v.retryHint}</p>}
    </div>
  )
}
