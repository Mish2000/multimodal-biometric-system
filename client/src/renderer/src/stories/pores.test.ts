// H78 stage 2: the pore methods' stories as lists of scenes on one clock. Both open on the same scenes about pores (the
// levels of detail and the detector), tell their own description and count, and close on the same comparison; their
// counts end on the engines' own scores, and every scene speaks both languages with info rows that have every number.
import { describe, expect, it } from 'vitest'
import { TEXTS } from '../texts'
import type { MethodCode } from './scene'
import { ownFrom, poreFacts, sceneAt, SIBLING, STORIES, timeline } from './story'
import type { PoreStory } from './types'

const FILES = import.meta.glob('./pores/data/story.json', { eager: true, import: 'default' })
const data = FILES['./pores/data/story.json'] as PoreStory
const sift = STORIES['pore-sift']
const cnn = STORIES['learned-pore']

describe('the pore stories', () => {
  it('share the scenes about pores and the closing comparison, with scenes of their own between', () => {
    expect(ownFrom('pore-sift')).toBe(2)
    expect(ownFrom('learned-pore')).toBe(2)
    for (let n = 0; n < 2; n += 1) expect(sift[n]).toBe(cnn[n])
    expect(sift.at(-1)).toBe(cnn.at(-1))
    const own = new Set(sift.slice(2, -1).map((scene) => scene.id))
    for (const scene of cnn.slice(2, -1)) expect(own.has(scene.id)).toBe(false)
    expect(SIBLING['pore-sift']).toBe('learned-pore')
    expect(SIBLING['learned-pore']).toBe('pore-sift')
  })

  it('keep every scene’s beats and key moments in order and within the scene', () => {
    for (const scene of [...sift, ...cnn]) {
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

  it('runs one clock over the scenes', () => {
    for (const scenes of [sift, cnn]) {
      const line = timeline(scenes)
      expect(line.total / 1000).toBeGreaterThan(60)
      expect(line.total / 1000).toBeLessThan(110)
      scenes.forEach((scene, index) => {
        expect(sceneAt(scenes, line, line.starts[index]!)).toEqual({ index, local: 0 })
        expect(sceneAt(scenes, line, line.starts[index]! + scene.duration - 1).index).toBe(index)
      })
    }
  })

  it('end their counts on the engines’ own scores, the same pairs the scenes draw', () => {
    const scores = { 'pore-sift/same': 121, 'pore-sift/other': 44, 'learned-pore/same': 177, 'learned-pore/other': 35 } as const
    for (const key of Object.keys(scores) as Array<keyof typeof scores>) {
      const score = scores[key]
      const counted = data.counted[key]
      expect(counted.score).toBe(score)
      expect(counted.pairs).toHaveLength(score)
      expect(counted.same).toHaveLength(score)
      expect(counted.pore).toHaveLength(score)
    }
    // the training's states: an untrained network, the repeat's saved rounds from 0, and the model the system uses last
    expect(data.progression[0]!.state).toBe('untrained')
    expect(data.progression[1]!.state).toBe('0')
    expect(data.progression.at(-1)!.state).toBe('trained')
    expect(data.progression.at(-1)!.score).toBe(scores['learned-pore/same'])
    for (const state of data.progression) {
      expect(state.counted).toHaveLength(state.score)
      expect(state.cross).toHaveLength(8)
      for (const row of state.cross) expect(row).toHaveLength(8)
    }
    expect(data.thresholds['pore-sift']).toMatchObject({ value: 37, provisional: true })
    expect(data.thresholds['learned-pore']).toMatchObject({ value: 21, provisional: true })
  })

  it('says every scene in both languages, with info rows that have every number', () => {
    const facts = poreFacts(data)
    for (const words of [TEXTS.en, TEXTS.he]) {
      for (const [method, scenes] of [['pore-sift', sift], ['learned-pore', cnn]] as const) {
        for (const scene of scenes) {
          expect(words.story.say[scene.id]?.length).toBeGreaterThan(20)
          const rows = words.story.poreInfo[scene.id]!(facts, method as MethodCode)
          expect(rows.length).toBeGreaterThan(0)
          for (const [title, text] of rows) {
            expect(title.length).toBeGreaterThan(1)
            expect(text).not.toMatch(/undefined|NaN|null|\[object/)
          }
        }
        expect(words.story.eyebrow[method]).toBeTruthy()
        expect(words.story.sibling[method]).toBeTruthy()
      }
      expect(words.story.research).toBeTruthy()
    }
  })
})
