// The two hands (Light Table 3, H22, 2026-11-30): the fingers' screen chooses a finger on them, and the home's
// fingerprint tile shows them small; the same drawing flies from one to the other as a shared element (vt-hand). They
// lie as on the scanner, palms down, the left hand on the left in both languages. An enrolled fingertip carries the
// mark's dot, one not enrolled a dashed ring, and the chosen one an ink ring that slides from finger to finger; from the
// keyboard it moves at once. Positions 1 to 5 are the right hand's thumb to little finger, 6 to 10 the left hand's (H33).
import { motion } from 'motion/react'
import { useRef, ViewTransition, type KeyboardEvent } from 'react'
import { instant, spring } from '../motion/time'
import { useSession } from '../session'
import { ENROL_GLASS } from './Enrolment'

type Side = 'left' | 'right'
type Via = 'pointer' | 'keyboard'

// The left hand in a 200 x 240 box, palm down, from the thumb to the little finger: each finger a capsule turned about
// its base. The right hand is its mirror.
const FINGERS = [
  { x: 129, y: 114, w: 26, h: 84, turn: 38, ox: 142, oy: 198 }, // thumb
  { x: 108.5, y: 50, w: 23, h: 100, turn: 4, ox: 120, oy: 150 }, // index
  { x: 81, y: 36, w: 24, h: 114, turn: 0, ox: 93, oy: 150 }, // middle
  { x: 54.5, y: 50, w: 23, h: 100, turn: -3, ox: 66, oy: 150 }, // ring
  { x: 30.5, y: 78, w: 21, h: 72, turn: -7, ox: 41, oy: 150 }, // little
]

// The centre of a fingertip: the middle of the capsule's rounded end, turned with the finger.
const TIPS = FINGERS.map(({ x, y, w, turn, ox, oy }) => {
  const angle = (turn * Math.PI) / 180
  const dx = x + w / 2 - ox
  const dy = y + w / 2 - oy
  return [ox + dx * Math.cos(angle) - dy * Math.sin(angle), oy + dx * Math.sin(angle) + dy * Math.cos(angle)] as const
})

const tipOf = (side: Side, finger: number) => {
  const [x, y] = TIPS[finger]!
  return { x: side === 'left' ? x : 200 - x, y }
}

// The fingers from left to right as they lie: the left hand's little finger to its thumb, then the right hand's thumb
// to its little finger. The arrow keys follow this order in both languages.
const ORDER = [10, 9, 8, 7, 6, 1, 2, 3, 4, 5]
const positionOf = (side: Side, finger: number) => (side === 'right' ? 1 : 6) + finger

function Shape({ side }: { side: Side }) {
  return (
    <g className="hand__shape" transform={side === 'right' ? 'matrix(-1 0 0 1 200 0)' : undefined}>
      <rect x="28" y="110" width="118" height="122" rx="36" />
      {FINGERS.map(({ x, y, w, h, turn, ox, oy }, index) => (
        <rect key={index} x={x} y={y} width={w} height={h} rx={w / 2} transform={turn === 0 ? undefined : `rotate(${turn} ${ox} ${oy})`} />
      ))}
    </g>
  )
}

// The home's tile: both hands small, the enrolled fingertips in the mark's colour, nothing to press.
export function SmallHands({ enrolled }: { enrolled: number[] }) {
  return (
    <span className="hands hands--small" dir="ltr" aria-hidden="true">
      {(['left', 'right'] as const).map((side) => (
        <ViewTransition key={side} name={`hand-${side}`} share="vt-hand" default="none">
          <span className="hand__box">
            <svg className="hand__drawing" viewBox="0 0 200 240" focusable="false">
              <Shape side={side} />
              {FINGERS.map((_, finger) => {
                const tip = tipOf(side, finger)
                const on = enrolled.includes(positionOf(side, finger))
                return <circle key={finger} className={on ? 'hand__dot is-on' : 'hand__dot'} cx={tip.x} cy={tip.y} r={on ? 8 : 6}
                  style={{ ['--i' as string]: ORDER.indexOf(positionOf(side, finger)) }} />
              })}
            </svg>
          </span>
        </ViewTransition>
      ))}
    </span>
  )
}

// The fingers' screen: both hands large on their plates, every fingertip a button with its name beside it.
export function Hands({ enrolled, chosen, via, onChoose }: {
  enrolled: number[] | null
  chosen: number | null
  via: Via
  onChoose(position: number, via: Via): void
}) {
  const { t } = useSession()
  const f = t.fingerprint
  const buttons = useRef(new Map<number, HTMLButtonElement>())
  const reachable = chosen ?? ORDER[0]!

  function key(event: KeyboardEvent<HTMLDivElement>) {
    const at = ORDER.indexOf(chosen ?? -1)
    const to = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? Math.min(ORDER.length - 1, at + 1)
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? Math.max(0, at === -1 ? 0 : at - 1)
      : event.key === 'Home' ? 0 : event.key === 'End' ? ORDER.length - 1 : null
    if (to === null) return
    event.preventDefault()
    const position = ORDER[to]!
    onChoose(position, 'keyboard')
    buttons.current.get(position)?.focus()
  }

  return (
    <div className="hands hands--stage" dir="ltr" onKeyDown={key}>
      {(['left', 'right'] as const).map((side) => {
        const count = (enrolled ?? []).filter((position) => position >= (side === 'right' ? 1 : 6) && position <= (side === 'right' ? 5 : 10)).length
        return (
          <figure key={side} className="hand">
            <div className="hand__plate">
              <ViewTransition name={`hand-${side}`} share="vt-hand" default="none">
                <div className="hand__box" role="group" aria-label={f.hands[side]}>
                  <svg className="hand__drawing" viewBox="0 0 200 240" aria-hidden="true" focusable="false">
                    <Shape side={side} />
                  </svg>
                  {FINGERS.map((_, finger) => {
                    const position = positionOf(side, finger)
                    const tip = tipOf(side, finger)
                    const on = enrolled?.includes(position) ?? false
                    const name = f.shortFingers[finger + 1]!
                    return (
                      <button
                        key={position}
                        ref={(element) => {
                          if (element === null) buttons.current.delete(position)
                          else buttons.current.set(position, element)
                        }}
                        type="button"
                        className={['fingertip', `fingertip--${finger + 1}`, on ? 'is-on' : '', enrolled === null ? 'is-unknown' : ''].filter(Boolean).join(' ')}
                        data-finger={position}
                        style={{ left: `${(tip.x / 200) * 100}%`, top: `${(tip.y / 240) * 100}%` }}
                        aria-pressed={chosen === position}
                        aria-label={on ? `${name}, ${f.enrolledMark}` : name}
                        tabIndex={position === reachable ? 0 : -1}
                        onClick={(event) => onChoose(position, event.detail === 0 ? 'keyboard' : 'pointer')}
                      >
                        <span className="fingertip__mark" aria-hidden="true" />
                        {chosen === position && (
                          // Flow 3: the chosen fingertip grows into the scanner's glass of its enrolment, and back.
                          <ViewTransition name={ENROL_GLASS} share="vt-plate" default="none">
                            <motion.span className="fingertip__ring" layoutId="finger-ring" aria-hidden="true"
                              initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }}
                              transition={via === 'keyboard' ? instant : spring('slide')} />
                          </ViewTransition>
                        )}
                        <span className="fingertip__name" aria-hidden="true">{name}</span>
                      </button>
                    )
                  })}
                </div>
              </ViewTransition>
            </div>
            <figcaption className="hand__caption">
              <span className="hand__title">{f.hands[side]}</span>
              <span className="hand__count">{enrolled === null ? ' ' : f.handEnrolled(count)}</span>
            </figcaption>
          </figure>
        )
      })}
    </div>
  )
}
