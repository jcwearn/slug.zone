import { createRun } from '../run.ts'
import { levelFor } from './episode.ts'
import { LEVELS } from './levels/index.ts'
import type { LevelSource } from './types.ts'

/** The five levels of one fixed run, drawn once, for tests that read every level. */
export const FLOORS: readonly LevelSource[] = LEVELS.map((_, i) => levelFor(createRun(1, 1), i))
