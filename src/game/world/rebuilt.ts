import type { LevelSource } from './types.ts'
import e1m1 from './levels/e1m1.ts'

/**
 * The levels rebuilt around nests and ambushes, which the level rules and the
 * bot's roll runs go over. `saltFailures` is how many of 40 Salt Shaker starts
 * the bot failed on the level before its rebuild. Only tests import this.
 */
export const REBUILT: { source: LevelSource; saltFailures: number }[] = [
  { source: e1m1, saltFailures: 0 },
]
