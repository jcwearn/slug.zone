import type { Level } from '../world/level.ts'
import type { Enemy } from './enemy.ts'
import { isAlive } from './fsm.ts'
import type { Ambush } from './spawner.ts'

/** What a sealed exit is still waiting for. */

export const nestsLeft = (enemies: readonly Enemy[]) =>
  enemies.filter((e) => e.def.rooted && isAlive(e.mind)).length

/** True while any nest, or the level's boss, is still to be salted. */
export function sealHolds(level: Level, enemies: readonly Enemy[], ambushes: Ambush[]): boolean {
  if (nestsLeft(enemies) > 0) return true
  if (level.boss === null) return false
  return (
    enemies.some((e) => e.def.id === level.boss && isAlive(e.mind)) ||
    // Not arrived yet is not dead.
    ambushes.some((a) => (a.fired ? a.waiting : a.spec.creatures).includes(level.boss!))
  )
}
