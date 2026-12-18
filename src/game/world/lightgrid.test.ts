import { describe, expect, it } from 'vitest'
import { parseLevel, cellAt, type Level } from './level.ts'
import {
  bakeLight,
  LAMP_REACH,
  lampLightAt,
  placeLamps,
  placeWallLamps,
  TEXELS_PER_CELL,
  type Lamp,
} from './lightgrid.ts'
import { moodOf } from './mood.ts'
import { createRun } from '../run.ts'
import { levelFor } from './episode.ts'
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
  const lamps = placeWallLamps(level)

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

/**
 * SLZ-100, the light part: ceiling lamps hang in each room so that at most 2% of the floor
 * squares of 40 floors of a level have no lamp light, without lighting the hidden wall's clue and
 * while level load stays under an absolute ceiling of 300 ms a floor.
 */
describe.each([0, 1, 2, 3, 4])('ceiling lamps on level %i', (index) => {
  const floors = Array.from({ length: 40 }, (_, i) =>
    parseLevel(levelFor(createRun(1, i + 1), index)),
  )

  /**
   * A floor square has no lamp light when what reaches its middle is under this share of one lamp
   * at full strength: the plan's measure, 12 of 127 in the grid, which the wall lamps alone leave at 29 to 34% of floor squares.
   */
  const UNLIT_BELOW = 0.095
  const WALL_ONLY_UNLIT_OVER = 0.25

  /** Floor squares and how many have no lamp light, with `lamps` hung. */
  function litShare(level: Level, lamps: Lamp[]): { floor: number; dark: number } {
    const grid = bakeLight(level, lamps, false)
    const m = moodOf(level.id).lamp
    const full = (Math.max((m >> 16) & 255, (m >> 8) & 255, m & 255) / 255) * 127
    let floor = 0
    let dark = 0
    for (const c of level.cells) {
      if (!c.floor) continue
      floor++
      const at =
        ((c.z * TEXELS_PER_CELL + TEXELS_PER_CELL / 2) * grid.width +
          c.x * TEXELS_PER_CELL +
          TEXELS_PER_CELL / 2) *
        4
      if (Math.max(grid.data[at], grid.data[at + 1], grid.data[at + 2]) / full < UNLIT_BELOW) dark++
    }
    return { floor, dark }
  }

  it('leave at most 2% of floor squares with no lamp light, which the wall lamps alone leave over 20% of', () => {
    let floor = 0
    let dark = 0
    let before = 0
    for (const level of floors) {
      const share = litShare(level, placeLamps(level))
      floor += share.floor
      dark += share.dark
      before += litShare(level, placeWallLamps(level)).dark
    }
    expect(dark / floor).toBeLessThanOrEqual(0.02)
    // Without the ceiling lamps the same floors are mostly dark, or the test measures nothing.
    expect(before / floor).toBeGreaterThan(WALL_ONLY_UNLIT_OVER)
  }, 120_000)

  it('hang from a room, never on the hidden room, and light the hidden wall no better', () => {
    for (const level of floors.slice(0, 20)) {
      const withCeiling = placeLamps(level)
      const wallOnly = placeWallLamps(level)
      const overhead = withCeiling.filter((l) => l.overhead)
      expect(withCeiling.length).toBe(wallOnly.length + overhead.length)
      for (const l of overhead) {
        expect(cellAt(level, l.cellX, l.cellZ)?.floor).toBe(true)
        const cellIndex = l.cellZ * level.width + l.cellX
        const room = level.plan!.rooms.find((r) => r.cells.includes(cellIndex))
        expect(
          room,
          `${level.id} lamp at ${l.cellX},${l.cellZ} hangs in a planned room`,
        ).toBeDefined()
        expect(room!.role).not.toBe('secret')
        expect(l.x).toBe(l.cellX + 0.5)
        expect(l.z).toBe(l.cellZ + 0.5)
      }
      const secret = level.plan?.secret
      if (!secret) continue
      // The sample a wall face reads: half a cell out into the room it faces.
      const facing = { x: secret.x + 0.5 - secret.dx * 1.0, z: secret.z + 0.5 - secret.dz * 1.0 }
      const near = (lamps: Lamp[]) => bakeLight(level, lamps)
      const a = near(withCeiling)
      const b = near(wallOnly)
      for (let k = -2; k <= 2; k++) {
        const x = facing.x + secret.dz * k * 0.25
        const z = facing.z + secret.dx * k * 0.25
        const i = Math.floor(x * TEXELS_PER_CELL)
        const j = Math.floor(z * TEXELS_PER_CELL)
        const at = (j * a.width + i) * 4
        expect([a.data[at], a.data[at + 1], a.data[at + 2]], `${level.id} ${x},${z}`).toEqual([
          b.data[at],
          b.data[at + 1],
          b.data[at + 2],
        ])
      }
    }
  }, 120_000)

  it('are placed and baked within 300 ms a floor', () => {
    // Best of three, so a pause in the runner does not read as the lamps' cost.
    const best = Math.min(
      ...[0, 1, 2].map(() => {
        const start = performance.now()
        for (const level of floors.slice(0, 5)) bakeLight(level, placeLamps(level))
        return (performance.now() - start) / 5
      }),
    )
    expect(best).toBeLessThan(300)
  }, 120_000)
})

describe('lampLightAt', () => {
  it('reads each channel of the texel under a point, in units of one lamp', () => {
    const level = parseLevel(twoRooms)
    const grid = bakeLight(level, [{ cellX: 3, cellZ: 2, dx: 1, dz: 0, x: 3.85, z: 2.5 }])
    const [r, g, b] = lampLightAt(grid.data, grid.width, 3.5, 2.5)
    const at = (2 * TEXELS_PER_CELL + 4) * grid.width * 4 + (3 * TEXELS_PER_CELL + 4) * 4
    expect(r).toBeCloseTo(grid.data[at] / 127)
    expect(g).toBeCloseTo(grid.data[at + 1] / 127)
    expect(b).toBeCloseTo(grid.data[at + 2] / 127)
    expect(r).toBeGreaterThan(0)
    // A texel of 127 is one lamp, 254 is two, and the second texel reads its own.
    const known = new Uint8Array(2 * 1 * 4)
    known.set([127, 254, 0, 255, 0, 0, 0, 255])
    expect(lampLightAt(known, 2, 0.1, 0.5)).toEqual([1, 2, 0])
    expect(lampLightAt(known, 2, 0.2, 0.5)).toEqual([0, 0, 0])
    // Off the map it holds the edge texel rather than reading past the grid.
    expect(lampLightAt(grid.data, grid.width, -5, -5)).toEqual(
      lampLightAt(grid.data, grid.width, 0, 0),
    )
  })
})

/**
 * SLZ-100, the vats part: a tank of brine spills green on the floor in front of it, and neither a
 * tank nor a rack carries a lamp.
 */
describe('tanks of brine', () => {
  const source: LevelSource = {
    ...twoRooms,
    id: 'e1m3',
    legend: { '#': { wall: 'brick' }, T: { wall: 'slime' }, '.': { floor: true } },
    grid: ['#########', '#...T...#', '#...T...#', '#...T...#', '#########'],
  }
  const level = parseLevel(source)

  it('spills green in front of the tank and nowhere behind it', () => {
    const grid = bakeLight(level, [])
    const at = (x: number, z: number) => {
      const i = (Math.floor(z * TEXELS_PER_CELL) * grid.width + Math.floor(x * TEXELS_PER_CELL)) * 4
      return [grid.data[i], grid.data[i + 1], grid.data[i + 2]]
    }
    const [r, g, b] = at(3.8, 2.5)
    expect(g).toBeGreaterThan(20)
    expect(g).toBeGreaterThan(r * 2)
    expect(g).toBeGreaterThan(b * 10)
    // Farther along the floor it fades, and the far side of the room is lit as much by it as by anything.
    expect(at(1.5, 2.5)[1]).toBeLessThan(g / 4)
  })

  it('hangs no wall lamp on a tank, and leaves the other walls their lamps', () => {
    const onTank = placeWallLamps(level).filter(
      (l) => cellAt(level, l.cellX + l.dx, l.cellZ + l.dz)?.wall === 'slime',
    )
    expect(onTank).toEqual([])
    expect(placeWallLamps(level).length).toBeGreaterThan(0)
  })
})
