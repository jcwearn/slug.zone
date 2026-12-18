import { angleDelta } from '../engine/math.ts'
import { armourScale, targetable, type Enemy } from '../enemies/enemy.ts'
import { rayCylinder, type HitCandidate } from '../enemies/hitscan.ts'
import { hasLineOfSight, raycast } from '../engine/collision.ts'
import type { Level } from '../world/level.ts'
import type { Vec3 } from '../player/aim.ts'
import { damageAtRange, perkFired, type Arsenal } from './arsenal.ts'
import type { WeaponDef } from './types.ts'

/**
 * What one grain does where it lands, for the game, the scripted players and
 * the duels alike. Pure of drawing.
 */

/** How many times as hard each hits. They add rather than multiply, so all three at once is eight. */
export const PACKED_TIMES = 5
export const BANKED_TIMES = 2
export const TAIL_TIMES = 3
/** How far round from its facing counts as behind, radians. */
export const BEHIND = 1.9

export interface GrainHit {
  target: Enemy
  damage: number
  /** The share of it plating let through. */
  shield: number
  distance: number
}

/** Whether (x, z) is behind a creature. */
export function behind(enemy: Enemy, x: number, z: number): boolean {
  const bearing = Math.atan2(-(x - enemy.x), -(z - enemy.z))
  return Math.abs(angleDelta(enemy.facing, bearing)) >= BEHIND
}

/** A grain that came from (x, z) lands on `target` after `distance` cells. */
export function grainHit(
  def: WeaponDef,
  arsenal: Arsenal,
  target: Enemy,
  distance: number,
  x: number,
  z: number,
  how: { packed?: boolean; banked?: boolean } = {},
): GrainHit {
  const tail = def.mods.tail && behind(target, x, z)
  if (tail) perkFired(arsenal, 'tail')
  if (how.banked) perkFired(arsenal, 'bounce')
  const times =
    1 +
    (how.packed ? PACKED_TIMES - 1 : 0) +
    (how.banked ? BANKED_TIMES - 1 : 0) +
    (tail ? TAIL_TIMES - 1 : 0)
  const shield = armourScale(target, x, z)
  return { target, damage: damageAtRange(def, distance) * times * shield, shield, distance }
}

/** Everything on a line as far as `reach`, nearest first. Distances are the line's own, world units. */
export function along<T>(
  from: Vec3,
  dir: Vec3,
  targets: Iterable<HitCandidate<T>>,
  reach: number,
): { target: T; distance: number }[] {
  const hits: { target: T; distance: number }[] = []
  for (const { target, cylinder } of targets) {
    const t = rayCylinder(from.x, from.y, from.z, dir.x, dir.y, dir.z, cylinder, reach)
    if (t !== null) hits.push({ target, distance: t })
  }
  return hits.sort((a, b) => a.distance - b.distance)
}

/**
 * Rock salt: everything behind `first` on its heading as far as the wall, nearest first. Past the
 * first the lump flies level and takes each creature at its own middle height, or a shot down at a
 * Grub would be in the floor by the next.
 */
export function pierced<T>(
  level: Level,
  from: Vec3,
  dir: Vec3,
  first: { target: T; distance: number },
  targets: Iterable<HitCandidate<T>>,
  reach: number,
): { target: T; distance: number }[] {
  const s = level.cellSize
  const flat = Math.hypot(dir.x, dir.z) || 1
  const hx = dir.x / flat
  const hz = dir.z / flat
  const wall = raycast(level, from.x / s, from.z / s, hx, hz, reach / s)
  const hits = [first]
  for (const { target, cylinder } of targets) {
    if (target === first.target) continue
    const y = (cylinder.yMin + cylinder.yMax) / 2
    const t = rayCylinder(from.x, y, from.z, hx, 0, hz, cylinder, wall ? wall.distance * s : reach)
    if (t !== null && t > first.distance) hits.push({ target, distance: t })
  }
  return hits.sort((a, b) => a.distance - b.distance)
}

/** Cells a lawn sprinkler's arm reaches, half the sweep each covers, and where its salt comes down. */
export const ARM_REACH = 3.5
const ARM_HALF = 0.36
export const ARM_FALL = 1.9

/** What an arm thrown along `yaw` reaches: the nearest creature in its sweep with a clear line, or null. */
export function armHit(
  level: Level,
  x: number,
  z: number,
  yaw: number,
  enemies: Enemy[],
): { target: Enemy; distance: number } | null {
  let best: { target: Enemy; distance: number } | null = null
  for (const enemy of targetable(enemies)) {
    const distance = Math.hypot(enemy.x - x, enemy.z - z)
    if (distance - enemy.def.radius > ARM_REACH) continue
    const bearing = Math.atan2(-(enemy.x - x), -(enemy.z - z))
    if (Math.abs(angleDelta(yaw, bearing)) > ARM_HALF) continue
    if (best && best.distance <= distance) continue
    if (!hasLineOfSight(level, x, z, enemy.x, enemy.z)) continue
    best = { target: enemy, distance }
  }
  return best
}
