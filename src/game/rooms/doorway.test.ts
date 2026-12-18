import { describe, expect, it } from 'vitest'
import { ENEMIES } from '../enemies/definitions.ts'
import { runLevel } from '../sim/run.ts'
import { generateLevel } from './generate.ts'

/**
 * The captain's choice, on all five levels, in place of the hand-built level's first-fight test:
 * a player who opens the first door and stands still in the doorway has
 * creatures come for them, and more than two thirds of those were seen moving
 * before they noticed anything -- they are busy, not waiting. A sleeper is left out of the count.
 */

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1)

describe.each([0, 1, 2, 3, 4])('the first doorway of generated level %i', (index) => {
  // Opened as it is played: the player stands in the hallway for a while with the door shut,
  // and the creatures behind it must not have wandered toward it in the meantime.
  it.each([0, 8])(
    'is met by creatures that were busy before they noticed a player standing still, door opened after %i s',
    (wait) => {
      const early = SEEDS.flatMap((seed) =>
        runLevel(generateLevel(index, seed).source, {
          player: 'still',
          seed,
          seconds: 5 + wait,
          doorway: true,
          wait,
        }).creatures.filter((c) => !c.rooted && c.hunt),
      )
        // A sleeping Brute lies still by design until the player is close; level three is its
        // level, and counting it as one that waits would call every sleeper a fault.
        .filter((c) => c.seenBefore && ENEMIES[c.type].routine?.kind !== 'sleep')
      expect(early.length, 'creatures seen and then hunting').toBeGreaterThan(30)
      const busy = early.filter((c) => c.movedBefore).length / early.length
      expect(busy).toBeGreaterThan(2 / 3)
    },
    120_000,
  )
})
