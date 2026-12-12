// H78: where the SIFT stories place their plates on the stage. Two plates side by side, the new capture left and the
// stored one right, as on the 1:1 result (H43), with room under them for the count and the place in the middle where
// they meet; one plate alone for the scenes about a single print; and the dive's view.
import type { Plate } from '../stage'

export interface Layout { W: number; H: number; s: number; k: number; y: number; x1: number; x2: number; xo: number }

/** Two plates as large as the height allows; the width left over opens the gap between them, where the lines between
 * the two read best. */
export function layout(W: number, H: number, below = 112): Layout {
  const least = Math.round(Math.max(40, W * 0.08))
  const s = Math.max(120, Math.min(Math.floor((W - least - 24) / 2), H - below - 12))
  const gap = Math.round(Math.max(least, Math.min(W * 0.2, W - 2 * s - 48)))
  return { W, H, s, k: s / 1000, y: Math.max(6, Math.round((H - below - s) / 2)), x1: Math.round(W / 2 - gap / 2 - s),
    x2: Math.round(W / 2 + gap / 2), xo: Math.round(W / 2 - s / 2) }
}

export const plateAt = (L: Layout, x: number): Plate => ({ x, y: L.y, s: L.s, k: L.k })

/** One print alone, a little left of the centre, with room on its right for what the scene adds. */
export function single(W: number, H: number): Plate {
  const s = Math.max(160, Math.min(H - 40, 620, Math.round(W * 0.5)))
  return { x: Math.round(W * 0.4 - s / 2), y: Math.round((H - s) / 2), s, k: s / 1000 }
}

/** The dive's view: most of the stage's left, the full height. */
export const diveView = (W: number, H: number) => ({ x: 0, y: 0, w: Math.round(W * 0.62), h: H })
