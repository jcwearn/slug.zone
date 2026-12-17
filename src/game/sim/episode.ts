import { carryInto } from '../campaign.ts'
import { createRun, levelSeed } from '../run.ts'
import { parseLevel } from '../world/level.ts'
import { levelFor } from '../world/episode.ts'
import { LEVELS } from '../world/levels/index.ts'
import { createTester, type PlayerName } from './players.ts'
import { arm, play, TIME_LIMIT, type Ending } from './run.ts'
import { createSim, type SimWorld } from './world.ts'
import type { Arsenal } from '../weapons/arsenal.ts'
import type { PlayerHealth } from '../player/health.ts'

/** Whole runs: a scripted player plays every level of the episode in turn, carrying what the game carries. */

export interface EpisodeOptions {
  seed: number
  /** Whether it takes a perk at each chest. */
  perks: boolean
  /** `explore` clears every room it finds; `bot` knows the way and goes straight. */
  player?: PlayerName
  /** Told how each level ended, with the world it ended in. */
  observe?: (index: number, world: SimWorld, ending: Ending) => void
}

export interface Episode {
  finished: boolean
  /** How each level played ended, in order; the last is the one the run stopped on. */
  ends: Ending[]
  /** Seconds of game time over the levels played. */
  seconds: number
}

/**
 * One life from the first level to the last, or to the death. Every level is
 * the floor the run's seed draws, as in the game; what each level leaves the
 * player with is `carryInto`'s, which is what keeps perks until death.
 */
export function playEpisode({ seed, perks, player = 'bot', observe }: EpisodeOptions): Episode {
  const run = createRun(1, seed)
  let carried: { health: PlayerHealth; arsenal: Arsenal } | null = null
  const ends: Ending[] = []
  let seconds = 0
  for (let index = 0; index < LEVELS.length; index++) {
    const world = createSim(parseLevel(levelFor(run, index)), levelSeed(run, index))
    world.takesPerks = perks
    if (carried) {
      world.health = carried.health
      world.arsenal = carried.arsenal
      carryInto(world.health, world.arsenal)
    } else {
      // The sim's own armed start is for a level played alone; a run arrives by its own route.
      arm(world, false)
    }
    const ending = play(world, createTester(player), TIME_LIMIT)
    ends.push(ending)
    observe?.(index, world, ending)
    seconds += world.t
    if (ending !== 'exit') return { finished: false, ends, seconds }
    carried = { health: world.health, arsenal: world.arsenal }
  }
  return { finished: true, ends, seconds }
}
