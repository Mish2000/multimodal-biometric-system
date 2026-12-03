// The combined test's shared elements (H60, Light Table 3 flow 5, H22, 2026-12-02): the glass that grows from the
// home tile's arcs and passes from one device to the next, the tray that keeps what was taken, and each sample's flight
// from the glass to the tray and from the tray to its plate in the result.
import type { FusionModality } from '../../../shared/bridge'

/** The home tile's arcs, the page's plate and every step's glass: one element that grows from one into the next. */
export const FUSION_GLASS = 'fusion-glass'
/** The tray under the glass, which stays where it is while the devices change. */
export const FUSION_TRAY = 'fusion-tray'
/** A sample in the tray, which flies on to its plate in the result. */
export const sampleName = (modality: FusionModality): string => `fusion-${modality}`
/** A sample's flight from the glass that took it to its place in the tray, a layout within one screen. */
export const keptName = (modality: FusionModality): string => `fusion-kept-${modality}`
/** H64: the combined likelihood ratio a policy's threshold means: 75 points is 1,000 when the evidence shares six orders. */
export const ratioOf = (threshold: number, budget: number): number => 10 ** (((threshold - 50) * budget) / 50)

/** A ratio in two significant digits, as words read it; rounded down where they say "at least". */
export function ratioText(value: number, locale: string, least = false): string {
  const near = value * (1 + 1e-9) // 10 ** 3 may come out a hair below 1,000
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(near)) - 1)
  return ((least ? Math.floor(near / unit) : Math.round(value / unit)) * unit).toLocaleString(locale)
}

/** The modalities in the order their points add up: the fingerprint, the face, the voice (H60's weights' order). */
export const ORDER: readonly FusionModality[] = ['fingerprint', 'face', 'voice']

/** A cubic Bézier curve as a function of time, as CSS draws it: H22's ease-out for each modality's pour. */
export function bezier([x1, y1, x2, y2]: readonly number[]): (x: number) => number {
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s ** 2 * (1 - s) + s ** 3
  return (x) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let low = 0
    let high = 1
    for (let step = 0; step < 24; step += 1) {
      const middle = (low + high) / 2
      if (at(x1!, x2!, middle) < x) low = middle
      else high = middle
    }
    return at(y1!, y2!, (low + high) / 2)
  }
}

/** A finger's name as a menu item shows it, its first letter a capital where the language has them. */
export const capital = (text: string, locale: string): string => text.charAt(0).toLocaleUpperCase(locale) + text.slice(1)
