import { describe, expect, it } from 'vitest'
import { parseLevel, cellAt } from './level.ts'
import { bakeLight, LAMP_REACH, placeLamps, TEXELS_PER_CELL, type Lamp } from './lightgrid.ts'
import type { LevelSource } from './types.ts'
import { FLOORS } from './floors.fixture.ts'

/** SLZ-5, the approved art plan: lamps on wall faces and a baked light grid. */

/** Two 3x3 rooms with a solid wall between them. */
const twoRooms: LevelSource = {
  id: 'two-rooms',
  name: 'Two rooms',
  music: 'none',
  cellSize: 4,
  wallHeight: 4,
  floorTex: 'damp',
  ceilingTex: 'concrete',
  fog: 0.05,
  legend: { '#': { wall: 'brick' }, '.': { floor: true } },
  grid: ['#########', '#...#...#', '#...#...#', '#...#...#', '#########'],
  entities: [{ type: 'player', x: 1.5, z: 1.5 }],
  par: 1000,
}

/** The texel holding a point given in grid units. */
function texel(grid: ReturnType<typeof bakeLight>, x: number, z: number) {
  const i = Math.floor(x * TEXELS_PER_CELL)
  const j = Math.floor(z * TEXELS_PER_CELL)
  const at = (j * grid.width + i) * 4
  return { red: grid.data[at], shade: grid.data[at + 3] }
}

describe('baked light', () => {
  const level = parseLevel(twoRooms)
  // On the east wall of the west room, so the other room is well within reach.
  const lamp: Lamp = { cellX: 3, cellZ: 2, dx: 1, dz: 0, x: 3.85, z: 2.5 }
  const grid = bakeLight(level, [lamp])

  it('lights the room the lamp is in', () => {
    expect(texel(grid, 2.5, 2.5).red).toBeGreaterThan(0)
  })

  it('does not cross a wall', () => {
    expect(5.5 - lamp.x).toBeLessThan(LAMP_REACH)
    let spill = 0
    for (let x = 5; x < 8; x += 1 / TEXELS_PER_CELL) {
      for (let z = 1; z < 4; z += 1 / TEXELS_PER_CELL) spill += texel(grid, x, z).red
    }
    expect(spill).toBe(0)
  })

  it('shades a corner darker than the middle of the room, and darker than a wall', () => {
    const corner = texel(grid, 1.05, 1.05).shade
    const wall = texel(grid, 1.05, 2.5).shade
    const middle = texel(grid, 2.5, 2.5).shade
    expect(corner).toBeLessThan(wall)
    expect(wall).toBeLessThan(middle)
  })
})

describe.each(FLOORS)('lamps on $id', (source) => {
  const level = parseLevel(source)
  const lamps = placeLamps(level)

  it('hang on wall faces, seen from the floor in front', () => {
    expect(lamps.length).toBeGreaterThan(0)
    for (const lamp of lamps) {
      expect(cellAt(level, lamp.cellX, lamp.cellZ)?.floor).toBe(true)
      expect(cellAt(level, lamp.cellX + lamp.dx, lamp.cellZ + lamp.dz)?.wall).toBeDefined()
      // The light itself is in that cell, on the wall's side of its middle.
      expect(Math.floor(lamp.x)).toBe(lamp.cellX)
      expect(Math.floor(lamp.z)).toBe(lamp.cellZ)
      expect(
        lamp.dx * (lamp.x - lamp.cellX - 0.5) + lamp.dz * (lamp.z - lamp.cellZ - 0.5),
      ).toBeGreaterThan(0)
    }
  })
})
