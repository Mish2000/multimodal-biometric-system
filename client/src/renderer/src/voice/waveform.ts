// The voice's waveform as Light Table 3 draws it (flow 4, H22, 2026-12-01): a row of bars, one per stretch of the
// recording, each as tall as the stretch's loudness (its root mean square) on a scale of decibels, so speech of any
// loudness keeps its shape and the room's quiet stays a low line. The row runs left to right in both languages, as
// every media timeline does.

/** A bar's lowest end and its highest, in dB of full scale. */
export const FLOOR_DB = -54
export const TOP_DB = -6
/** The height of a stretch at or below the floor, so the row stays visible as a line of dots. */
export const LOWEST = 0.06

/** A bar's height, 0 to 1, from its stretch's root mean square on Web Audio's scale (0 to 1). */
export function barHeight(rms: number): number {
  if (!(rms > 0)) return LOWEST
  const db = 20 * Math.log10(Math.min(1, rms))
  return Math.max(LOWEST, Math.min(1, (db - FLOOR_DB) / (TOP_DB - FLOOR_DB)))
}

/** The bars of a whole recording, `count` of them, from its 16-bit samples. */
export function barsOf(pcm: Int16Array, count: number): number[] {
  if (pcm.length === 0) return Array.from({ length: count }, () => LOWEST)
  const bars: number[] = []
  for (let bar = 0; bar < count; bar += 1) {
    const start = Math.floor((bar * pcm.length) / count)
    const end = Math.max(start + 1, Math.floor(((bar + 1) * pcm.length) / count))
    let sum = 0
    for (let i = start; i < end && i < pcm.length; i += 1) sum += (pcm[i]! / 32768) ** 2
    bars.push(barHeight(Math.sqrt(sum / Math.max(1, Math.min(end, pcm.length) - start))))
  }
  return bars
}

/** The bars of a recording as it is made: a bar closes once its stretch of samples has come. */
export class LiveBars {
  readonly bars: number[] = []
  private sum = 0
  private filled = 0

  constructor(readonly count: number, private readonly perBar: number) {}

  /** Takes a block of samples; true when at least one bar closed. */
  add(block: Float32Array): boolean {
    let closed = false
    for (let i = 0; i < block.length && this.bars.length < this.count; i += 1) {
      this.sum += block[i]! * block[i]!
      this.filled += 1
      if (this.filled >= this.perBar) {
        this.bars.push(barHeight(Math.sqrt(this.sum / this.filled)))
        this.sum = 0
        this.filled = 0
        closed = true
      }
    }
    return closed
  }
}
