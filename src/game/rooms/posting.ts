import type { Posting } from '../enemies/enemy.ts'
import type { Level } from '../world/level.ts'
import type { EntitySpec } from '../world/types.ts'

const areas = new WeakMap<Level, Map<number, ReadonlySet<number>>>()

/** The ground of a room, as the set of cells a creature of it keeps to. */
function roomArea(level: Level, room: number): ReadonlySet<number> {
  let rooms = areas.get(level)
  if (!rooms) areas.set(level, (rooms = new Map()))
  let cells = rooms.get(room)
  if (!cells) rooms.set(room, (cells = new Set(level.plan!.rooms[room].cells)))
  return cells
}

/**
 * How a level places one of its creatures. A creature of a generated room
 * keeps to that room; any other keeps to what its kind would.
 */
export function postingOf(level: Level, entity: EntitySpec, seed: number): Posting {
  return {
    level,
    angle: entity.angle,
    holds: entity.holds,
    seed,
    area: entity.room !== undefined && level.plan ? roomArea(level, entity.room) : undefined,
  }
}
