// Light Table's sample plate (H22): the surface a fingerprint capture lies on. The print is drawn in ink from the
// capture's own grey levels, exactly as the stage shows it from above (relief.ts), so the dark theme shows its
// negative; the raw grey image is never pasted. A plate exists only with a capture on it. What a method found is drawn
// over it by the caller, as children.
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { decodedCapture, decodedNow, paintPlate, plateColors, type DecodedCapture } from '../fingerprint/relief'

export function Plate({ image, size, label, state = 'captured', className, fill = false, children }: {
  /** The capture's PNG, in Base64, as the server sent it. */
  image: string
  /** The plate's side, in CSS pixels; with `fill`, the side it is drawn at while its box decides its size. */
  size: number
  /** The capture's name for assistive technology; without one the plate is decoration. */
  label?: string | undefined
  state?: 'captured' | 'rejected'
  className?: string | undefined
  /** The plate takes the size of its box (flow 2's stages), drawn at `size`. */
  fill?: boolean
  children?: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  // Drawn as the plate is placed: a capture already decoded is on the plate in the first frame, so a plate that arrives
  // in a change of screen is drawn in the frame the change captures (flow 2, 2026-11-30). That it is drawn is written to
  // the plate itself, not kept by React: an update during a change of screen would run the screen's effects too early.
  useLayoutEffect(() => {
    const element = canvas.current
    // A canvas the processor draws: the plate is written pixel by pixel once, and such a canvas keeps its picture when
    // the graphics card's surfaces are made again (a resized window). Without a 2D canvas (the tests' page) nothing
    // is drawn.
    if (!element || !element.getContext?.('2d', { willReadFrequently: true })) return
    let current = true
    const draw = ({ image: decoded, relief }: DecodedCapture) => {
      const side = Math.round(size * Math.min(window.devicePixelRatio || 1, 2))
      element.width = element.height = side
      paintPlate(element, decoded, relief, plateColors())
      box.current?.setAttribute('data-drawn', 'yes')
    }
    const paint = () => {
      const now = decodedNow(image)
      if (now !== null) return draw(now)
      void decodedCapture(image).then((found) => {
        if (current) draw(found)
      }, () => undefined)
    }
    paint()
    // The theme's change repaints the print in the other theme's ink.
    const dark = window.matchMedia?.('(prefers-color-scheme: dark)')
    dark?.addEventListener('change', paint)
    return () => {
      current = false
      dark?.removeEventListener('change', paint)
    }
  }, [image, size])

  return (
    <div ref={box} className={className ? `plate ${className}` : 'plate'} data-state={state}
      style={fill ? undefined : { width: size, height: size }}>
      {/* What is drawn over the print comes first, so it is what a pointer meets. */}
      {children}
      <canvas ref={canvas} className="plate-print" role={label ? 'img' : undefined} aria-label={label}
        aria-hidden={label ? undefined : true} />
    </div>
  )
}
