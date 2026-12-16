import { NESTS } from '../enemies/definitions.ts'
import type { AmbushSpec, CellSpec, EntitySpec, FloorPlan, LevelSource } from './types.ts'

export interface Cell extends CellSpec {
  x: number
  z: number
  /**
   * Runtime state, never authored. Set by `world/doors.ts` once a door or
   * secret has risen far enough to walk through.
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
  secretCount: number
  ambushes: AmbushSpec[]
  boss: string | null
  par: number
  /** The rooms of a generated level, or null for a hand-built one. */
  plan: FloorPlan | null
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
  let secretCount = 0

  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const ch = src.grid[z][x]
      const spec = src.legend[ch]
      if (!spec) {
        throw new LevelParseError(
          `${src.id}: unknown legend character ${JSON.stringify(ch)} at ${x},${z}`,
        )
      }
      if (spec.secretWall) secretCount++
      // `door` is copied rather than shared. A shallow spread would hand every
      // door cell in the level the same object, so anything that ever writes
      // to one writes to all of them -- and to the legend the level module
      // exports, which outlives the parse.
      cells.push({ ...spec, door: spec.door ? { ...spec.door } : undefined, x, z })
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
    secretCount,
    ambushes: src.ambushes ?? [],
    boss: src.boss ?? null,
    par: src.par,
    plan: src.plan ?? null,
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
 * Doors and secret walls are solid until `world/doors.ts` marks the cell open.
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
  return Boolean(cell.wall ?? cell.secretWall ?? cell.door ?? cell.void)
}

/**
 * Traversable when working out whether the level can actually be completed.
 *
 * A door is passable only if the player could be holding its key by the time
 * they arrive. `secretWall` is deliberately never passable: a secret must not
 * be load-bearing, because a level that only completes by finding one is a
 * level most players cannot complete at all.
 */
function isWalkableForReachability(
  level: Level,
  x: number,
  z: number,
  keys: ReadonlySet<string>,
  throughSecrets = false,
  unsealed = false,
): boolean {
  const cell = cellAt(level, x, z)
  if (!cell) return false
  if (cell.floor ?? cell.exit) return true
  if (cell.secretWall) return throughSecrets
  if (cell.door?.seal) return unsealed
  if (cell.door) return cell.door.key === null || keys.has(cell.door.key)
  return false
}

function flood(
  level: Level,
  keys: ReadonlySet<string>,
  throughSecrets = false,
  unsealed = false,
): Set<number> {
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
      if (!isWalkableForReachability(level, nx, nz, keys, throughSecrets, unsealed)) continue
      seen.add(ni)
      queue.push(ni)
    }
  }

  return seen
}

/**
 * Flood fill from the player start, over floor, the exit, and every door whose
 * key the player could actually have got hold of by the time they reach it.
 *
 * This is the check that a map is finishable. Walling the exit off is a
 * one-character mistake in a hand-edited grid and completely invisible until
 * someone plays to the end and finds nothing there.
 *
 * A fixed point rather than a single pass, because collecting one key opens
 * doors that expose the next. Without the loop, "reachable" quietly assumes
 * the player already holds every card in the game -- so a red key sealed
 * inside the red vault it opens passes every check here and ships as a level
 * that cannot be finished.
 *
 * It terminates because `keys` only ever grows and there are three of them.
 */
export function reachableFromStart(level: Level): Set<number> {
  return fixedPoint(level, false)
}

/**
 * The same fixed point, but treating secret panels as passable.
 *
 * Used only to tell "stranded by an authoring mistake" apart from "deliberately
 * put behind a secret". `reachableFromStart` must stay secret-IMPASSABLE, or
 * the check that a level is finishable starts assuming the player found every
 * panel in it.
 */
export function reachableThroughSecrets(level: Level): Set<number> {
  return fixedPoint(level, true)
}

function fixedPoint(level: Level, throughSecrets: boolean): Set<number> {
  const keys = new Set<string>()
  // Every spot a target may be rolled into, so no roll can seal itself in.
  const targets = level.entities
    .filter((e) => e.type === level.boss || e.type in NESTS)
    .flatMap((e) => [e, ...(e.or ?? [])])
  let unsealed = false

  for (;;) {
    const seen = flood(level, keys, throughSecrets, unsealed)
    let grew = false

    const at = (spot: { x: number; z: number }) =>
      Math.floor(spot.z) * level.width + Math.floor(spot.x)
    if (!unsealed && targets.every((spot) => seen.has(at(spot)))) {
      unsealed = true
      grew = true
    }

    for (const entity of level.entities) {
      if (entity.type !== 'pickup') continue
      const colour = keyColourOf(entity.item)
      if (!colour || keys.has(colour)) continue
      if (!seen.has(Math.floor(entity.z) * level.width + Math.floor(entity.x))) continue
      keys.add(colour)
      grew = true
    }

    if (!grew) return seen
  }
}

/**
 * Which keycard an item is, if it is one.
 *
 * Kept here, on the item id, rather than reaching for the pickup catalogue:
 * reachability is a property of the level file and should not need the
 * gameplay registry to answer a question about the grid. The naming convention
 * is the contract, and `level.test.ts` holds every shipped item to it.
 */
function keyColourOf(item: string | undefined): string | null {
  if (!item) return null
  for (const colour of ['red', 'blue', 'yellow']) {
    if (item === `${colour}key`) return colour
  }
  return null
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

/**
 * Cells the player can never get to, even having found every secret. An empty
 * result is the healthy case.
 *
 * Measured through secrets on purpose, which is the difference between a room
 * hidden behind a panel and a room sealed by a typo. Against
 * `reachableFromStart` -- which cannot pass a panel -- every cell behind a
 * secret reads as stranded, so a secret could only ever be a shortcut between
 * two places already reachable, and never hide anything. That is not what a
 * secret is for.
 *
 * The invariant this gives up is small: a room walled off by a `secretWall` is
 * no longer reported, but authoring one is deliberate in a way a typo is not,
 * and "%s reaches every secret" still holds that the panel itself can be found.
 * What it must NOT give up is the completability check, which is why that runs
 * on the strict flood.
 */
export function unreachableWalkableCells(level: Level): Cell[] {
  const seen = reachableThroughSecrets(level)
  return level.cells.filter(
    (c) => (c.floor ?? c.exit ?? c.door) && !seen.has(c.z * level.width + c.x),
  )
}
