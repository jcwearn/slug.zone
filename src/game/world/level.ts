import { NESTS } from '../enemies/definitions.ts'
import type { Disc } from '../engine/collision.ts'
import { cratesOf } from './crates.ts'
import type { AmbushSpec, CellSpec, EntitySpec, FloorPlan, LevelSource } from './types.ts'

export interface Cell extends CellSpec {
  x: number
  z: number
  /**
   * Runtime state, never authored. Set by `world/doors.ts` once a door has
   * risen far enough to walk through.
   *
   * It lives on the Cell and NOT on `cell.door`, which would be the obvious
   * place. `parseLevel` copies the legend spec shallowly, so every `D` cell
   * shares ONE `door` object -- the same one the level module exports, and the
   * same one every other parse of that level gets. A flag written there opens
   * every door in the level at once and leaks into the next test in the file.
   */
  open?: boolean
  /**
   * A doorway with a hallway: the unit step from the end the player comes in at, where the bars
   * fall, to the end the door stands at. Set by the rooms; absent on a hand-built level.
   */
  hall?: { dx: number; dz: number }
  /** The door of the hallway is shut, solid across its thin end. */
  leafShut?: boolean
  /** The bars of the hallway are down or not yet up, solid across their thin end. */
  gateShut?: boolean
}

/** Whether the way out of (x,z) toward (dx,dz) is held by a hallway's door or bars at that edge. */
export function edgeShut(level: Level, x: number, z: number, dx: number, dz: number): boolean {
  const end = (cell: Cell | undefined, ex: number, ez: number) => {
    if (!cell?.hall) return false
    if (cell.hall.dx === ex && cell.hall.dz === ez) return Boolean(cell.leafShut)
    if (cell.hall.dx === -ex && cell.hall.dz === -ez) return Boolean(cell.gateShut)
    return false
  }
  return end(cellAt(level, x, z), dx, dz) || end(cellAt(level, x + dx, z + dz), -dx, -dz)
}

export interface Level {
  id: string
  name: string
  music: string
  cellSize: number
  wallHeight: number
  floorTex: string
  ceilingTex: string
  fog: number
  width: number
  height: number
  cells: Cell[]
  entities: EntitySpec[]
  playerStart: { x: number; z: number; angle: number }
  ambushes: AmbushSpec[]
  boss: string | null
  par: number
  /** The rooms of a generated level, or null for a hand-built one. */
  plan: FloorPlan | null
  /** The floor each of the plan's crates stands on, in cells: no creature or player walks through it. */
  crates: readonly Disc[]
}

export class LevelParseError extends Error {}

/**
 * Turn a hand-edited ASCII grid into something the renderer and collision can
 * use, failing loudly on anything malformed.
 *
 * Every check here exists because the alternative is a level that loads and is
 * subtly wrong: a ragged row silently shifts every cell after it, an unknown
 * character would otherwise become a hole in the world, and a level with no
 * player start would drop you at the origin -- which is usually inside a wall.
 */
export function parseLevel(src: LevelSource): Level {
  if (src.grid.length === 0) throw new LevelParseError(`${src.id}: grid is empty`)

  const height = src.grid.length
  const width = src.grid[0].length

  const ragged = src.grid.findIndex((row) => row.length !== width)
  if (ragged !== -1) {
    throw new LevelParseError(
      `${src.id}: row ${ragged} is ${src.grid[ragged].length} wide, expected ${width}`,
    )
  }

  const cells: Cell[] = []

  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const ch = src.grid[z][x]
      const spec = src.legend[ch]
      if (!spec) {
        throw new LevelParseError(
          `${src.id}: unknown legend character ${JSON.stringify(ch)} at ${x},${z}`,
        )
      }
      // `door` is copied rather than shared. A shallow spread would hand every
      // door cell in the level the same object, so anything that ever writes
      // to one writes to all of them -- and to the legend the level module
      // exports, which outlives the parse.
      // Every cell has the same fields in the same order, runtime state included, so the
      // collision and sight code that reads them sees one object shape rather than eight.
      const cell = {
        wall: spec.wall,
        floor: spec.floor,
        door: spec.door ? { ...spec.door } : undefined,
        exit: spec.exit,
        void: spec.void,
        x,
        z,
        open: undefined,
        hall: undefined,
        leafShut: undefined,
        gateShut: undefined,
        // A field added to Cell must be named here, or it would be dropped where the spread kept it.
      } satisfies Record<keyof Cell, unknown>
      cells.push(cell)
    }
  }

  const start = src.entities.find((e) => e.type === 'player')
  if (!start) throw new LevelParseError(`${src.id}: no player entity in the level`)

  const placed = [
    ...src.entities.flatMap((e) => [e, ...(e.or ?? []).map((spot) => ({ ...spot, type: e.type }))]),
    ...(src.ambushes ?? []).flatMap((a) => a.vents.map((vent) => ({ ...vent, type: 'vent' }))),
  ]
  const outside = placed.filter((e) => e.x < 0 || e.z < 0 || e.x >= width || e.z >= height)
  if (outside.length > 0) {
    throw new LevelParseError(
      `${src.id}: ${outside.length} entit${outside.length === 1 ? 'y is' : 'ies are'} ` +
        `outside the ${width}x${height} grid: ` +
        outside.map((e) => `${e.type}@${e.x},${e.z}`).join(', '),
    )
  }

  const level: Level = {
    id: src.id,
    name: src.name,
    music: src.music,
    cellSize: src.cellSize,
    wallHeight: src.wallHeight,
    floorTex: src.floorTex,
    ceilingTex: src.ceilingTex,
    fog: src.fog,
    width,
    height,
    cells,
    entities: src.entities.filter((e) => e.type !== 'player'),
    playerStart: { x: start.x, z: start.z, angle: start.angle ?? 0 },
    ambushes: src.ambushes ?? [],
    boss: src.boss ?? null,
    par: src.par,
    plan: src.plan ?? null,
    crates: cratesOf(src.plan ?? null, src.cellSize),
  }

  if (isSolid(level, Math.floor(start.x), Math.floor(start.z))) {
    throw new LevelParseError(
      `${src.id}: player starts inside a solid cell at ${start.x},${start.z}`,
    )
  }

  return level
}

export function cellAt(level: Level, x: number, z: number): Cell | undefined {
  if (x < 0 || z < 0 || x >= level.width || z >= level.height) return undefined
  return level.cells[z * level.width + x]
}

/**
 * Blocks movement. Anything off-grid is solid, which is what stops a body
 * leaving the map.
 *
 * Doors are solid until `world/doors.ts` marks the cell open.
 * Putting the runtime flag here rather than threading a door-state object
 * through every collision call is deliberate: the enemy mover, line of sight
 * and the path maps funnel through this one function, so they get door state
 * for free and cannot disagree about it. A hallway's thin door and bars are not
 * a whole cell: `solidAt` and `strips` in `engine/collision.ts` answer for
 * those, and what moves, flies or looks goes through them.
 */
export function isSolid(level: Level, x: number, z: number): boolean {
  const cell = cellAt(level, x, z)
  if (!cell) return true
  if (cell.open) return false
  return Boolean(cell.wall ?? cell.door ?? cell.void)
}

/**
 * Traversable when working out whether the level can actually be completed.
 * The way out's seal is passable only once what it waits for has gone.
 */
function isWalkableForReachability(
  level: Level,
  x: number,
  z: number,
  unsealed: boolean,
  secrets = false,
): boolean {
  const cell = cellAt(level, x, z)
  if (!cell) return false
  if (cell.floor ?? cell.exit) return true
  if (cell.door?.seal) return unsealed
  if (cell.door?.secret) return secrets
  return Boolean(cell.door)
}

function flood(level: Level, unsealed: boolean, secrets = false): Set<number> {
  const seen = new Set<number>()
  const start = Math.floor(level.playerStart.z) * level.width + Math.floor(level.playerStart.x)
  const queue = [start]
  seen.add(start)

  while (queue.length > 0) {
    const index = queue.pop() as number
    const x = index % level.width
    const z = Math.floor(index / level.width)
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx
      const nz = z + dz
      const ni = nz * level.width + nx
      if (seen.has(ni)) continue
      if (!isWalkableForReachability(level, nx, nz, unsealed, secrets)) continue
      seen.add(ni)
      queue.push(ni)
    }
  }

  return seen
}

/**
 * Flood fill from the player start, over floor, the exit and every door, the
 * way out's seal included once everything it waits for can be reached.
 *
 * This is the check that a map is finishable. Walling the exit off is a
 * one-character mistake in a hand-edited grid and completely invisible until
 * someone plays to the end and finds nothing there.
 *
 * Two passes rather than one, because the seal opens only once the clutches
 * and the boss can be reached: without the second, "reachable" would assume
 * the exit is open before anything is dead.
 */
export function reachableFromStart(level: Level): Set<number> {
  // Every spot a target may be rolled into, so no roll can seal itself in.
  const targets = level.entities
    .filter((e) => e.type === level.boss || e.type in NESTS)
    .flatMap((e) => [e, ...(e.or ?? [])])
  const before = flood(level, false)
  const at = (spot: { x: number; z: number }) =>
    Math.floor(spot.z) * level.width + Math.floor(spot.x)
  return targets.every((spot) => before.has(at(spot))) ? flood(level, true) : before
}

/**
 * Exit cells with no solid neighbour to mount a sign on.
 *
 * The way out is signed on a wall beside it. An exit standing in open floor has
 * nowhere to hang one, which is a level-authoring mistake rather than a
 * rendering one, so it is caught here.
 */
export function unmarkableExits(level: Level): Cell[] {
  return level.cells
    .filter((c) => c.exit)
    .filter((c) =>
      [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].every(([dx, dz]) => !isSolid(level, c.x + dx, c.z + dz)),
    )
}

/** Cells the player can never get to. An empty result is the healthy case. */
export function unreachableWalkableCells(level: Level): Cell[] {
  // The floor behind a hidden wall counts as reached, though no way out may lie through one.
  const seen = reachableFromStart(level)
  if (level.plan?.secret) for (const i of flood(level, true, true)) seen.add(i)
  return level.cells.filter(
    (c) => (c.floor ?? c.exit ?? c.door) && !seen.has(c.z * level.width + c.x),
  )
}
