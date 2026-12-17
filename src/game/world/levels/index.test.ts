import { describe, expect, it } from 'vitest'
import { LEVELS, levelIndex, nextLevel } from './index.ts'

describe('the level registry', () => {
  it('holds the five levels of the episode in order', () => {
    expect(LEVELS.map((l) => l.id)).toEqual(['e1m1', 'e1m2', 'e1m3', 'e1m4', 'e1m5'])
  })

  it('gives each level a song and a name of its own', () => {
    expect(new Set(LEVELS.map((l) => l.music)).size).toBe(LEVELS.length)
    expect(new Set(LEVELS.map((l) => l.name)).size).toBe(LEVELS.length)
  })

  it('reports an unknown id as absent rather than as the first level', () => {
    expect(levelIndex('nonsense')).toBe(-1)
  })

  it('advances to the next level in the array', () => {
    for (let i = 0; i < LEVELS.length - 1; i++) {
      expect(nextLevel(LEVELS[i].id)).toBe(LEVELS[i + 1])
    }
  })

  it('ends the episode at the last level', () => {
    expect(nextLevel(LEVELS[LEVELS.length - 1].id)).toBeNull()
  })

  it('does not throw on an unknown id', () => {
    // Read on the intermission screen, the one moment the player has just won something.
    expect(nextLevel('nonsense')).toBeNull()
  })
})
