import { LOOKS, type Look } from './looks.ts'

/**
 * The episode, in order.
 *
 * Position in this array IS the progression. There is no `next` field on a
 * level, because two levels naming the same successor is a state an array
 * cannot represent and a field can -- and the failure would be a silent loop
 * rather than an error. What a level looks like is here; its floor is drawn
 * from the run's seed by `world/episode.ts`.
 */
export const LEVELS: readonly Look[] = LOOKS

export function levelIndex(id: string): number {
  return LEVELS.findIndex((level) => level.id === id)
}

/**
 * The level after `id`, or null at the end of the episode.
 *
 * An unknown id is also null rather than an error. This is read on the
 * intermission screen -- the one moment the player has just won something --
 * and nothing on that path throws.
 */
export function nextLevel(id: string): Look | null {
  const at = levelIndex(id)
  if (at < 0) return null
  return LEVELS[at + 1] ?? null
}
