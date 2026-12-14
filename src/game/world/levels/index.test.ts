import { describe, expect, it } from 'vitest'
import { LEVELS, levelById, levelIndex, nextLevel } from './index.ts'

describe('the level registry', () => {
  it('holds the episode in order', () => {
    expect(LEVELS.length).toBeGreaterThan(0)
    expect(LEVELS[0].id).toBe('e1m1')
  })

  it('finds a level by id', () => {
    for (const level of LEVELS) expect(levelById(level.id)).toBe(level)
  })

  it('reports an unknown id as absent rather than as the first level', () => {
    // `LEVELS[-1]` is undefined, but `LEVELS[levelIndex(id)]` with a bare
    // findIndex result is the kind of thing that quietly becomes LEVELS[0].
    expect(levelIndex('nonsense')).toBe(-1)
    expect(levelById('nonsense')).toBeUndefined()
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
    // Read on the intermission screen, the one moment the player has just won
    // something. `save/scores.ts` sets the same precedent.
    expect(nextLevel('nonsense')).toBeNull()
  })
})

// The approved gunplay plan: the Sprinkler is found on E1M2, and there is fine
// salt for it on every level from there.
describe('where the Sprinkler and its salt are', () => {
  const items = (id: string) => levelById(id)!.entities.map((e) => e.item)

  it('puts the weapon on E1M2 and nowhere else', () => {
    expect(LEVELS.filter((l) => items(l.id).includes('sprinkler')).map((l) => l.id)).toEqual([
      'e1m2',
    ])
  })

  it('puts fine salt on E1M2 to E1M5', () => {
    const salted = LEVELS.filter((l) => items(l.id).some((i) => i === 'fine' || i === 'finebag'))
    expect(salted.map((l) => l.id)).toEqual(['e1m2', 'e1m3', 'e1m4', 'e1m5'])
  })
})
