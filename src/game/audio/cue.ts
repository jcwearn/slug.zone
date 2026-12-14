/**
 * Which track the game should be playing right now.
 *
 * Pure, so that the choice is tested and main.ts only has to ask.
 */

import type { Onward } from '../campaign.ts'
import type { Enemy } from '../enemies/enemy.ts'
import { isAlive } from '../enemies/fsm.ts'

/** Creatures that bring a song of their own with them, by enemy type. */
const THEMES: Record<string, string> = { matriarch: 'matriarch' }

/**
 * @param levelMusic the song of the level being played
 * @param cleared what comes after the tally, or null while no tally is up
 */
export function trackFor(
  levelMusic: string,
  cleared: Onward | null,
  dead: boolean,
  enemies: readonly Enemy[],
): string {
  if (cleared) return cleared.kind === 'finished' ? 'ending' : 'clear'
  if (dead) return levelMusic

  const boss = enemies.find(({ def, mind }) => def.id in THEMES && mind.provoked && isAlive(mind))
  return boss ? THEMES[boss.def.id] : levelMusic
}
