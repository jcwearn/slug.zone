import { describe, expect, it } from 'vitest'
import { DRUM_COLOURS, DRUM_SIZE, drumPosition, fittingGeometries, placeDecor } from './decor.ts'
import { PALETTE } from '../data/palette.ts'
import { LEVELS } from './levels/index.ts'
import { ENEMIES, NESTS } from '../enemies/definitions.ts'
import { placeLamps } from './lightgrid.ts'
import { parseLevel, cellAt } from './level.ts'
import { PLAYER_RADIUS } from '../engine/collision.ts'
import { generateLevel } from '../rooms/generate.ts'
import { FLOORS } from './floors.fixture.ts'

/**
 * SLZ-5, the approved art plan: nothing collides with a prop. A drum the
 * player could stand in the middle of would show that up, so each one stays
 * tucked into a corner that a body cannot get further into.
 */
describe.each(FLOORS)('drums on $id', (source) => {
  const level = parseLevel(source)
  const { drums } = placeDecor(level, placeLamps(level))
  const s = level.cellSize

  it('sit in a corner, inside the reach of a body stopped by both walls', () => {
    for (const drum of drums) {
      expect(cellAt(level, drum.x + drum.dx, drum.z)?.wall).toBeDefined()
      expect(cellAt(level, drum.x, drum.z + drum.dz)?.wall).toBeDefined()
      const at = drumPosition(drum, s)
      const wallX = (drum.x + (drum.dx > 0 ? 1 : 0)) * s
      const wallZ = (drum.z + (drum.dz > 0 ? 1 : 0)) * s
      expect(Math.abs(at.x - wallX) + DRUM_SIZE / 2).toBeLessThanOrEqual(PLAYER_RADIUS * s)
      expect(Math.abs(at.z - wallZ) + DRUM_SIZE / 2).toBeLessThanOrEqual(PLAYER_RADIUS * s)
    }
  })
})

/** The plan for the swap: a drum in every fight or exit room, and none in the start, hidden or nest room. */
describe.each(LEVELS.map((_, i) => i))('drums on generated level %i', (index) => {
  it('stand in every fight room and no start, hidden or nest room, over 1000 floors', () => {
    for (let seed = 1; seed <= 1000; seed++) {
      const level = parseLevel(generateLevel(index, seed).source)
      const { drums } = placeDecor(level, placeLamps(level))
      for (const room of level.plan!.rooms) {
        const cells = new Set(room.cells)
        const inRoom = drums.filter((d) => cells.has(d.z * level.width + d.x))
        const nest = room.role === 'exit' && level.boss !== null
        const label = `seed ${seed} room ${room.id} ${room.role}`
        if (room.role === 'fight') expect(inRoom.length, label).toBe(1)
        // A small exit room can have no corner clear of its doors and creatures.
        else if (room.role === 'exit' && !nest) expect(inRoom.length, label).toBeLessThanOrEqual(1)
        else expect(inRoom.length, label).toBe(0)
      }
    }
  }, 60_000)
})

describe('a drum is painted in palette colours', () => {
  it('uses only palette entries', () => {
    const inPalette = new Set(PALETTE)
    for (const [part, colour] of Object.entries(DRUM_COLOURS)) {
      expect(inPalette.has(colour), part).toBe(true)
    }
  })
})

describe('drains on a generated floor', () => {
  it('are the planned ones, which a room holds only with a second wave, and no others', () => {
    for (const seed of [3, 7, 11]) {
      const level = parseLevel(generateLevel(0, seed).source)
      const planned = level.plan!.rooms.flatMap((r) => r.drains.map((d) => `${d.x},${d.z}`))
      const drawn = placeDecor(level, placeLamps(level)).drains.map((d) => `${d.x},${d.z}`)
      expect(drawn.sort(), `seed ${seed}`).toEqual(planned.sort())
    }
  })
})

/**
 * SLZ-100, the light part: ceiling hangings go above every creature, so a fitting never passes
 * through the Matriarch while she stands, who is drawn 0.92 of a room's height; her poses stretch
 * her past that, which the proof's pictures show rather than this test.
 */
describe('ceiling lamp fittings', () => {
  const level = parseLevel(FLOORS[4])
  const lamps = placeLamps(level)

  it('have a lowest point above the head of the tallest creature', () => {
    expect(lamps.some((l) => l.overhead)).toBe(true)
    const tallest = Math.max(
      ...[...Object.values(ENEMIES), ...Object.values(NESTS)].map((d) => d.height),
    )
    const lowest = Math.min(
      ...Object.values(fittingGeometries(level.wallHeight)).map((g) => {
        g.computeBoundingBox()
        return g.boundingBox!.min.y
      }),
    )
    expect(lowest).toBeGreaterThan(tallest * level.wallHeight)
  })
})
