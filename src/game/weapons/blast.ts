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
  /** Damage to the thrower, 0 when their perk turns the blast into a throw. */
  self: number
  /** How far, in grid units, the blast throws the thrower, or null. */
  push: { x: number; z: number } | null
  /** How wide it went off, grid units, which is smaller for a crumbled piece. */
  radius: number
}

/** What share of a block's damage one of its crumbled pieces does, and how wide it goes off. */
export const PIECE_SHARE = 0.45
export const PIECE_RADIUS = 1.1
/** Cells a thrower standing at the blast point is thrown by Salt jump. */
export const JUMP_CELLS = 3.2

/** A crumbled piece: the same block, smaller. */
const pieceOf = (weapon: WeaponDef): WeaponDef => ({
  ...weapon,
  damage: weapon.damage * PIECE_SHARE,
  lob: { ...weapon.lob!, radius: PIECE_RADIUS },
})

/**
 * Fly the blocks on one tick and set off those that touched something. A block
 * with Crumble breaks into pieces where it comes down, which go off where they
 * land; a thrower with Salt jump is thrown by what would have hurt them.
 */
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
  return blocks.step(level, dt, targets).map((outcome) => {
    const { contact, piece } = outcome
    const x = contact.x / s
    const z = contact.z / s
    const went = piece ? pieceOf(weapon) : weapon
    explode(went, level, x, z, enemies, rng)
    if (!piece && weapon.mods.crumble > 0) {
      blocks.crumble(weapon, contact, weapon.mods.crumble, weapon.damage * PIECE_SHARE, rng)
    }
    const hurt = blastDamage(went, level, x, z, thrower.x, thrower.z, thrower.radius)
    if (!weapon.mods.jump || hurt <= 0)
      return { at: contact, self: hurt, push: null, radius: went.lob!.radius }
    const dx = thrower.x - x
    const dz = thrower.z - z
    const away = Math.hypot(dx, dz)
    const force = (hurt / went.damage) * JUMP_CELLS
    return {
      at: contact,
      self: 0,
      push: away < 1e-6 ? null : { x: (dx / away) * force, z: (dz / away) * force },
      radius: went.lob!.radius,
    }
  })
}
