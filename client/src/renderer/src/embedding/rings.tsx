// The rings of flow 4 (Light Table 3, H22, 2026-12-01): an embedding drawn as one short line per value around a circle,
// outwards for a positive value and inwards for a negative one, its length against the largest of them, as the combined
// test draws them (H60). The products of two embeddings make the 1:1 result's ring, drawn as its sum is counted: positive
// products in the mark's colour, negative ones in second ink.
import { animate } from 'motion/react'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { viewTransitionDone } from '../fingerprint/flow'
import { EASE, ms, useReduced } from '../motion/time'
import { products, runningSums } from './values'

const SIZE = 200
const MIDDLE = SIZE / 2

function strokes(values: readonly number[], radius: number, outward: number, inward: number, keep: (value: number) => boolean): string {
  const largest = Math.max(...values.map((value) => Math.abs(value)), Number.EPSILON)
  const parts: string[] = []
  values.forEach((value, index) => {
    if (!keep(value)) return
    const angle = (index / values.length) * 2 * Math.PI - Math.PI / 2
    const reach = Math.max(0.9, (Math.abs(value) / largest) * (value >= 0 ? outward : inward))
    const end = radius + (value >= 0 ? reach : -reach)
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    parts.push(`M${(MIDDLE + radius * cos).toFixed(1)} ${(MIDDLE + radius * sin).toFixed(1)}L${(MIDDLE + end * cos).toFixed(1)} ${(MIDDLE + end * sin).toFixed(1)}`)
  })
  return parts.join('')
}

/** One embedding's ring around its sample's plate; `drawing` sweeps it in once, as the home's rings are drawn. */
export function ValueRing({ values, drawing = false, delay = 0, className }: {
  values: readonly number[]
  drawing?: boolean | undefined
  delay?: number | undefined
  className?: string | undefined
}) {
  const path = useMemo(() => strokes(values, 78, 18, 10, () => true), [values])
  return (
    <svg className={['value-ring', drawing ? 'is-drawing' : '', className ?? ''].filter(Boolean).join(' ')}
      viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" focusable="false" style={{ ['--delay' as string]: `${delay}ms` }}>
      <path d={path} />
    </svg>
  )
}

/** The moment of a 1:1 result: the products swept around their ring while their running sum is reported. */
export const SWEEP = 700
const FINISH = 150

export function ProductRing({ probe, reference, score, onSum, onDone, children }: {
  probe: readonly number[]
  reference: readonly number[]
  /** The server's score, which the last running sum reaches and the figure ends on. */
  score: number
  onSum(sum: number): void
  onDone(): void
  children?: ReactNode
}) {
  const reduced = useReduced()
  const ring = useRef<SVGSVGElement>(null)
  const parts = useMemo(() => products(probe, reference), [probe, reference])
  const sums = useMemo(() => runningSums(parts), [parts])
  const plus = useMemo(() => strokes(parts, 62, 30, 18, (value) => value >= 0), [parts])
  const minus = useMemo(() => strokes(parts, 62, 30, 18, (value) => value < 0), [parts])
  const report = useRef({ onSum, onDone })
  useEffect(() => {
    report.current = { onSum, onDone }
  })

  useEffect(() => {
    const element = ring.current
    if (element === null) return
    let active = true
    let running: { stop(): void } | null = null
    const show = (progress: number) => {
      element.style.setProperty('--sweep', `${progress * 360}deg`)
      const at = Math.min(sums.length - 1, Math.round(progress * parts.length))
      report.current.onSum(progress >= 1 ? score : (sums[at] ?? 0))
    }
    const end = () => {
      if (!active) return
      show(1)
      report.current.onDone()
    }
    if (reduced) {
      end()
      return () => { active = false }
    }
    show(0)
    let current = 0
    const play = (from: number, duration: number, ease: readonly number[]) => {
      running?.stop()
      running = animate(from, 1, {
        duration: ms(duration) / 1000,
        ease: ease as unknown as [number, number, number, number],
        onUpdate: (value) => {
          current = value
          show(value)
        },
        onComplete: end,
      })
    }
    // The sweep starts once the new sample has landed; a press or Escape ends it within 150 ms.
    void viewTransitionDone().then(() => {
      if (active) play(0, SWEEP, EASE.inOut)
    })
    const skip = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return
      if (current < 1) play(current, FINISH, EASE.out)
    }
    window.addEventListener('keydown', skip)
    window.addEventListener('pointerdown', skip)
    return () => {
      active = false
      running?.stop()
      window.removeEventListener('keydown', skip)
      window.removeEventListener('pointerdown', skip)
    }
  }, [reduced, parts, sums, score])

  return (
    <div className="product-ring">
      <svg ref={ring} className="product-ring__svg" viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" focusable="false">
        <circle className="product-ring__base" cx={MIDDLE} cy={MIDDLE} r={62} />
        <path className="product-ring__plus" d={plus} />
        <path className="product-ring__minus" d={minus} />
      </svg>
      {children}
    </div>
  )
}
