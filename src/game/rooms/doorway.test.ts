import { describe, expect, it } from 'vitest'
import { runLevel } from '../sim/run.ts'
import { generateLevelOne } from './generate.ts'

/**
 * The captain's choice, in place of the hand-built level's first-fight test:
 * a player who opens the first door and stands still in the doorway has
 * creatures come for them, and more than two thirds of those were seen moving
 * before they noticed anything -- they are busy, not waiting.
 */

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1)

describe('the first doorway of a generated level one', () => {
  it('is met by creatures that were busy before they noticed a player standing still', () => {
    const early = SEEDS.flatMap((seed) =>
      runLevel(generateLevelOne(seed).source, {
        player: 'still',
        seed,
        seconds: 5,
        doorway: true,
      }).creatures.filter((c) => !c.rooted && c.hunt),
    ).filter((c) => c.seenBefore)
    expect(early.length, 'creatures seen and then hunting').toBeGreaterThan(30)
    const busy = early.filter((c) => c.movedBefore).length / early.length
    expect(busy).toBeGreaterThan(2 / 3)
  }, 120_000)
})
