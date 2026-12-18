import { describe, expect, it } from 'vitest'
import { parseLevel, cellAt, type Level } from './level.ts'
import {
  bakeLight,
  LAMP_REACH,
  lampLightAt,
  LIT_MIN,
  placeLamps,
  placeWallLamps,
  TEXELS_PER_CELL,
  type Lamp,
} from './lightgrid.ts'
import * as today from './lightgrid.before.fixture.ts'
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
 * without costing level load more than a quarter more.
 */
describe.each([0, 1, 2, 3, 4])('ceiling lamps on level %i', (index) => {
  const floors = Array.from({ length: 40 }, (_, i) =>
    parseLevel(levelFor(createRun(1, i + 1), index)),
  )

  /** Lamp light at the middle of a floor square, before the lamp's colour: what `LIT_MIN` is about. */
  function litShare(level: Level): { floor: number; dark: number } {
    const grid = bakeLight(level, placeLamps(level))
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
      if (Math.max(grid.data[at], grid.data[at + 1], grid.data[at + 2]) / full < LIT_MIN) dark++
    }
    return { floor, dark }
  }

  it('leave at most 2% of floor squares with no lamp light, which the wall lamps alone leave over 20% of', () => {
    let floor = 0
    let dark = 0
    let before = 0
    for (const level of floors) {
      const share = litShare(level)
      floor += share.floor
      dark += share.dark
      const wall = bakeLight(level, placeWallLamps(level))
      const m = moodOf(level.id).lamp
      const full = (Math.max((m >> 16) & 255, (m >> 8) & 255, m & 255) / 255) * 127
      for (const c of level.cells) {
        if (!c.floor) continue
        const at = ((c.z * 8 + 4) * wall.width + c.x * 8 + 4) * 4
        if (Math.max(wall.data[at], wall.data[at + 1], wall.data[at + 2]) / full < LIT_MIN) before++
      }
    }
    expect(dark / floor).toBeLessThanOrEqual(0.02)
    // Without the ceiling lamps the same floors are mostly dark, or the test measures nothing.
    expect(before / floor).toBeGreaterThan(0.2)
  }, 120_000)

  it('hang from a room, never on the hidden room, and light the hidden wall no better', () => {
    for (const level of floors.slice(0, 20)) {
      const withCeiling = placeLamps(level)
      const wallOnly = placeWallLamps(level)
      const overhead = withCeiling.filter((l) => l.overhead)
      expect(withCeiling.length).toBe(wallOnly.length + overhead.length)
      for (const l of overhead) {
        expect(cellAt(level, l.cellX, l.cellZ)?.floor).toBe(true)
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

  it('are placed and baked within 1.25 times the time the floor took before them', () => {
    // Best of three, so a pause in the runner does not read as the lamps' cost.
    const time = (load: (l: Level) => void) =>
      Math.min(
        ...[0, 1, 2].map(() => {
          const start = performance.now()
          for (const level of floors.slice(0, 5)) load(level)
          return performance.now() - start
        }),
      )
    const now = time((l) => bakeLight(l, placeLamps(l)))
    const before = time((l) => today.bakeLight(l, today.placeLamps(l)))
    expect(now).toBeLessThanOrEqual(before * 1.25)
  }, 120_000)

  it('keep every wall lamp where it was, and bake them as they were', () => {
    for (const level of floors.slice(0, 5)) {
      expect(placeWallLamps(level)).toEqual(today.placeLamps(level))
      // Level one's mood keeps the colour the lamps had.
      if (level.id !== 'e1m1') continue
      const grid = bakeLight(level, placeWallLamps(level))
      expect(
        Buffer.from(grid.data).equals(
          Buffer.from(today.bakeLight(level, today.placeLamps(level)).data),
        ),
      ).toBe(true)
    }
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
    // Off the map it holds the edge texel rather than reading past the grid.
    expect(lampLightAt(grid.data, grid.width, -5, -5)).toEqual(
      lampLightAt(grid.data, grid.width, 0, 0),
    )
  })
})
