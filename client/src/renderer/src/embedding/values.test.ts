import { describe, expect, it } from 'vitest'
import { products, runningSums, similarityText, unit } from './values'

// Flow 4 (H22, 2026-12-01): the 1:1 result sums the products of two embeddings made unit long; the sum it reaches is
// the cosine similarity, the score SFace and ECAPA-TDNN are decided by.
describe('the products of two embeddings', () => {
  it('makes an embedding unit long, and leaves one of zero length as it is', () => {
    expect(unit([3, 4])).toEqual([0.6, 0.8])
    expect(unit([0, 0])).toEqual([0, 0])
  })

  it('sums to the cosine similarity, whatever the embeddings’ lengths', () => {
    const a = [1, 2, -3, 0.5]
    const b = [2, 1, -1, 4]
    const cosine = (1 * 2 + 2 * 1 + -3 * -1 + 0.5 * 4) / (Math.hypot(...a) * Math.hypot(...b))
    const sums = runningSums(products(a, b))
    expect(sums).toHaveLength(5)
    expect(sums[0]).toBe(0)
    expect(sums.at(-1)).toBeCloseTo(cosine, 12)
    expect(runningSums(products(a.map((value) => value * 7), b)).at(-1)).toBeCloseTo(cosine, 12)
  })

  it('writes a similarity with three decimals and a true minus sign', () => {
    expect(similarityText(0.7124)).toBe('0.712')
    expect(similarityText(-0.05)).toBe('−0.050')
    expect(similarityText(-0.0001)).toBe('0.000')
  })
})
