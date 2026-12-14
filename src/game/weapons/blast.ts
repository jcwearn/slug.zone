import { hasLineOfSight } from '../engine/collision.ts'
import { armourScale, enemyCylinder, hitEnemy, targetable, type Enemy } from '../enemies/enemy.ts'
import type { Level } from '../world/level.ts'
import type { Droplets, Point } from './droplets.ts'
import type { WeaponDef } from './types.ts'

/**
 * What a thrown block does where it comes down.
 *
 * The game, the level bot and the duels all land their blocks here. Positions
 * are grid units, apart from an explosion's own point, which is where the block
 * was in world units so it can be drawn there.
 */

/**
 * Damage a blast of `weapon` at (x, z) does to a body, before any plating.
 *
 * Measured to the body's edge, so a block that strikes something does it the
 * full figure however wide it is. A wall or a shut door between them stops it.
 */
export function blastDamage(
  weapon: WeaponDef,
  level: Level,
  x: number,
  z: number,
  bodyX: number,
  bodyZ: number,
  bodyRadius: number,
): number {
  const { radius } = weapon.lob!
  const gap = Math.max(0, Math.hypot(bodyX - x, bodyZ - z) - bodyRadius)
  if (gap >= radius || !hasLineOfSight(level, x, z, bodyX, bodyZ)) return 0
  return weapon.damage * (1 - gap / radius)
}

/**
 * Explode at (x, z): each creature takes its share as one hit, shoved away from
 * the blast. Plating is judged from where the block came down rather than from
 * who threw it, so a block landed behind a plated front goes in whole.
 */
export function explode(
  weapon: WeaponDef,
  level: Level,
  x: number,
  z: number,
  enemies: Iterable<Enemy>,
  rng: () => number,
): void {
  for (const enemy of enemies) {
    const amount =
      blastDamage(weapon, level, x, z, enemy.x, enemy.z, enemy.def.radius) *
      armourScale(enemy, x, z)
    if (amount > 0) hitEnemy(enemy, amount, weapon.knockback, x, z, rng)
  }
}

/** A block that went off: where, and what it does to whoever threw it. */
export interface Blast {
  at: Point
  self: number
}

/** Fly the blocks on one tick and set off those that touched something. */
export function landBlocks(
  blocks: Droplets,
  weapon: WeaponDef,
  level: Level,
  dt: number,
  enemies: Enemy[],
  thrower: { x: number; z: number; radius: number },
  rng: () => number,
): Blast[] {
  const s = level.cellSize
  const targets = targetable(enemies).map((target) => ({
    target,
    cylinder: enemyCylinder(target, s, level.wallHeight),
  }))
  return blocks.step(level, dt, targets).map(({ contact }) => {
    const x = contact.x / s
    const z = contact.z / s
    explode(weapon, level, x, z, enemies, rng)
    const self = blastDamage(weapon, level, x, z, thrower.x, thrower.z, thrower.radius)
    return { at: contact, self }
  })
}
