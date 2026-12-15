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
/** The most a player shooting from the spawn may set off in those ten seconds. */
const SET_OFF: Record<string, number> = { e1m1: 4, e1m2: 3, e1m3: 2, e1m4: 3, e1m5: 7 }
/**
 * Pistol starts in forty the route bot failed before the plan, level by level.
 * A rebuilt level's are held by playthrough.test.ts.
 */
const SALT_FAILURES: Record<string, number> = { e1m2: 0, e1m3: 0, e1m4: 2, e1m5: 10 }

/** Creatures with a clear line to the spawn, on the spots this roll gave them. */
function inView(source: LevelSource, seed: number): number {
  const { level, player, enemies } = createSim(parseLevel(source), seed)
  return enemies.filter((e) => !e.def.rooted && hasLineOfSight(level, player.x, player.z, e.x, e.z))
    .length
}

const hunters = (run: Run) => run.creatures.filter((c) => !c.rooted && c.hunt)

describe('the first fight of e1m1', () => {
  // The own-business plan: "The first fight stays visible from spawn; its
  // creatures are busy rather than staring at you." The other four levels
  // follow when they are rebuilt.
  it('is busy before it notices a player standing at the spawn', () => {
    const source = LEVELS.find((l) => l.id === 'e1m1')!
    const early = ROLLS.flatMap((seed) =>
      hunters(runLevel(source, { player: 'still', seed, seconds: 5 })),
    ).filter((c) => c.seenBefore)
    expect(early.length).toBeGreaterThan(16)
    expect(early.filter((c) => c.movedBefore).length / early.length).toBeGreaterThan(2 / 3)
  }, 60_000)
})

describe.each(LEVELS.map((source) => [source.id, source] as const))('%s', (id, source) => {
  it('sets no more on a player standing at the spawn than it can see, and one', () => {
    for (const seed of ROLLS) {
      const run = runLevel(source, { player: 'still', seed, seconds: BY })
      expect(hunters(run).length, `roll ${seed}`).toBeLessThanOrEqual(inView(source, seed) + 1)
    }
  }, 60_000)

  // Two counts, because the shooting kills too fast for those left hunting to
  // show how many came, and a shout from one in view carries past what the
  // spawn can see, so everyone set off has a figure of its own.
  it('does not pull the level in on a player shooting from the spawn', () => {
    for (const seed of ROLLS) {
      const run = runLevel(source, { player: 'hold', seed, seconds: BY })
      expect(hunters(run).length, `roll ${seed}`).toBeLessThanOrEqual(SET_OFF[id])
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

  if (id in SALT_FAILURES) {
    it('fails no more pistol starts than before', () => {
      const failed = SALT_STARTS.filter(
        (seed) => runLevel(source, { player: 'bot', seed, saltOnly: true }).end !== 'exit',
      )
      expect(failed.length, `failed seeds ${failed.join(' ')}`).toBeLessThanOrEqual(
        SALT_FAILURES[id],
      )
    }, 120_000)
  }
})
