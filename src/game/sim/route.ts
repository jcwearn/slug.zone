import { crateCells } from '../enemies/paths.ts'
import { cellAt, type Level } from '../world/level.ts'

/**
 * Where a body can walk, for the players and the telemetry. Creatures steer by
 * `enemies/paths.ts`, which counts a shut door as a wall.
 */

/** Can a body walk into this cell? */
function passable(level: Level, index: number): boolean {
  const x = index % level.width
  const z = Math.floor(index / level.width)
  const cell = cellAt(level, x, z)
  if (!cell) return false
  if (cell.floor ?? cell.exit) return true
  // The seal answers to the objective rather than to anything held.
  if (cell.door?.seal) return Boolean(cell.open)
  if (cell.door?.secret) return Boolean(cell.open)
  return Boolean(cell.door)
}

const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const

/**
 * Shortest cell path to the nearest cell satisfying `isGoal`, or null. A crate's cell is passed
 * round, since a body stops at the crate, and is entered only as the goal: a path to a crate ends
 * at it, and the walk there ends at its edge.
 */
export function route(
  level: Level,
  from: number,
  isGoal: (index: number) => boolean,
): number[] | null {
  const crates = crateCells(level)
  /** The cell each was reached from, -1 for the start and -2 for not reached. */
  const previous = new Int32Array(level.width * level.height).fill(-2)
  previous[from] = -1
  const queue = [from]
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head]
    if (isGoal(index) && index !== from) {
      const path: number[] = []
      for (let at = index; at !== -1; at = previous[at]) path.push(at)
      return path.reverse()
    }
    const x = index % level.width
    const z = Math.floor(index / level.width)
    for (const [dx, dz] of NEIGHBOURS) {
      const nx = x + dx
      const nz = z + dz
      if (nx < 0 || nz < 0 || nx >= level.width || nz >= level.height) continue
      const next = nz * level.width + nx
      if (previous[next] !== -2 || !passable(level, next)) continue
      if (crates[next] && !isGoal(next)) continue
      previous[next] = index
      queue.push(next)
    }
  }
  return null
}
