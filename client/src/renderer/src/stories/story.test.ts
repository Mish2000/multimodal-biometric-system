// H78: the two SIFT stories as lists of scenes on one clock. Each method's story shares the scenes that explain SIFT
// itself, ends on the comparison of real sittings, and its scenes keep their beats and key moments in order; the lock
// scene starts on the very frame the look-alikes chosen both ways end on.
import { describe, expect, it } from 'vitest'
import { TEXTS } from '../texts'
import { alikeMutual, mutualFrame } from './sift/alike'
import { lock, lockFrame } from './sift/lock'
import { OWN_FROM, sceneAt, STORIES, timeline } from './story'

const plain = STORIES['opencv-sift']
const geometry = STORIES['sift-geometry']

describe('the SIFT stories', () => {
  it('share the scenes about SIFT itself and the closing comparison, and differ from the fifth scene on', () => {
    expect(plain).toHaveLength(8)
    expect(geometry).toHaveLength(8)
    for (let n = 0; n < OWN_FROM; n += 1) expect(plain[n]).toBe(geometry[n])
    expect(plain.at(-1)).toBe(geometry.at(-1))
    for (let n = OWN_FROM; n < 7; n += 1) expect(plain[n]).not.toBe(geometry[n])
  })

  it('keep every scene’s beats and key moments in order and within the scene', () => {
    for (const scene of [...plain, ...geometry]) {
      expect([...scene.beats].sort((a, b) => a - b)).toEqual(scene.beats)
      expect(scene.beats[0]).toBeGreaterThan(0)
      expect(scene.beats.at(-1)).toBe(scene.duration)
      expect(scene.keys[0]![0]).toBe(0)
      scene.keys.forEach(([from, shown], index) => {
        expect(shown).toBeGreaterThanOrEqual(from)
        expect(shown).toBeLessThanOrEqual(scene.duration)
        if (index > 0) expect(from).toBeGreaterThan(scene.keys[index - 1]![0])
      })
    }
  })

  it('runs one clock over the scenes, each story about a minute and a quarter', () => {
    for (const scenes of [plain, geometry]) {
      const line = timeline(scenes)
      expect(line.total / 1000).toBeGreaterThan(60)
      expect(line.total / 1000).toBeLessThan(95)
      scenes.forEach((scene, index) => {
        expect(sceneAt(scenes, line, line.starts[index]!)).toEqual({ index, local: 0 })
        expect(sceneAt(scenes, line, line.starts[index]! + scene.duration - 1).index).toBe(index)
      })
      expect(sceneAt(scenes, line, line.total)).toEqual({ index: scenes.length - 1, local: scenes.at(-1)!.duration })
    }
  })

  it('starts the lock on the frame the look-alikes chosen both ways end on', () => {
    expect(lockFrame(0)).toBe(mutualFrame(alikeMutual.duration))
    expect(lockFrame(lock.duration)).toBeGreaterThan(lockFrame(0))
  })

  it('says every scene in both languages, with its info', () => {
    for (const words of [TEXTS.en, TEXTS.he]) {
      for (const scene of [...plain, ...geometry]) {
        expect(words.story.say[scene.id]?.length).toBeGreaterThan(20)
        expect(typeof words.story.info[scene.id]).toBe('function')
      }
      expect(words.story.eyebrow['opencv-sift']).toBeTruthy()
      expect(words.story.sibling['sift-geometry']).toBeTruthy()
    }
  })
})
