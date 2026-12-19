import { mulberry32 } from '../engine/math.ts'
import { cellAt, type Level } from './level.ts'
import { FOUR_WAYS, placeSeed } from './lightgrid.ts'

/**
 * Where the brine drums stand: one corner of each fight room and each exit room that is not a
 * boss's nest. Kept apart from `decor.ts` because the game's rules read it too, and the scripted
 * players run without anything drawn.
 */

/**
 * A drum's width in world units. No bigger than the player's radius, so a
 * body stopped by the two walls of a corner has hardly begun to overlap it.
 */
export const DRUM_SIZE = 0.85
export const DRUM_HEIGHT = 1.15
/** Gap between a drum and the walls it sits against. */
export const DRUM_GAP = 0.06

/** The cell a drum stands in, and which way its corner lies. */
export interface DrumSite {
  x: number
  z: number
  dx: number
  dz: number
}

export function placeDrums(level: Level): DrumSite[] {
  const drums: DrumSite[] = []
  const occupied = new Set(
    [...level.entities, level.playerStart].map((e) => `${Math.floor(e.x)},${Math.floor(e.z)}`),
  )
  const isWall = (x: number, z: number) => Boolean(cellAt(level, x, z)?.wall)
  const isDoor = (x: number, z: number) => Boolean(cellAt(level, x, z)?.door)

  /** The corner of a cell a prop may stand in: two walls meet, and it is not a corridor or a doorway, nor an entity's cell unless `crowded` allows one. */
  const cornerOf = (x: number, z: number, crowded = false): { dx: number; dz: number } | null => {
    if (!crowded && occupied.has(`${x},${z}`)) return null
    // A doorway is a passage, not a place to stack things.
    if (FOUR_WAYS.some(([dx, dz]) => isDoor(x + dx, z + dz))) return null
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      if (!isWall(x + dx, z) || !isWall(x, z + dz)) continue
      // One cell wide is a corridor, and a drum in it looks like a block.
      if (isWall(x - dx, z) || isWall(x, z - dz)) continue
      return { dx, dz }
    }
    return null
  }

  // The start, the hidden room and the Matriarch's nest stay bare. The pick
  // is by placeSeed, so no random stream moves.
  for (const room of level.plan?.rooms ?? []) {
    if (room.role !== 'fight' && room.role !== 'exit') continue
    if (room.role === 'exit' && level.boss) continue
    const cornersWhere = (crowded: boolean) =>
      room.cells
        .map((i) => ({ x: i % level.width, z: Math.floor(i / level.width) }))
        .flatMap(({ x, z }) => {
          const corner = cornerOf(x, z, crowded)
          return corner ? [{ x, z, ...corner }] : []
        })
    // A room whose only corners have a creature standing in them still has its drum: nothing
    // collides with one, and a room without one reads as a different kind of room.
    let corners = cornersWhere(false)
    if (corners.length === 0) corners = cornersWhere(true)
    if (corners.length === 0) continue
    const pick = Math.floor(mulberry32(placeSeed(level.id, room.id, 5))() * corners.length)
    drums.push(corners[pick])
  }
  return drums
}

/** Where a drum's middle is, in world units. */
export function drumPosition(drum: DrumSite, cellSize: number): { x: number; z: number } {
  const inset = cellSize / 2 - DRUM_SIZE / 2 - DRUM_GAP
  return {
    x: (drum.x + 0.5) * cellSize + drum.dx * inset,
    z: (drum.z + 0.5) * cellSize + drum.dz * inset,
  }
}
