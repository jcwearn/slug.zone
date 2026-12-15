import { hasLineOfSight } from '../engine/collision.ts'
import type { Level } from '../world/level.ts'
import { cellOf, pathsFor, roomOf } from './paths.ts'
import type { EnemyDef } from './types.ts'

/**
 * Where a placed creature belongs: which way it faces at its post, and the
 * ground round the post it keeps to.
 */

/** Cells away that the floor still counts as the room it is standing in. */
const ROOM_REACH = 6

/** The most path cells from its post, or the cells of its room, or anywhere. */
export type Area = number | ReadonlySet<number> | null

export function areaAt(level: Level, def: EnemyDef, x: number, z: number): Area {
  return def.area === 'room' ? roomOf(level, cellOf(level, x, z)) : def.area
}

/**
 * Whether (x, z) is inside the area round a post. Path cells are counted
 * through the doors as they stand, so a door opening lets an area through it.
 */
export function inArea(
  level: Level,
  area: Area,
  postX: number,
  postZ: number,
  x: number,
  z: number,
): boolean {
  if (area === null) return true
  const cell = cellOf(level, x, z)
  if (typeof area !== 'number') return area.has(cell)
  const steps = pathsFor(level).toward(cellOf(level, postX, postZ))[cell]
  return steps >= 0 && steps <= area
}

/**
 * The yaw from (x, z) to the middle of the floor it can see nearby. A room's
 * own cells would not do: without doors a whole level is one room.
 */
export function roomFacing(level: Level, x: number, z: number): number {
  let sumX = 0
  let sumZ = 0
  let count = 0
  for (const cell of level.cells) {
    if (!cell.floor) continue
    const atX = cell.x + 0.5
    const atZ = cell.z + 0.5
    if (Math.hypot(atX - x, atZ - z) > ROOM_REACH) continue
    if (!hasLineOfSight(level, x, z, atX, atZ)) continue
    sumX += atX
    sumZ += atZ
    count++
  }
  if (count === 0) return 0
  return Math.atan2(-(sumX / count - x), -(sumZ / count - z))
}
