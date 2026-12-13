// H78: the stories' stage, drawn flat with Canvas 2D, and the shared objects every scene draws on it: plates and prints
// in the theme, a capture placed over another by a computed pose, lines, rings, dots, arrows, the description strip,
// labels and figures. Every colour comes from the client's custom properties (H22: ridges in ink, what a method found or
// kept in the mark, the second ink and the mist for what supports them; the sensor red never appears). A scene draws a
// frame from its time; the stage keeps nothing else, so a pause, a seek or a theme change only draws again.
import { apply, type Pose } from './motion'
import type { StoryImages } from './types'

export interface Colours { canvas: string; surface: string; ink: string; ink2: string; mist: string; mark: string; markText: string }

export function readColours(element: Element = document.documentElement): Colours {
  const style = getComputedStyle(element)
  const read = (name: string) => style.getPropertyValue(name).trim() || '#000000'
  return { canvas: read('--canvas'), surface: read('--surface'), ink: read('--ink'), ink2: read('--ink-2'), mist: read('--mist'),
    mark: read('--mark'), markText: read('--mark-text') }
}

export const rgb = (hex: string): [number, number, number] => {
  const value = hex.startsWith('#') && hex.length === 7 ? hex : '#000000'
  return [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16)) as [number, number, number]
}
export const rgba = (hex: string, alpha: number): string => {
  const [r, g, b] = rgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export function isDark(colours: Colours): boolean {
  const [r, g, b] = rgb(colours.canvas).map((v) => v / 255)
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 0.5
}

/** A print in the theme: its darkness as `ridge` over `base`, or over nothing (an overlay). */
/** The pore detector's probability is drawn from this up: over the whole image, the background included, it stays near
 * 5 % (the median), and a floor keeps that from washing the plate (stage 2). */
export const HEAT_FLOOR = 0.1

function tint(image: HTMLImageElement, ridge: string, base: string | null, floor = 0): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const g = canvas.getContext('2d', { willReadFrequently: true })
  if (g === null) return canvas
  g.drawImage(image, 0, 0)
  const data = g.getImageData(0, 0, canvas.width, canvas.height)
  const pixels = data.data
  const [r, gr, b] = rgb(ridge)
  const back = base === null ? null : rgb(base)
  for (let index = 0; index < pixels.length; index += 4) {
    const a = Math.max(0, (1 - pixels[index]! / 255 - floor) / (1 - floor))
    if (back) {
      pixels[index] = back[0] + (r - back[0]) * a
      pixels[index + 1] = back[1] + (gr - back[1]) * a
      pixels[index + 2] = back[2] + (b - back[2]) * a
      pixels[index + 3] = 255
    } else {
      pixels[index] = r
      pixels[index + 1] = gr
      pixels[index + 2] = b
      pixels[index + 3] = 255 * a
    }
  }
  g.putImageData(data, 0, 0)
  return canvas
}

export interface StageWords {
  rtl: boolean
  font: string
  locale: string
}

/** A plate on the stage: its top left corner, its side and its scale from native pixels (1000 ppi). */
export interface Plate { x: number; y: number; s: number; k: number }

export type Align = 'left' | 'right' | 'center'

export class Stage {
  /** Where the scenes draw: the stage itself, or one of its layers while `layer` runs. */
  g: CanvasRenderingContext2D | null
  private tinted = new Map<string, HTMLCanvasElement>()
  private layers = new Map<string, HTMLCanvasElement>()
  private key = ''
  width = 0
  height = 0
  dpr = 1
  /** Every drawing is multiplied by this (reduced motion crossfades two key frames). */
  alpha = 1
  c: Colours = { canvas: '#ffffff', surface: '#ffffff', ink: '#000000', ink2: '#555555', mist: '#dddddd', mark: '#0c97a6', markText: '#086c77' }
  dark = false
  words: StageWords = { rtl: false, font: 'sans-serif', locale: 'en-US' }

  constructor(private readonly canvas: HTMLCanvasElement, readonly images: StoryImages) {
    this.g = canvas.getContext('2d')
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = width
    this.height = height
    this.dpr = dpr
    this.canvas.width = Math.max(1, Math.round(width * dpr))
    this.canvas.height = Math.max(1, Math.round(height * dpr))
  }

  /** A print or picture in the theme: `name` is an image of the story, its darkness drawn as `ridge` over `base`. */
  tint(name: string, ridge: string, base: string | null, floor = 0): HTMLCanvasElement | null {
    const image = this.images[name]
    if (!image) return null
    const key = `${name}|${ridge}|${base ?? ''}|${floor}`
    let canvas = this.tinted.get(key)
    if (!canvas) {
      canvas = tint(image, ridge, base, floor)
      this.tinted.set(key, canvas)
    }
    return canvas
  }

  /** Tints what the stories draw in the theme before a scene needs it, so no frame waits for one. */
  prepare(colours: Colours): void {
    this.retheme(colours)
    for (const name of Object.keys(this.images)) {
      if (name.startsWith('warp-')) this.tint(name, colours.ink2, null)
      // the pore detector's probability, stored as darkness, in the mark over nothing (stage 2)
      else if (name === 'heat') this.tint(name, colours.mark, null, HEAT_FLOOR)
      else if (name.startsWith('native-') || name.startsWith('octave-') || name.startsWith('blur')) this.tint(name, colours.ink, colours.surface)
      else {
        this.tint(name, colours.ink, colours.surface)
        this.tint(name, colours.ink2, null)
      }
    }
  }

  private retheme(colours: Colours): void {
    const key = `${colours.ink}|${colours.ink2}|${colours.surface}`
    if (key !== this.key) {
      this.tinted.clear()
      this.key = key
    }
  }

  /** Starts a frame: clears the stage and takes the theme's colours and the words' direction. */
  begin(colours: Colours, words: StageWords): boolean {
    const g = this.g
    if (g === null || this.width === 0) return false
    this.retheme(colours)
    this.c = colours
    this.dark = isDark(colours)
    this.words = words
    this.alpha = 1
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    g.clearRect(0, 0, this.width, this.height)
    return true
  }

  reset(): void {
    this.g?.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
  }

  // ---- layers: exact crossfades ----

  private layerCanvas(name: string): HTMLCanvasElement {
    let canvas = this.layers.get(name)
    if (!canvas) {
      canvas = document.createElement('canvas')
      this.layers.set(name, canvas)
    }
    if (canvas.width !== this.canvas.width || canvas.height !== this.canvas.height) {
      canvas.width = this.canvas.width
      canvas.height = this.canvas.height
    }
    return canvas
  }

  /** Runs `draw` with the scenes drawing into an offscreen layer of the stage's size (cleared first), and returns it. */
  layer(name: string, draw: () => void): HTMLCanvasElement | null {
    const main = this.g
    if (main === null) return null
    const canvas = this.layerCanvas(name)
    const g = canvas.getContext('2d')
    if (g === null) return null
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, canvas.width, canvas.height)
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    const alpha = this.alpha
    this.g = g
    try {
      draw()
    } finally {
      this.g = main
      this.alpha = alpha
      main.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    }
    return canvas
  }

  /** A copy of what the stage shows now, kept as the layer `name` (a jump fades from it). */
  snapshot(name: string): HTMLCanvasElement | null {
    const canvas = this.layerCanvas(name)
    const g = canvas.getContext('2d')
    if (g === null) return null
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, canvas.width, canvas.height)
    g.drawImage(this.canvas, 0, 0)
    return canvas
  }

  /** Puts layers on the stage as their weighted sum (premultiplied, the weights adding up to 1): a crossfade of two frames
   * is then exact, what both draw stays exactly as it is and only what differs crosses. Drawing one frame over the other
   * at a part of its opacity would let the new one show at full strength wherever the old one is empty, and darken every
   * translucent line both share. */
  blend(parts: Array<[HTMLCanvasElement, number]>): void {
    const g = this.g
    if (g === null) return
    g.save()
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, g.canvas.width, g.canvas.height)
    g.globalCompositeOperation = 'lighter'
    for (const [canvas, weight] of parts) {
      if (weight <= 0.001) continue
      g.globalAlpha = Math.min(1, weight)
      g.drawImage(canvas, 0, 0)
    }
    g.restore()
  }

  /** A layer as it was last drawn (the frame before a crossing, the snapshot a jump fades from). */
  canvasOf(name: string): HTMLCanvasElement {
    return this.layerCanvas(name)
  }

  // ---- the shared objects ----

  plate(x: number, y: number, s: number, a = 1, h = s): void {
    const g = this.g
    if (g === null || a <= 0) return
    g.save()
    g.globalAlpha = a * this.alpha
    g.fillStyle = this.c.surface
    g.beginPath()
    g.roundRect(x - 10, y - 10, s + 20, h + 20, 12)
    g.fill()
    g.restore()
  }

  /** An image of the story in ink on the surface (or `ridge` over nothing when `base` is null). */
  picture(name: string, x: number, y: number, w: number, h: number, a = 1, ridge = this.c.ink, base: string | null = this.c.surface): void {
    const g = this.g
    const image = this.tint(name, ridge, base)
    if (g === null || image === null || a <= 0) return
    g.save()
    g.globalAlpha = a * this.alpha
    g.drawImage(image, x, y, w, h)
    g.restore()
  }

  /** A print on its plate: the plate, then the print in ink at `strength` (dimmed while lines and marks lead). */
  printOn(name: string, P: Plate, a = 1, strength = 1): void {
    this.plate(P.x, P.y, P.s, a)
    this.picture(name, P.x, P.y, P.s, P.s, a * strength)
  }

  /** An image in native pixels placed by `pose` over plate `P` (a capture laid on another), multiplied in the light theme
   * and screened in the dark one so that both prints stay visible. */
  placed(name: string, pose: Pose, P: Plate, a: number, ridge = this.c.ink2, clip = true, side = 1000): void {
    const g = this.g
    const image = this.tint(name, ridge, null)
    if (g === null || image === null || a <= 0) return
    g.save()
    if (clip) {
      g.beginPath()
      g.roundRect(P.x - 10, P.y - 10, P.s + 20, P.s + 20, 12)
      g.clip()
    }
    g.globalCompositeOperation = this.dark ? 'screen' : 'multiply'
    g.globalAlpha = a * this.alpha
    const d = this.dpr
    g.setTransform(d * P.k * pose.a, d * P.k * pose.b, d * P.k * pose.c, d * P.k * pose.d, d * (P.x + P.k * pose.e), d * (P.y + P.k * pose.f))
    g.drawImage(image, 0, 0, side, side)
    g.restore()
    this.reset()
  }

  /** The outline of a capture placed by `pose` over plate `P` (an illustration: the pose is computed). */
  outline(pose: Pose, P: Plate, colour: string, a: number, dash: number[] | null = null, width = 1.25, clipMargin: number | null = null): void {
    const g = this.g
    if (g === null || a <= 0) return
    g.save()
    if (clipMargin !== null) {
      g.beginPath()
      g.roundRect(P.x - clipMargin, P.y - clipMargin, P.s + 2 * clipMargin, P.s + 2 * clipMargin, 12)
      g.clip()
    }
    g.globalAlpha = a * this.alpha
    g.strokeStyle = colour
    g.lineWidth = width
    if (dash) g.setLineDash(dash)
    g.beginPath()
    ;([[0, 0], [1000, 0], [1000, 1000], [0, 1000]] as const).forEach(([x, y], index) => {
      const [px, py] = apply(pose, x, y)
      if (index === 0) g.moveTo(P.x + px * P.k, P.y + py * P.k)
      else g.lineTo(P.x + px * P.k, P.y + py * P.k)
    })
    g.closePath()
    g.stroke()
    g.restore()
  }

  line(x1: number, y1: number, x2: number, y2: number, colour: string, width = 1, a = 1, dash: number[] | null = null): void {
    const g = this.g
    if (g === null || a <= 0.003) return
    g.save()
    g.globalAlpha = a * this.alpha
    g.strokeStyle = colour
    g.lineWidth = width
    g.lineCap = 'round'
    if (dash) g.setLineDash(dash)
    g.beginPath()
    g.moveTo(x1, y1)
    g.lineTo(x2, y2)
    g.stroke()
    g.restore()
  }

  /** A ring of the mark (or another colour) on a thin halo of the surface, so it reads over ridges; `halo` may be a
   * strength from 0 to 1, for a ring that gains its halo gradually. */
  ring(x: number, y: number, r: number, colour = this.c.mark, width = 1.8, a = 1, halo: boolean | number = true): void {
    const g = this.g
    if (g === null || a <= 0 || r <= 0.3) return
    g.save()
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    if (halo !== false && halo !== 0) {
      g.globalAlpha = 0.85 * a * (halo === true ? 1 : halo) * this.alpha
      g.strokeStyle = this.c.surface
      g.lineWidth = width + 2.4
      g.stroke()
    }
    g.globalAlpha = a * this.alpha
    g.strokeStyle = colour
    g.lineWidth = width
    g.stroke()
    g.restore()
  }

  dot(x: number, y: number, r: number, colour = this.c.mark, a = 1, halo = true): void {
    const g = this.g
    if (g === null || a <= 0) return
    g.save()
    if (halo) {
      g.globalAlpha = 0.85 * a * this.alpha
      g.fillStyle = this.c.surface
      g.beginPath()
      g.arc(x, y, r + 1.4, 0, Math.PI * 2)
      g.fill()
    }
    g.globalAlpha = a * this.alpha
    g.fillStyle = colour
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.fill()
    g.restore()
  }

  /** A gradient's direction as an arrow: OpenCV measures directions with y up, the screen draws y down. */
  arrow(x: number, y: number, degrees: number, length: number, colour: string, a: number, width = 1.6): void {
    const g = this.g
    if (g === null || a <= 0.01) return
    const r = (-degrees * Math.PI) / 180
    const dx = Math.cos(r) * length
    const dy = Math.sin(r) * length
    g.save()
    g.globalAlpha = a * this.alpha
    g.strokeStyle = colour
    g.fillStyle = colour
    g.lineWidth = width
    g.lineCap = 'round'
    g.beginPath()
    g.moveTo(x - dx / 2, y - dy / 2)
    g.lineTo(x + dx / 2, y + dy / 2)
    g.stroke()
    const hx = x + dx / 2
    const hy = y + dy / 2
    const head = Math.min(5, Math.max(2.5, length * 0.4))
    g.beginPath()
    g.moveTo(hx + Math.cos(r) * 1.5, hy + Math.sin(r) * 1.5)
    g.lineTo(hx - Math.cos(r - 0.55) * head, hy - Math.sin(r - 0.55) * head)
    g.lineTo(hx - Math.cos(r + 0.55) * head, hy - Math.sin(r + 0.55) * head)
    g.closePath()
    g.fill()
    g.restore()
  }

  /** Many arrows at once (hundreds of gradients): grouped by their alpha into a few paths, so a frame stays quick. Each
   * arrow is x, y, direction (degrees, y up as OpenCV measures it), length and alpha. */
  arrows(list: Array<[number, number, number, number, number]>, colour: string, width = 1.6): void {
    const g = this.g
    if (g === null || list.length === 0) return
    const groups = new Map<number, { shafts: Path2D; heads: Path2D }>()
    for (const [x, y, degrees, length, a] of list) {
      const level = Math.round(Math.min(1, a) * 10) / 10
      if (level <= 0) continue
      let group = groups.get(level)
      if (!group) groups.set(level, group = { shafts: new Path2D(), heads: new Path2D() })
      const r = (-degrees * Math.PI) / 180
      const dx = Math.cos(r) * length
      const dy = Math.sin(r) * length
      group.shafts.moveTo(x - dx / 2, y - dy / 2)
      group.shafts.lineTo(x + dx / 2, y + dy / 2)
      const hx = x + dx / 2
      const hy = y + dy / 2
      const head = Math.min(5, Math.max(2.5, length * 0.4))
      group.heads.moveTo(hx + Math.cos(r) * 1.5, hy + Math.sin(r) * 1.5)
      group.heads.lineTo(hx - Math.cos(r - 0.55) * head, hy - Math.sin(r - 0.55) * head)
      group.heads.lineTo(hx - Math.cos(r + 0.55) * head, hy - Math.sin(r + 0.55) * head)
      group.heads.closePath()
    }
    g.save()
    g.strokeStyle = colour
    g.fillStyle = colour
    g.lineWidth = width
    g.lineCap = 'round'
    for (const [level, group] of groups) {
      g.globalAlpha = level * this.alpha
      g.stroke(group.shafts)
      g.fill(group.heads)
    }
    g.restore()
  }

  /** The descriptor's 4 x 4 grid of squares, turned by `rotation` (radians) around its centre. */
  grid(cx: number, cy: number, cell: number, rotation: number, a: number, colour = this.c.ink): void {
    const g = this.g
    if (g === null || a <= 0) return
    g.save()
    g.translate(cx, cy)
    g.rotate(rotation)
    g.strokeStyle = colour
    g.lineWidth = 1.4
    for (let i = 0; i <= 4; i += 1) {
      g.globalAlpha = a * this.alpha * (i === 0 || i === 4 ? 1 : 0.5)
      g.beginPath()
      g.moveTo(-2 * cell, (i - 2) * cell)
      g.lineTo(2 * cell, (i - 2) * cell)
      g.stroke()
      g.beginPath()
      g.moveTo((i - 2) * cell, -2 * cell)
      g.lineTo((i - 2) * cell, 2 * cell)
      g.stroke()
    }
    g.restore()
  }

  sector(cx: number, cy: number, r: number, a0: number, a1: number, colour: string, a: number): void {
    const g = this.g
    if (g === null || r <= 0.3 || a <= 0) return
    g.save()
    g.globalAlpha = a * this.alpha
    g.fillStyle = colour
    g.beginPath()
    g.moveTo(cx, cy)
    g.arc(cx, cy, r, a0, a1)
    g.closePath()
    g.fill()
    g.restore()
  }

  /** The description object: 128 numbers as cells in ink tints, grouped by eight (one group per square of the grid). */
  strip(values: number[], x: number, y: number, w: number, h: number, a = 1, rows = 1): void {
    const g = this.g
    if (g === null || a <= 0) return
    const per = 128 / rows
    const gap = 2
    const groups = per / 8
    const cw = (w - gap * (groups - 1)) / per
    const top = Math.max(1, ...values)
    g.save()
    for (let i = 0; i < 128; i += 1) {
      const r = Math.floor(i / per)
      const col = i % per
      g.globalAlpha = a * this.alpha
      g.fillStyle = rgba(this.c.ink, 0.06 + (0.94 * values[i]!) / top)
      g.fillRect(x + col * cw + Math.floor(col / 8) * gap + 0.5, y + r * (h + 3), Math.max(0.5, cw - 1), h)
    }
    g.restore()
  }

  /** Words on the stage: in Hebrew a Hebrew string runs right to left, anchored by `align` like any other. */
  text(value: string, x: number, y: number, size: number, weight: number, colour: string, a = 1, align: Align = 'left'): number {
    const g = this.g
    if (g === null || a <= 0) return 0
    g.save()
    g.globalAlpha = a * this.alpha
    g.fillStyle = colour
    g.font = `${weight} ${size}px ${this.words.font}`
    g.direction = this.words.rtl && /[֐-׿]/.test(value) ? 'rtl' : 'ltr'
    g.textAlign = align
    g.fillText(value, x, y)
    const width = g.measureText(value).width
    g.restore()
    return width
  }

  /** A figure in light display type with tabular digits, left to right in both languages (H43). */
  figure(value: number, x: number, y: number, size: number, colour = this.c.ink, a = 1, align: Align = 'left'): number {
    const g = this.g
    if (g === null) return 0
    const shown = value.toLocaleString(this.words.locale)
    g.save()
    g.font = `300 ${size}px ${this.words.font}`
    const width = g.measureText(shown).width
    if (a > 0) {
      g.globalAlpha = a * this.alpha
      g.fillStyle = colour
      g.direction = 'ltr'
      g.textAlign = align
      g.fillText(shown, x, y)
    }
    g.restore()
    return width
  }

  /** Clips everything `draw` draws to a rounded rectangle. */
  clipped(x: number, y: number, w: number, h: number, draw: () => void, radius = 12): void {
    const g = this.g
    if (g === null) return
    g.save()
    g.beginPath()
    g.roundRect(x, y, w, h, radius)
    g.clip()
    draw()
    g.restore()
  }
}
