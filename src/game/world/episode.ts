import { chestWeapons, generateLevel } from '../rooms/generate.ts'
import { levelSeed, type Run } from '../run.ts'
import type { LevelSource } from './types.ts'

/**
 * The level a run plays at a position in the episode.
 *
 * Every level is drawn from the run's seed, so every run has floors of its own
 * and the same run always has the same ones. The run also fixes which three of
 * the four chest weapons it will be offered, so a level cannot hand out one the
 * run was meant never to see.
 */
export function levelFor(run: Run, index: number): LevelSource {
  return generateLevel(index, levelSeed(run, index), chestWeapons(run.seed)).source
}
