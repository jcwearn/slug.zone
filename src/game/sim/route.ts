import { cellAt, type Level } from '../world/level.ts'

/**
 * Where a body can walk, for the players and the telemetry. Creatures steer by
 * `enemies/paths.ts`, which counts a shut door as a wall.
 */

/** Can a body walk into this cell, given the keys it holds? */
function passable(level: Level, index: number, keys: ReadonlySet<string>): boolean {
  const x = index % level.width
  const z = Math.floor(index / level.width)
  const cell = cellAt(level, x, z)
  if (!cell) return false
  if (cell.floor ?? cell.exit) return true
  // The seal answers to the objective rather than to anything held.
  if (cell.door?.seal) return Boolean(cell.open)
  if (cell.door) return cell.door.key === null || keys.has(cell.door.key)
  return false
}

const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const

/** Shortest cell path to the nearest cell satisfying `isGoal`, or null. */
export function route(
  level: Level,
  from: number,
  isGoal: (index: number) => boolean,
  keys: ReadonlySet<string>,
): number[] | null {
  const previous = new Map<number, number>([[from, -1]])
  const queue = [from]
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head]
    if (isGoal(index) && index !== from) {
      const path: number[] = []
      for (let at = index; at !== -1; at = previous.get(at)!) path.push(at)
      return path.reverse()
    }
    const x = index % level.width
    const z = Math.floor(index / level.width)
    for (const [dx, dz] of NEIGHBOURS) {
      const nx = x + dx
      const nz = z + dz
      if (nx < 0 || nz < 0 || nx >= level.width || nz >= level.height) continue
      const next = nz * level.width + nx
      if (previous.has(next) || !passable(level, next, keys)) continue
      previous.set(next, index)
      queue.push(next)
    }
  }
  return null
}
