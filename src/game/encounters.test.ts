import { describe, expect, it } from 'vitest'
import { hasLineOfSight } from './engine/collision.ts'
import { runLevel, type Run } from './sim/run.ts'
import { createSim } from './sim/world.ts'
import { parseLevel } from './world/level.ts'
import { LEVELS } from './world/levels/index.ts'
import type { LevelSource } from './world/types.ts'

/**
 * The keep-each-fight-where-it-starts plan, held on every shipped level: the
 * spawn does not pull the level in, the first fight is still there, and a pistol
 * start is no harder than it was.
 */

const ROLLS = Array.from({ length: 16 }, (_, i) => i + 1)
const SALT_STARTS = Array.from({ length: 40 }, (_, i) => i + 1)
const BY = 10
/** Pistol starts in forty the route bot failed before the plan, level by level. */
const SALT_FAILURES: Record<string, number> = { e1m1: 0, e1m2: 0, e1m3: 0, e1m4: 2, e1m5: 10 }

/** Creatures with a clear line to the spawn, on the spots this roll gave them. */
function inView(source: LevelSource, seed: number): number {
  const { level, player, enemies } = createSim(parseLevel(source), seed)
  return enemies.filter((e) => !e.def.rooted && hasLineOfSight(level, player.x, player.z, e.x, e.z))
    .length
}

const hunters = (run: Run) => run.creatures.filter((c) => !c.rooted && c.hunt)

describe.each(LEVELS.map((source) => [source.id, source] as const))('%s', (id, source) => {
  it('sets no more on a player standing at the spawn than it can see, and one', () => {
    for (const seed of ROLLS) {
      const run = runLevel(source, { player: 'still', seed, seconds: BY })
      expect(hunters(run).length, `roll ${seed}`).toBeLessThanOrEqual(inView(source, seed) + 1)
    }
  }, 60_000)

  it('has no more hunting after ten seconds of shooting from the spawn', () => {
    for (const seed of ROLLS) {
      const run = runLevel(source, { player: 'hold', seed, seconds: BY })
      expect(run.series[run.series.length - 1].hunting, `roll ${seed}`).toBeLessThanOrEqual(
        inView(source, seed) + 1,
      )
    }
  }, 60_000)

  // Not one who stands and does nothing: creatures busy at their posts may
  // never look that way.
  it.each(['hold', 'bot'] as const)(
    'starts the first fight within 15 s for the %s player',
    (player) => {
      for (const seed of ROLLS) {
        const run = runLevel(source, { player, seed, seconds: 15 })
        expect(hunters(run).length, `roll ${seed}`).toBeGreaterThan(0)
      }
    },
    60_000,
  )

  it('fails no more pistol starts than before', () => {
    const failed = SALT_STARTS.filter(
      (seed) => runLevel(source, { player: 'bot', seed, saltOnly: true }).end !== 'exit',
    )
    expect(failed.length, `failed seeds ${failed.join(' ')}`).toBeLessThanOrEqual(SALT_FAILURES[id])
  }, 120_000)
})
