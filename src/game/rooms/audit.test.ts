import { describe, expect, it } from 'vitest'
import { strips } from '../engine/collision.ts'
import { createSim } from '../sim/world.ts'
import { parseLevel } from '../world/level.ts'
import { overlapsHall } from './audit.ts'
import { generateLevel } from './generate.ts'

/**
 * The hallway audit counts a body inside a shut door or bars and nothing else: seed 39 of the
 * mash audit brushed a wall corner beside a doorway by 1.6 cm and was wrongly counted.
 */
describe('the hallway audit overlap check', () => {
  const level = createSim(parseLevel(generateLevel(0, 39).source), 39).level
  const hall = level.cells.find((c) => c.hall && c.hall.dx !== 0)!

  it('counts a body standing in shut bars', () => {
    hall.gateShut = true
    const [x0, z0, x1, z1] = strips(hall)[0]
    expect(overlapsHall(level, hall.x + (x0 + x1) / 2, hall.z + (z0 + z1) / 2)).toBe(true)
  })

  it('does not count the same spot once the bars are up', () => {
    hall.gateShut = false
    hall.leafShut = false
    expect(overlapsHall(level, hall.x + 0.04, hall.z + 0.5)).toBe(false)
  })

  it('does not count a body brushing the wall beside the doorway by a hair', () => {
    // 0.27 from the wall's edge: inside the body's 0.28 radius, far from the door and the bars.
    expect(overlapsHall(level, hall.x + 0.5, hall.z + 0.27)).toBe(false)
  })
})
