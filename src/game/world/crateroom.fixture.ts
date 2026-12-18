import { parseLevel, type Level } from './level.ts'
import type { Spot } from './types.ts'

/**
 * A room of `width` by `depth` open cells with a wall round them, cells 4 world units across like
 * every level's, and a crate in the grid cell `chest`. The crate is the plan's, as on a generated
 * floor; the room has no doors and nobody in it.
 */
export function crateRoom(width: number, depth: number, chest: Spot): Level {
  const wall = '#'.repeat(width + 2)
  const grid = [wall, ...Array<string>(depth).fill(`#${'.'.repeat(width)}#`), wall]
  const cells: number[] = []
  for (let z = 1; z <= depth; z++) for (let x = 1; x <= width; x++) cells.push(z * (width + 2) + x)
  return parseLevel({
    id: 'crate-room',
    name: 'Crate room',
    music: 'none',
    cellSize: 4,
    wallHeight: 4,
    floorTex: 'damp',
    ceilingTex: 'concrete',
    fog: 0,
    legend: { '#': { wall: 'brick' }, '.': { floor: true } },
    grid,
    entities: [{ type: 'player', x: 1.5, z: 1.5 }],
    par: 0,
    plan: {
      rooms: [
        {
          id: 0,
          role: 'start',
          onPath: true,
          hops: 0,
          cells,
          doors: [],
          first: [],
          second: [],
          drains: [],
          chest,
          reward: 'ammo',
        },
      ],
      doors: [],
      start: 0,
      exit: 0,
      seal: { x: 0, z: 0 },
      weapons: [],
    },
  })
}
