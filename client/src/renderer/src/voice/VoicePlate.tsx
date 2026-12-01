// A recording as Light Table 3 shows a sample (flow 4, H22, 2026-12-01): a round plate with the recording's bars across
// it, left to right in both languages. A playable one is a button: it plays the recording through the speakers, and what
// has been heard is drawn in ink while the rest waits in second ink. The samples are the page's own.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSession } from '../session'
import { Icon } from '../ui/Icon'
import { canPlay, play } from './player'
import { barsOf } from './waveform'

/** Bars across a plate: a plate as large as the stored enrolment's, or a small one in the tray. */
const PLATE_BARS = 17
const SMALL_BARS = 9

/** A row of bars, `of` places wide, the first `bars.length` of them drawn; strokes keep their width when it stretches. */
export function WaveBars({ bars, of = bars.length, className }: { bars: readonly number[]; of?: number; className?: string }) {
  const path = useMemo(() => bars.map((height, index) =>
    `M${index * 10 + 5} ${(50 - height * 46).toFixed(1)}V${(50 + height * 46).toFixed(1)}`).join(''), [bars])
  return (
    <svg className={className} viewBox={`0 0 ${Math.max(1, of) * 10} 100`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d={path} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function VoicePlate({ pcm, rate, label, playable = false, small = false, className }: {
  pcm: Int16Array
  rate: number
  label: string
  playable?: boolean | undefined
  small?: boolean | undefined
  className?: string | undefined
}) {
  const { t } = useSession()
  const p = t.voice.plate
  const bars = useMemo(() => barsOf(pcm, small ? SMALL_BARS : PLATE_BARS), [pcm, small])
  const box = useRef<HTMLButtonElement>(null)
  const stop = useRef<(() => void) | null>(null)
  const [playing, setPlaying] = useState(false)
  useEffect(() => () => stop.current?.(), [])

  const classes = ['voice-plate', playable ? 'is-playable' : '', small ? 'is-small' : '', className ?? ''].filter(Boolean).join(' ')
  const wave = (
    <span className="voice-plate__wave" dir="ltr">
      <WaveBars bars={bars} className="voice-plate__bars" />
      <WaveBars bars={bars} className="voice-plate__bars voice-plate__heard" />
    </span>
  )
  if (!playable) return <span className={classes} role="img" aria-label={label}>{wave}</span>

  const toggle = () => {
    if (stop.current) return stop.current()
    setPlaying(true)
    box.current?.style.setProperty('--heard', '0')
    stop.current = play(pcm, rate, (heard) => box.current?.style.setProperty('--heard', heard.toFixed(4)), () => {
      stop.current = null
      box.current?.style.removeProperty('--heard')
      setPlaying(false)
    })
  }
  return (
    <button ref={box} type="button" className={classes} data-playing={playing ? 'yes' : undefined} disabled={!canPlay()}
      aria-label={playing ? p.stop(label) : p.play(label)} onClick={toggle}>
      {wave}
      <span className="voice-plate__glyph" aria-hidden="true"><Icon name={playing ? 'stop' : 'play'} /></span>
    </button>
  )
}
