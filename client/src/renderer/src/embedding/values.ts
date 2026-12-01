// The face's and the voice's embeddings as their screens draw them (Light Table 3, flow 4, H22, 2026-12-01). A score of
// SFace or ECAPA-TDNN is the cosine similarity of two embeddings: the sum, over their values, of the products of the two
// embeddings made unit long. The 1:1 result sums these products in front of the reader, so the figure it reaches is the
// score itself, not an illustration of it.

/** An embedding made unit long; one of zero length stays as it is. */
export function unit(values: readonly number[]): number[] {
  const length = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0))
  return length === 0 ? [...values] : values.map((value) => value / length)
}

/** The products of the two unit embeddings, value by value; their sum is the cosine similarity. */
export function products(probe: readonly number[], reference: readonly number[]): number[] {
  const a = unit(probe)
  const b = unit(reference)
  return a.map((value, index) => value * (b[index] ?? 0))
}

/** The running sums of the products: element k is the sum of the first k of them, so the last one is the similarity. */
export function runningSums(parts: readonly number[]): number[] {
  const sums = [0]
  let total = 0
  for (const part of parts) {
    total += part
    sums.push(total)
  }
  return sums
}

/** A similarity as the screens write it: three decimals, with a true minus sign. */
export function similarityText(value: number): string {
  const text = Math.abs(value).toFixed(3)
  return value < 0 && text !== '0.000' ? `−${text}` : text
}
