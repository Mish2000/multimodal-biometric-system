// The tray of an enrolment of the face or the voice (Light Table 3, flow 4, H22, 2026-12-01), as the fingerprint's is
// (flow 3): a place per sample, each kept sample flown to its place from the glass, and how alike two samples are as an
// arc between their places, its similarity counting up, in the mark's colour above the threshold and in ink below it. The
// three that match light together once the enrolment is saved.
import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { useEffect, ViewTransition, type ReactNode } from 'react'
import { EASE, instant, ms, tween } from '../motion/time'
import { similarityText } from './values'

export interface TrayPair {
  probe: number
  reference: number
  score: number
  accepted: boolean
}

export interface TrayKept {
  placement: number
  plate: ReactNode
}

export function PairTray({ slots, kept, pairs, trio, lit, rtl, reduced, flight, shared, label, slotLabel, pairLabel }: {
  slots: number
  kept: TrayKept[]
  pairs: TrayPair[]
  trio: number[] | null
  lit: boolean
  rtl: boolean
  reduced: boolean
  /** The layout name a kept sample shares with the glass it flies from. */
  flight(placement: number): string
  /** The view-transition name a sample of the three shares with the stored enrolment's plate. */
  shared(placement: number): string
  label: string
  slotLabel(placement: number, kept: boolean): string
  pairLabel(pair: TrayPair): string
}) {
  const count = Math.max(slots, kept.length)
  const side = count <= 4 ? 76 : 64
  const gap = count <= 4 ? 40 : 26
  const width = count * side + (count - 1) * gap
  const x = (placement: number) => {
    const at = (placement - 1) * (side + gap) + side / 2
    return rtl ? width - at : at
  }
  const landed = new Set(kept.map((each) => each.placement))
  const chosen = new Set(trio ?? [])
  const arcs = pairs.filter((pair) => landed.has(pair.probe) && landed.has(pair.reference))
  const deepest = Math.max(1, ...arcs.map((pair) => Math.abs(pair.probe - pair.reference)))
  const depth = (span: number) => 14 + 13 * (span - 1)
  const height = depth(deepest) + 30

  return (
    <div className="tray" style={{ width, ['--slot' as string]: `${side}px`, ['--gap' as string]: `${gap}px` }}>
      <ol className="tray__slots" aria-label={label}>
        {Array.from({ length: count }, (_, index) => {
          const placement = index + 1
          const sample = kept.find((each) => each.placement === placement)
          const inTrio = lit && chosen.has(placement)
          const state = sample === undefined ? (index === kept.length ? 'next' : 'empty') : inTrio ? 'chosen' : lit ? 'out' : 'kept'
          const plate = sample && (
            <motion.div className="tray__swell" animate={inTrio && !reduced ? { scale: [1, 1.05, 1] } : { scale: 1 }}
              transition={tween(300, EASE.inOut)}>
              {sample.plate}
            </motion.div>
          )
          return (
            <li key={placement} className="tray__slot" data-state={state}>
              <span className="visually-hidden">{slotLabel(placement, sample !== undefined)}</span>
              {sample && (
                <motion.div className="tray__plate" layoutId={flight(placement)} transition={reduced ? instant : tween(420, EASE.inOut)}
                  initial={reduced ? { opacity: 0 } : false} animate={{ opacity: 1 }}>
                  {inTrio ? <ViewTransition name={shared(placement)} share="vt-plate" default="none">{plate}</ViewTransition> : plate}
                </motion.div>
              )}
              <span className="tray__number" aria-hidden="true">{placement}</span>
            </li>
          )
        })}
      </ol>
      <svg className="tray__arcs" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        {arcs.map((pair, index) => {
          const from = x(pair.reference)
          const to = x(pair.probe)
          const down = depth(Math.abs(pair.probe - pair.reference))
          const both = chosen.has(pair.probe) && chosen.has(pair.reference)
          const className = ['tray__arc', pair.accepted ? 'is-above' : 'is-below', lit ? (both ? 'is-trio' : 'is-out') : ''].filter(Boolean).join(' ')
          const delay = reduced ? 0 : 80 * index
          return (
            <g key={`${pair.probe}-${pair.reference}`} className={className}>
              <motion.path d={`M ${from} 0 Q ${(from + to) / 2} ${2 * down} ${to} 0`}
                initial={reduced ? { opacity: 0 } : { pathLength: 0 }} animate={reduced ? { opacity: 1 } : { pathLength: 1 }}
                transition={tween(reduced ? 160 : 300, EASE.out, delay)} />
              {(count <= 4 || both) && (
                <motion.text x={(from + to) / 2} y={down + 18} textAnchor="middle" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                  transition={tween(200, EASE.out, delay + (reduced ? 0 : 120))}>
                  <Count value={pair.score} reduced={reduced} delay={delay} />
                </motion.text>
              )}
            </g>
          )
        })}
      </svg>
      <ul className="visually-hidden">
        {arcs.map((pair) => <li key={`${pair.probe}-${pair.reference}`}>{pairLabel(pair)}</li>)}
      </ul>
    </div>
  )
}

// A similarity that counts up to its value as its arc is drawn; with reduced motion it is simply there.
function Count({ value, reduced, delay }: { value: number; reduced: boolean; delay: number }) {
  const shown = useMotionValue(reduced ? value : 0)
  const text = useTransform(shown, (now) => similarityText(now))
  useEffect(() => {
    if (reduced) {
      shown.set(value)
      return
    }
    const run = animate(shown, value, { duration: ms(420) / 1000, ease: EASE.out as unknown as [number, number, number, number], delay: ms(delay + 60) / 1000 })
    return () => run.stop()
  }, [value, reduced, delay, shown])
  return <motion.tspan>{text}</motion.tspan>
}
