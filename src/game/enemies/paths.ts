import { hasLineOfSight } from '../engine/collision.ts'
import { cellAt, edgeShut, isSolid, type Cell, type Level } from '../world/level.ts'

/**
 * Which way to walk.
 *
 * A distance map per destination, over every cell that is not solid right now.
 * One map serves every creature heading for the same cell, so a room hunting
 * the player costs one flood each time the player crosses into a new cell.
 *
 * A body wider than a cell cannot follow that map through a one-cell way, so
 * it has its own: the same flood over the corners where four open cells meet.
 */

const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const

/**
 * How strongly a retreat prefers far ground over the next step away. Above one,
 * so that ground far enough off is worth passing nearer ground for.
 */
const FLEE_PULL = -1.2

/** A retreat never steps this close to the threat, in path cells. */
const FLEE_KEEP_OUT = 1

/** Above this radius a body no longer fits a one-cell way. */
const WIDE = 0.5

/** Maps kept before the cache is thrown away and refilled. */
const CACHE_LIMIT = 64

/**
 * How far off the middle of its lane still counts as in it, in cells. Wider
 * than half a tick of the fastest walk, or a creature weaves across the middle.
 */
const IN_LANE = 0.05

export const cellOf = (level: Level, x: number, z: number) =>
  Math.floor(z) * level.width + Math.floor(x)

/**
 * The cells of the room `from` is in: everything open that can be walked to
 * without passing a door, whether it has been opened or not.
 */
export function roomOf(level: Level, from: number): Set<number> {
  const room = new Set([from])
  for (const index of room) {
    const x = index % level.width
    const z = Math.floor(index / level.width)
    for (const [dx, dz] of NEIGHBOURS) {
      const next = (z + dz) * level.width + x + dx
      if (isSolid(level, x + dx, z + dz) || level.cells[next].door) continue
      room.add(next)
    }
  }
  return room
}

/**
 * Steps from `from` to every cell, through every door whether or not it is open
 * or its card is held, and -1 where there is no way. Secrets are walls.
 */
export function walkSteps(level: Level, from: number): Int32Array {
  const steps = new Int32Array(level.width * level.height).fill(-1)
  steps[from] = 0
  const queue = [from]
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head]
    const x = index % level.width
    const z = Math.floor(index / level.width)
    for (const [dx, dz] of NEIGHBOURS) {
      const cell = cellAt(level, x + dx, z + dz)
      if (!cell || !(cell.floor ?? cell.exit ?? cell.door)) continue
      const next = (z + dz) * level.width + x + dx
      if (steps[next] !== -1) continue
      steps[next] = steps[index] + 1
      queue.push(next)
    }
  }
  return steps
}

export interface Paths {
  /** Steps to `cell` from everywhere, -1 where there is no way. */
  toward(cell: number): Int32Array
  /** Lower is a better place to be when running from `cell`. */
  away(cell: number): Float64Array
  /**
   * For a wide body: a grid of the corners it can stand on, and steps over it
   * toward `cell`. Grid position (x, z) there is (x - 0.5, z - 0.5) here.
   */
  wide(cell: number): { grid: Level; steps: Int32Array }
}

function flood(level: Level, from: number[]): Int32Array {
  const steps = new Int32Array(level.width * level.height).fill(-1)
  for (const index of from) steps[index] = 0
  const queue = [...from]
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head]
    const x = index % level.width
    const z = Math.floor(index / level.width)
    for (const [dx, dz] of NEIGHBOURS) {
      if (isSolid(level, x + dx, z + dz) || edgeShut(level, x, z, dx, dz)) continue
      const next = (z + dz) * level.width + x + dx
      if (steps[next] !== -1) continue
      steps[next] = steps[index] + 1
      queue.push(next)
    }
  }
  return steps
}

/** One cell per corner of `level`, open where all four cells round it are. */
function corners(level: Level): Level {
  const width = level.width + 1
  const height = level.height + 1
  const cells = Array.from({ length: width * height }, (_, i): Cell => {
    const x = i % width
    const z = Math.floor(i / width)
    const open = [
      [-1, -1],
      [0, -1],
      [-1, 0],
      [0, 0],
    ].every(([dx, dz]) => !isSolid(level, x + dx, z + dz))
    return open ? { x, z, floor: true } : { x, z, void: true }
  })
  return { ...level, width, height, cells }
}

/** The corners nearest, by the narrow map, to the cell a wide body is after. */
function nearestCorners(level: Level, grid: Level, steps: Int32Array): number[] {
  let best = Infinity
  let found: number[] = []
  for (const corner of grid.cells) {
    if (!corner.floor) continue
    const away = Math.min(
      ...[
        [-1, -1],
        [0, -1],
        [-1, 0],
        [0, 0],
      ].map(([dx, dz]) => {
        const at = steps[(corner.z + dz) * level.width + corner.x + dx]
        return at < 0 ? Infinity : at
      }),
    )
    if (away > best || away === Infinity) continue
    if (away < best) found = []
    best = away
    found.push(corner.z * grid.width + corner.x)
  }
  return found
}

/**
 * The distance map turned inside out and smoothed again. Taking the farthest
 * neighbour alone walks a creature into the nearest corner and leaves it there;
 * smoothing lets the far end of a room pull it past the corner instead.
 */
function invert(level: Level, steps: Int32Array): Float64Array {
  const safety = new Float64Array(steps.length).fill(Infinity)
  const open: number[] = []
  for (let i = 0; i < steps.length; i++) {
    if (steps[i] < 0) continue
    safety[i] = steps[i] * FLEE_PULL
    open.push(i)
  }

  for (let changed = true, pass = 0; changed; pass++) {
    changed = false
    for (let n = 0; n < open.length; n++) {
      // Alternate the sweep, so values travel both ways across the grid.
      const index = open[pass % 2 === 0 ? n : open.length - 1 - n]
      const x = index % level.width
      const z = Math.floor(index / level.width)
      for (const [dx, dz] of NEIGHBOURS) {
        if (isSolid(level, x + dx, z + dz) || edgeShut(level, x, z, dx, dz)) continue
        const via = safety[(z + dz) * level.width + x + dx] + 1
        if (via < safety[index]) {
          safety[index] = via
          changed = true
        }
      }
    }
  }
  return safety
}

const cache = new WeakMap<Level, Paths>()

export function pathsFor(level: Level): Paths {
  const known = cache.get(level)
  if (known) return known

  const doors = level.cells.filter((c) => c.door ?? c.secretWall)
  const toward = new Map<number, Int32Array>()
  const away = new Map<number, Float64Array>()
  const wide = new Map<number, Int32Array>()
  let grid: Level | null = null
  let shape = ''

  /** A door that has opened, or a restart that shut it again, redraws every map. */
  const refresh = () => {
    let now = ''
    for (const door of doors)
      now +=
        (door.open ? '1' : '0') +
        (door.gateShut ? 'g' : '') +
        (door.hall ? door.hall.dx + 2 * door.hall.dz : '')
    if (now === shape && toward.size < CACHE_LIMIT) return
    shape = now
    toward.clear()
    away.clear()
    wide.clear()
    grid = null
  }

  const paths: Paths = {
    toward(cell) {
      refresh()
      let steps = toward.get(cell)
      if (!steps) {
        steps = flood(level, [cell])
        toward.set(cell, steps)
      }
      return steps
    },
    away(cell) {
      const steps = paths.toward(cell)
      let safety = away.get(cell)
      if (!safety) {
        safety = invert(level, steps)
        away.set(cell, safety)
      }
      return safety
    },
    wide(cell) {
      const narrow = paths.toward(cell)
      grid ??= corners(level)
      let steps = wide.get(cell)
      if (!steps) {
        steps = flood(grid, nearestCorners(level, grid, narrow))
        wide.set(cell, steps)
      }
      return { grid, steps }
    },
  }
  cache.set(level, paths)
  return paths
}

/**
 * Can a body of this radius walk the straight line? Tested at its centre and
 * at both shoulders, so a corner that the centre clears still counts.
 */
export function clearWalk(
  level: Level,
  x: number,
  z: number,
  toX: number,
  toZ: number,
  radius: number,
): boolean {
  if (!hasLineOfSight(level, x, z, toX, toZ)) return false
  const length = Math.hypot(toX - x, toZ - z)
  if (length === 0) return true
  const sideX = (-(toZ - z) / length) * radius
  const sideZ = ((toX - x) / length) * radius

  for (const side of [1, -1]) {
    let endX = toX + sideX * side
    let endZ = toZ + sideZ * side
    // The destination may be hugging a wall, closer than this body could. That
    // shoulder narrows to the point itself rather than failing the whole line.
    if (isSolid(level, Math.floor(endX), Math.floor(endZ))) {
      endX = toX
      endZ = toZ
    }
    if (!hasLineOfSight(level, x + sideX * side, z + sideZ * side, endX, endZ)) return false
  }
  return true
}

export interface Heading {
  x: number
  z: number
}

function toPoint(x: number, z: number, toX: number, toZ: number): Heading | null {
  const length = Math.hypot(toX - x, toZ - z)
  return length > 1e-4 ? { x: (toX - x) / length, z: (toZ - z) / length } : null
}

/**
 * Head for the centre of `next`. Where the body would clip a corner on the way,
 * it first moves sideways into line, and only sideways: a rule that walked back
 * to where it started would send a body as wide as the corridor to and fro.
 */
function stepInto(level: Level, x: number, z: number, next: number, radius: number) {
  const toX = (next % level.width) + 0.5
  const toZ = Math.floor(next / level.width) + 0.5
  const midX = Math.floor(x) + 0.5
  const midZ = Math.floor(z) + 0.5
  const alongX = Math.floor(toX) !== Math.floor(x)
  const off = alongX ? Math.abs(z - midZ) : Math.abs(x - midX)
  if (off > IN_LANE && !clearWalk(level, x, z, toX, toZ, radius)) {
    return toPoint(x, z, alongX ? x : midX, alongX ? midZ : z)
  }
  return toPoint(x, z, toX, toZ)
}

/**
 * The direction to walk to reach (toX, toZ): straight when the line is clear,
 * otherwise one cell down the distance map. Null when already there.
 */
export function headingTo(
  level: Level,
  x: number,
  z: number,
  toX: number,
  toZ: number,
  radius: number,
): Heading | null {
  if (clearWalk(level, x, z, toX, toZ, radius)) return toPoint(x, z, toX, toZ)

  const paths = pathsFor(level)
  const goal = cellOf(level, toX, toZ)
  if (radius > WIDE) {
    const { grid, steps } = paths.wide(goal)
    // Its own position and the target, as the corner grid numbers them.
    const next = downhill(grid, steps, x + 0.5, z + 0.5, toX + 0.5, toZ + 0.5)
    if (next === null) return toPoint(x, z, toX, toZ)
    return stepInto(grid, x + 0.5, z + 0.5, next, radius - WIDE)
  }

  const next = downhill(level, paths.toward(goal), x, z, toX, toZ)
  return next === null ? toPoint(x, z, toX, toZ) : stepInto(level, x, z, next, radius)
}

/**
 * The neighbouring cell to walk into, or null when there is nothing nearer. A
 * body standing where the map has no number steps onto whatever is beside it.
 */
function downhill(
  level: Level,
  steps: Int32Array,
  x: number,
  z: number,
  toX: number,
  toZ: number,
): number | null {
  const here = cellOf(level, x, z)
  const remaining = steps[here] < 0 ? Infinity : steps[here]
  if (remaining === 0) return null

  let next: number | null = null
  let lowest = remaining
  let nearest = Infinity
  for (const [dx, dz] of NEIGHBOURS) {
    const cell = here + dz * level.width + dx
    const value = steps[cell]
    if (value === undefined || value < 0 || value >= remaining || value > lowest) continue
    const straight = Math.hypot(
      (cell % level.width) + 0.5 - toX,
      Math.floor(cell / level.width) + 0.5 - toZ,
    )
    if (value < lowest || straight < nearest) {
      lowest = value
      nearest = straight
      next = cell
    }
  }
  return next
}

/**
 * The direction to walk to get away from (fromX, fromZ), or null when there is
 * nowhere better than here.
 */
export function headingAway(
  level: Level,
  x: number,
  z: number,
  fromX: number,
  fromZ: number,
  radius: number,
): Heading | null {
  const paths = pathsFor(level)
  const threat = cellOf(level, fromX, fromZ)
  const safety = paths.away(threat)
  const steps = paths.toward(threat)
  const here = cellOf(level, x, z)

  let next = -1
  let best = safety[here]
  for (const [dx, dz] of NEIGHBOURS) {
    if (
      isSolid(level, Math.floor(x) + dx, Math.floor(z) + dz) ||
      edgeShut(level, Math.floor(x), Math.floor(z), dx, dz)
    )
      continue
    const cell = here + dz * level.width + dx
    if (steps[cell] > FLEE_KEEP_OUT && safety[cell] < best) {
      best = safety[cell]
      next = cell
    }
  }
  return next === -1 ? null : stepInto(level, x, z, next, radius)
}
