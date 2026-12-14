import { NESTS } from '../enemies/definitions.ts'
import { hasLineOfSight } from '../engine/collision.ts'
import type { Level } from './level.ts'

/**
 * How a level is walked, measured on the grid: the fastest way to finish it and
 * the parts that lead nowhere. The level rules in `rules.test.ts` are stated in
 * these terms; nothing in the game imports this.
 */

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]

/** How near a clutch a player has to be, in cells, to salt it in passing. */
export const SHOT_REACH = 8

export function walkable(level: Level, index: number): boolean {
  const cell = level.cells[index]
  return Boolean(cell.floor ?? cell.exit ?? cell.door)
}

export function cellIndex(level: Level, at: { x: number; z: number }): number {
  return Math.floor(at.z) * level.width + Math.floor(at.x)
}

function neighbours(level: Level, index: number): number[] {
  const x = index % level.width
  const z = Math.floor(index / level.width)
  return DIRS.flatMap(([dx, dz]) => {
    const nx = x + dx
    const nz = z + dz
    if (nx < 0 || nz < 0 || nx >= level.width || nz >= level.height) return []
    return [nz * level.width + nx]
  })
}

/** Steps to every cell from the nearest of `from`, -1 where there is no way. */
export function stepsFrom(level: Level, from: Iterable<number>, without = -1): Int32Array {
  const steps = new Int32Array(level.cells.length).fill(-1)
  const queue: number[] = []
  for (const cell of from) {
    steps[cell] = 0
    queue.push(cell)
  }
  for (let head = 0; head < queue.length; head++) {
    for (const next of neighbours(level, queue[head])) {
      if (next === without || steps[next] >= 0 || !walkable(level, next)) continue
      steps[next] = steps[queue[head]] + 1
      queue.push(next)
    }
  }
  return steps
}

const keyColour = (item?: string) => /^(red|blue|yellow)key$/.exec(item ?? '')?.[1]

/**
 * The shortest walk from the start to the exit for someone who only does what
 * the exit demands: takes the cards the doors want and gets a shot at every
 * clutch (a clear line within `SHOT_REACH`). Null if there is no such walk.
 */
export function fastestFinish(level: Level): number[] | null {
  const colours = ['red', 'blue', 'yellow']
  const keyAt = new Map<number, number>()
  for (const e of level.entities) {
    const colour = keyColour(e.item)
    if (colour) keyAt.set(cellIndex(level, e), 1 << colours.indexOf(colour))
  }
  const nests = level.entities.filter((e) => e.type in NESTS)
  const shotFrom = level.cells.map((cell) =>
    nests.reduce((mask, nest, i) => {
      const x = cell.x + 0.5
      const z = cell.z + 0.5
      const near = Math.hypot(nest.x - x, nest.z - z) <= SHOT_REACH
      return near && hasLineOfSight(level, x, z, nest.x, nest.z) ? mask | (1 << i) : mask
    }, 0),
  )
  const all = (1 << nests.length) - 1
  // Lines of sight are read with every door shut, which only ever lengthens
  // the walk a clutch behind one needs.
  const state = (cell: number, keys: number, shot: number) => (cell * 8 + keys) * (all + 1) + shot
  const start = cellIndex(level, level.playerStart)
  const first = state(start, 0, shotFrom[start])
  const previous = new Map<number, number>([[first, -1]])
  const queue = [{ cell: start, keys: 0, shot: shotFrom[start], id: first }]
  for (let head = 0; head < queue.length; head++) {
    const { cell, keys, shot, id } = queue[head]
    if (level.cells[cell].exit && shot === all) {
      const path: number[] = []
      for (let at = id; at !== -1; at = previous.get(at)!) {
        path.push(Math.floor(at / (all + 1) / 8))
      }
      return path.reverse()
    }
    for (const next of neighbours(level, cell)) {
      if (!walkable(level, next)) continue
      const door = level.cells[next].door
      if (door?.seal && shot !== all) continue
      if (door?.key && !(keys & (1 << colours.indexOf(door.key)))) continue
      const to = { cell: next, keys: keys | (keyAt.get(next) ?? 0), shot: shot | shotFrom[next] }
      const nextId = state(to.cell, to.keys, to.shot)
      if (previous.has(nextId)) continue
      previous.set(nextId, id)
      queue.push({ ...to, id: nextId })
    }
  }
  return null
}

export interface DeadEnd {
  /** The one cell that joins it to the rest. */
  cut: number
  /** Everything behind that cell, and the cell. */
  cells: Set<number>
}

/**
 * Every region joined to the start by a single cell, with all doors open, that
 * does not lead to the exit. Largest first; a region inside another is kept,
 * since an empty branch off a useful wing is still a dead end.
 */
export function deadEnds(level: Level): DeadEnd[] {
  const floor = level.cells.map((_, i) => i).filter((i) => walkable(level, i))
  const start = cellIndex(level, level.playerStart)
  const exits = floor.filter((i) => level.cells[i].exit)
  const reached = stepsFrom(level, [start])
  const found: DeadEnd[] = []
  for (const cut of floor) {
    if (reached[cut] < 0 || cut === start || exits.includes(cut)) continue
    const past = stepsFrom(level, [start], cut)
    const onward = stepsFrom(level, exits, cut)
    const behind = floor.filter((c) => c !== cut && reached[c] >= 0 && past[c] < 0 && onward[c] < 0)
    if (behind.length > 0) found.push({ cut, cells: new Set([cut, ...behind]) })
  }
  return found.sort((a, b) => b.cells.size - a.cells.size)
}
