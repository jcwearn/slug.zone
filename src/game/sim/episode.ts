import { carryInto } from '../campaign.ts'
import { createRun, levelSeed } from '../run.ts'
import { parseLevel } from '../world/level.ts'
import { levelFor } from '../world/episode.ts'
import { LEVELS } from '../world/levels/index.ts'
import { createTester } from './players.ts'
import { arm, play, TIME_LIMIT } from './run.ts'
import { createSim } from './world.ts'
import type { Arsenal } from '../weapons/arsenal.ts'
import type { PlayerHealth } from '../player/health.ts'

/** Whole runs: the route bot plays every level of the episode in turn, carrying what the game carries. */

export interface EpisodeOptions {
  seed: number
  /** Whether it takes a perk at each chest. */
  perks: boolean
}

export interface Episode {
  finished: boolean
}

/**
 * One life from the first level to the last, or to the death. Level one is the
 * floor the run's seed draws, as in the game; what each level leaves the player
 * with is `carryInto`'s, which is what keeps perks until death.
 */
export function playEpisode({ seed, perks }: EpisodeOptions): Episode {
  const run = createRun(1, seed)
  let carried: { health: PlayerHealth; arsenal: Arsenal } | null = null
  for (let index = 0; index < LEVELS.length; index++) {
    const world = createSim(parseLevel(levelFor(run, index)), levelSeed(run, index))
    world.takesPerks = perks
    if (carried) {
      world.health = carried.health
      world.arsenal = carried.arsenal
      carryInto(world.health, world.arsenal, world.keys)
    } else {
      // The sim's own armed start is for a level played alone; a run arrives by its own route.
      arm(world, false)
    }
    const ending = play(world, createTester('bot'), TIME_LIMIT)
    if (ending !== 'exit') return { finished: false }
    carried = { health: world.health, arsenal: world.arsenal }
  }
  return { finished: true }
}
