import { hasLineOfSight } from '../engine/collision.ts'
import { angleDelta } from '../engine/math.ts'
import type { Level } from '../world/level.ts'
import { armourScale, hitEnemy, targetable, type Enemy } from '../enemies/enemy.ts'
import { isAlive } from '../enemies/fsm.ts'
import type { Melee, WeaponDef } from './types.ts'

/**
 * What a weapon that cuts does, for the game, the bot and the duels alike.
 *
 * Pure of drawing and sound: it lands the hits through `hitEnemy` and returns
 * what it touched, which the caller turns into chips and noise.
 */

/** Where the player stands and faces, in grid units and radians. */
export interface Cutter {
  x: number
  z: number
  yaw: number
}

export interface Cut {
  enemy: Enemy
  /** Dealt a killing blow with this bite. */
  killed: boolean
  /** Plating the bite could not get through, so a ricochet rather than a cut. */
  turned: boolean
}

/**
 * Plating the saw does NOT ignore. Her shell is what makes the Matriarch a
 * fight: with it ignored a saw kills her in 8.5 seconds, with it kept in 28.
 */
const KEEPS_PLATING = new Set(['matriarch'])

/** Whether this bite goes through whatever plating the creature wears. */
export const cutsThrough = (melee: Melee, enemy: Enemy) =>
  melee.through && !KEEPS_PLATING.has(enemy.def.id)

/** Gap in cells between the player and the edge of a body. */
export const gapTo = (from: { x: number; z: number }, enemy: Enemy) =>
  Math.hypot(enemy.x - from.x, enemy.z - from.z) - enemy.def.radius

/**
 * The creatures a bite reaches, nearest first.
 *
 * The arc is widened by the angle the body itself fills, so a creature the
 * crosshair is on the edge of is still cut, and a clear line is needed so a
 * wall between is not cut through. Height is ignored: a bite is at arm's length
 * and a Grub is knee-high.
 */
export function reached(level: Level, from: Cutter, enemies: Enemy[], melee: Melee): Enemy[] {
  return targetable(enemies)
    .filter((enemy) => {
      const distance = Math.hypot(enemy.x - from.x, enemy.z - from.z)
      if (distance - enemy.def.radius > melee.reach) return false
      const bearing = Math.atan2(-(enemy.x - from.x), -(enemy.z - from.z))
      const off = Math.abs(angleDelta(from.yaw, bearing))
      if (off > melee.arc + Math.atan2(enemy.def.radius, distance)) return false
      return hasLineOfSight(level, from.x, from.z, enemy.x, enemy.z)
    })
    .sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z))
}

/** One bite or swing: every hit lands through `hitEnemy`. */
export function cut(
  def: WeaponDef,
  level: Level,
  from: Cutter,
  enemies: Enemy[],
  rng: () => number,
): Cut[] {
  const melee = def.melee
  if (!melee) return []
  const touched = reached(level, from, enemies, melee)
  return (melee.sweep ? touched : touched.slice(0, 1)).map((enemy) => {
    const through = cutsThrough(melee, enemy)
    const shield = through ? 1 : armourScale(enemy, from.x, from.z)
    hitEnemy(enemy, def.damage * shield, def.knockback, from.x, from.z, rng, {
      through,
      // Chips instead of the white flash: see the saw's `flash` in definitions.ts.
      flash: false,
    })
    return { enemy, killed: !isAlive(enemy.mind), turned: shield < 1 }
  })
}

/**
 * How far below the eye gore and chips start. A creature's middle is under the
 * picture up close, where the status bar and the hands cover the floor; this
 * puts the spray where a level view sees it at touching distance.
 */
export const CUT_BELOW_EYE = 0.2

export function cutHeight(eyeY: number): number {
  return eyeY - CUT_BELOW_EYE
}

/** Gore thrown by one bite: a small spray, a token one through plating, a burst on the kill. */
export function goreCount(killed: boolean, turned: boolean): number {
  if (killed) return 32
  return turned ? 2 : 8
}
