import { describe, expect, it } from 'vitest'
import { CRATE_SIZE, cratePosition, placeDecor } from './decor.ts'
import { placeLamps } from './lightgrid.ts'
import { parseLevel, cellAt } from './level.ts'
import { LEVELS } from './levels/index.ts'
import { PLAYER_RADIUS } from '../engine/collision.ts'
import { generateLevelOne } from '../rooms/generate.ts'

/**
 * SLZ-5, the approved art plan: nothing collides with a prop. A crate the
 * player could stand in the middle of would show that up, so each one stays
 * tucked into a corner that a body cannot get further into.
 */
describe.each(LEVELS)('crates on $id', (source) => {
  const level = parseLevel(source)
  const { crates } = placeDecor(level, placeLamps(level))
  const s = level.cellSize

  it('sit in a corner, inside the reach of a body stopped by both walls', () => {
    for (const crate of crates) {
      expect(cellAt(level, crate.x + crate.dx, crate.z)?.wall).toBeDefined()
      expect(cellAt(level, crate.x, crate.z + crate.dz)?.wall).toBeDefined()
      const at = cratePosition(crate, s)
      const wallX = (crate.x + (crate.dx > 0 ? 1 : 0)) * s
      const wallZ = (crate.z + (crate.dz > 0 ? 1 : 0)) * s
      // The crate's far edge from each wall, against how close a body's middle
      // can come to it.
      expect(Math.abs(at.x - wallX) + CRATE_SIZE / 2).toBeLessThanOrEqual(PLAYER_RADIUS * s)
      expect(Math.abs(at.z - wallZ) + CRATE_SIZE / 2).toBeLessThanOrEqual(PLAYER_RADIUS * s)
    }
  })
})

describe('drains on a generated floor', () => {
  it('are the planned ones, which a room holds only with a second wave, and no others', () => {
    for (const seed of [3, 7, 11]) {
      const level = parseLevel(generateLevelOne(seed).source)
      const planned = level.plan!.rooms.flatMap((r) => r.drains.map((d) => `${d.x},${d.z}`))
      const drawn = placeDecor(level, placeLamps(level)).drains.map((d) => `${d.x},${d.z}`)
      expect(drawn.sort(), `seed ${seed}`).toEqual(planned.sort())
    }
  })
})
