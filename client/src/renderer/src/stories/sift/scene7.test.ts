// H78: scene 7 of the SIFT story is a function of its time. Its frames must end on the engine's score, count only the
// pairs the engine kept, one ring at a time as the front closes them, show each trial's agreement as the engine's
// tolerance gives it, and answer back only the look-alikes chosen both ways.
import { describe, expect, it } from 'vitest'
import { apply, similarity } from '../motion'
import type { SiftStory, Trial } from '../types'
import { BEATS7, frame7, KEYS7, layout, SCENE7 } from './scene7'

const L = layout(1120, 600)

/** A small comparison: six mutual pairs shifted by (40, 20), four of them kept, a look-alike that is not chosen back and
 * one whose place is taken; twelve trials, of which the third is the best. */
function story(): SiftStory {
  const at = (x: number, y: number, dx = 40, dy = 20): [number, number, number, number] => [x, y, x + dx, y + dy]
  const mutual = [at(300, 300), at(600, 320), at(420, 640), at(700, 700), at(500, 500, 140, -60), at(260, 760, -90, 30)]
  const trial = (pairs: [number, number], scale: number, rotation: number, x: number, y: number): Trial => {
    const pose = similarity(scale, rotation, x, y)
    const agree = mutual.filter(([px, py, rx, ry]) => {
      const [a, b] = apply(pose, px, py)
      return Math.hypot(a - rx, b - ry) <= 20
    }).length
    return { pairs, scale, rotation, shift: [x, y], agree }
  }
  const six = [trial([4, 5], 0.7, 12, 100, 0), trial([0, 4], 1.1, -8, 0, 30), trial([0, 1], 1, 0, 40, 20), trial([2, 5], 0.9, 20, 0, 0),
    trial([1, 4], 1.2, 5, -20, 10), trial([3, 4], 0.8, -15, 60, 60)]
  const image = { file: 'x.png', sha256: '', set: 'test', seed: 1, finger: 1, sitting: 1, placement: 1, pattern: 'loop', generator: '', keypoints: 0, centre: [500, 500] as [number, number] }
  // the comparison only: the scenes before it read the rest of the data file
  return {
    schema: 2, story: 'sift', display_side: 640, native_side: 1000,
    images: { reference: image, probe: image, other: image },
    thresholds: { 'opencv-sift': { value: 57, provisional: false, origin: '' }, 'sift-geometry': { value: 2, provisional: false, origin: '' } },
    example: { rule: null, stems: { reference: 'r', probe: 'p', other: 'o' } },
    plain: { same: { pairs: [], counted: [], score: 0, homography: null, shared: [] }, other: { pairs: [], counted: [], score: 0, homography: null, shared: [] }, ratio: 0.7, tolerance: 5 },
    geometry: {
      same: {
        forward: [...mutual.map((row) => [...row, 0] as [number, number, number, number, 0]), [100, 100, 900, 900, 1], [800, 200, 150, 820, 2]],
        mutual, kept: [true, true, true, true, false, false], score: 4, rotation: 0, scale: 1, model: [[1, 0, 40], [0, 1, 20]],
        plausible: true, inliers: 4,
        trials: [...six, ...six.map((item) => ({ ...item, scale: item.scale * 0.9, agree: trial(item.pairs, item.scale * 0.9, item.rotation, item.shift[0], item.shift[1]).agree }))],
      },
      other: { forward: [], mutual: [], kept: [], score: 0, rotation: null, scale: null, model: null, plausible: false, inliers: 0 },
      ratio: 0.8, tolerance: 20, scales: [0.8, 1.25], iterations: 5000, trial_seed: 1,
    },
    sources: {}, provenance: { research_commit: '', opencv: '', numpy: '', builder: '', commit: null, built: '' },
  } as unknown as SiftStory
}

describe('scene 7', () => {
  it('ends on the engine score, counting closed rings one at a time and never going back', () => {
    const data = story()
    let before = 0
    for (let t = 0; t <= SCENE7.total; t += 20) {
      const frame = frame7(t, data, L, false)
      expect(frame.count).toBeGreaterThanOrEqual(before)
      expect(frame.count).toBeLessThanOrEqual(data.geometry.same.score)
      if (t >= SCENE7.wave[0] && t < SCENE7.part[0]) expect(frame.rings).toHaveLength(frame.count)
      before = frame.count
    }
    expect(frame7(SCENE7.total, data, L, false).count).toBe(4)
    expect(frame7(SCENE7.land[0] - 1, data, L, false).countAlpha).toBe(0)
  })

  it('rings only the kept pairs, at their stored ends', () => {
    const data = story()
    const frame = frame7(SCENE7.part[0] - 10, data, L, false)
    expect(frame.rings).toHaveLength(4)
    const ends = data.geometry.same.mutual.filter((_, index) => data.geometry.same.kept[index]).map(([, , rx, ry]) => [frame.reference.x + rx * L.k, frame.reference.y + ry * L.k])
    for (const ring of frame.rings) expect(ends.some(([x, y]) => Math.hypot(x! - ring.x, y! - ring.y) < 0.01)).toBe(true)
    // the pairs the pose does not fit have snapped and gone
    expect(frame.lines).toHaveLength(0)
  })

  it('answers the look-alikes chosen both ways and lets the others fall from their stored end', () => {
    const data = story()
    const arrived = frame7(SCENE7.forward[1] + 500, data, L, false)
    expect(arrived.funnel?.value).toBe(8)
    // each answer is a pulse running back along a mutual line, from its stored end to its new one
    const answering = frame7(SCENE7.answer[0] + 300, data, L, false)
    const answers = answering.lines.filter((line) => line.role === 'answer')
    expect(answers.length).toBeGreaterThan(0)
    for (const line of answers) expect(line.from).toBeGreaterThan(0)
    // once every answer is back, the look-alike whose stored spot chose another (its stored end at 900, 900, the last
    // to be let go) is let go there: it still starts at its new spot, and its far end has swung down
    const falling = frame7(SCENE7.drop[1] + 280, data, L, false)
    const [x1, y1] = [falling.reference.x - (L.x2 - L.x1) + 100 * L.k, falling.reference.y + 100 * L.k]
    const fall = falling.lines.find((line) => Math.hypot(line.x1 - x1, line.y1 - y1) < 0.01)
    expect(fall).toBeDefined()
    const [x2, y2] = [falling.reference.x + 900 * L.k, falling.reference.y + 900 * L.k]
    expect(fall!.y2).toBeGreaterThan(y2 + 1)
    expect(Math.hypot(fall!.x2 - x1, fall!.y2 - y1)).toBeCloseTo(Math.hypot(x2 - x1, y2 - y1), 6)
    const done = frame7(SCENE7.mutualDone + 10, data, L, false)
    expect(done.lines.filter((line) => line.role === 'answer')).toHaveLength(0)
    expect(done.lines.filter((line) => line.role === 'candidate')).toHaveLength(6)
    expect(done.funnel?.value).toBe(6)
  })

  it('lights, once each trial has taken its pose, exactly the pairs within the tolerance, and pins the two that set it', () => {
    const data = story()
    data.geometry.same.trials!.forEach((trial, n) => {
      const frame = frame7(SCENE7.trials[n]! + SCENE7.slots[n]! * 0.9, data, L, false)
      expect(frame.dots).toHaveLength(trial.agree)
      expect(frame.pins).toHaveLength(4)
      expect(frame.lines.filter((line) => line.role === 'emphasis')).toHaveLength(2)
      expect(frame.readout?.trial).toBe(n + 1)
      expect(frame.readout?.agree).toBe(trial.agree)
      expect(frame.readout?.bars.filter((bar) => bar.grow > 0)).toHaveLength(n + 1)
      // while the plate is still moving into the pose, nothing of it is lit yet
      expect(frame7(SCENE7.trials[n]! + SCENE7.slots[n]! * 0.45, data, L, false).dots).toHaveLength(0)
    })
  })

  it('goes back to the best trial, lands on the engine pose and parts into one thread per kept pair', () => {
    const data = story()
    const best = frame7(SCENE7.best[1] + 50, data, L, false)
    expect(best.overlay?.pose.e).toBeCloseTo(40, 6)
    expect(best.overlay?.lift).toBe(1)
    expect(best.readout?.trial).toBe(3)
    const settled = frame7(SCENE7.part[0] - 10, data, L, false)
    expect(settled.overlay?.pose.e).toBeCloseTo(40, 6)
    expect(settled.overlay?.pose.f).toBeCloseTo(20, 6)
    expect(settled.overlay?.lift).toBe(0)
    expect(settled.overlay?.edge).toBe(0)
    expect(settled.contrast).toBe(1)
    const parted = frame7(SCENE7.total, data, L, false)
    expect(parted.overlay).toBeNull()
    expect(parted.lines.filter((line) => line.role === 'thread')).toHaveLength(4)
    expect(parted.probe?.alpha).toBe(1)
  })

  it('keeps its plates on the stage and its beats and key moments in order', () => {
    expect(L.x1).toBeGreaterThanOrEqual(0)
    expect(L.x2 + L.s).toBeLessThanOrEqual(L.W)
    expect(L.y + L.s).toBeLessThanOrEqual(L.H)
    expect([...BEATS7].sort((a, b) => a - b)).toEqual([...BEATS7])
    expect(BEATS7.at(-1)).toBe(SCENE7.total)
    KEYS7.forEach(([from, shown], index) => {
      expect(shown).toBeGreaterThanOrEqual(from)
      expect(shown).toBeLessThanOrEqual(SCENE7.total)
      if (index > 0) expect(from).toBeGreaterThan(KEYS7[index - 1]![0])
    })
  })
})
