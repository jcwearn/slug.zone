import { generateLevelOne } from '../rooms/generate.ts'
import { levelSeed, type Run } from '../run.ts'
import { LEVELS } from './levels/index.ts'
import type { LevelSource } from './types.ts'

/**
 * The level a run plays at a position in the episode.
 *
 * Level one is drawn from the run's seed, so every run has its own floor and
 * the same run always has the same one. The other four are the hand-built
 * levels; `LEVELS[0]` is the hand-built cellar they replaced, which only the
 * tests and the playtest's comparison with an earlier build still read.
 */
export function levelFor(run: Run, index: number): LevelSource {
  if (index === 0) return generateLevelOne(levelSeed(run, 0)).source
  return LEVELS[index]
}
