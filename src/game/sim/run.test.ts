import { describe, expect, it } from 'vitest'
import { LEVELS } from '../world/levels/index.ts'
import { runLevel } from './run.ts'

/**
 * Moving the bot's loop out of playthrough.test.ts was meant to change nothing.
 * These are that loop's own figures on seed 7, read before the move. They hold
 * the move and nothing else: delete this file with the first change that alters
 * how a creature, level or weapon plays.
 */
describe('the extracted loop', () => {
  it.each([
    ['e1m1', 22.2, 11, 61.25700703152181],
    ['e1m2', 16.383333333333685, 8, 30.982852481131815],
    ['e1m3', 34.183333333332676, 15, 84.47780738083088],
    ['e1m4', 28.58333333333299, 13, 90.29554050508608],
    ['e1m5', 23.983333333333253, 11, 93],
  ])('keeps the bot figures on %s', (id, seconds, kills, damage) => {
    const run = runLevel(
      LEVELS.find((l) => l.id === id)!,
      { player: 'bot', seed: 7 },
    )

    expect(run.end).toBe('exit')
    expect(run.t).toBeCloseTo(seconds, 6)
    expect(run.kills).toBe(kills)
    expect(run.damageTaken).toBeCloseTo(damage, 6)
  })
})
