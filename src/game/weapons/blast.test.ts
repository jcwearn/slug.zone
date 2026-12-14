import { describe, expect, it } from 'vitest'
import { blastDamage, explode, landBlocks, type Blast } from './blast.ts'
import { Droplets } from './droplets.ts'
import { WEAPONS } from './definitions.ts'
import { ENEMIES } from '../enemies/definitions.ts'
import { spawnEnemy, type Enemy } from '../enemies/enemy.ts'
import { EYE_HEIGHT } from '../player/controller.ts'
import { parseLevel } from '../world/level.ts'
import { worldSpace } from '../world/space.ts'
import { mulberry32 } from '../engine/math.ts'
import e1m1 from '../world/levels/e1m1.ts'

/**
 * The approved gunplay plan: the Salt Lick lobs one block that explodes on
 * contact for 110 damage at the centre, falling to 0 at 2.5 cells. The blast
 * hurts the player with the same falloff, plating is judged from where the
 * block came down, and one blast is one hit.
 */

const lick = WEAPONS.saltlick
const STEP = 1 / 60

/** An open hall with one pillar at (15, 5). */
const hall = parseLevel({
  ...e1m1,
  ambushes: [],
  grid: Array.from({ length: 21 }, (_, z) => {
    if (z === 0 || z === 20) return '#'.repeat(21)
    const row = `#${'.'.repeat(19)}#`
    return z === 5 ? `${row.slice(0, 15)}#${row.slice(16)}` : row
  }),
  entities: [{ type: 'player', x: 10.5, z: 16.5 }],
})

/** The facing of a creature looking toward +z. */
const SOUTH = Math.PI

/** Throw one block up the hall from (10.5, 16.5) and follow it until it goes off. */
function toss(pitch: number, enemies: Enemy[], radius = 0.35): Blast {
  const blocks = new Droplets()
  const shooter = {
    x: 10.5,
    z: 16.5,
    yaw: 0,
    pitch,
    eyeY: worldSpace(hall).eyeY(EYE_HEIGHT),
  }
  blocks.lob(lick, shooter, hall, [], 0.25)
  for (let tick = 0; tick < 240; tick++) {
    const thrower = { x: 10.5, z: 16.5, radius }
    const [blast] = landBlocks(blocks, lick, hall, STEP, enemies, thrower, mulberry32(1))
    if (blast) return blast
  }
  throw new Error('the block never landed')
}

describe('a salt lick blast', () => {
  it.each([
    [0, 110],
    [1.25, 55],
    [2, 22],
    [2.5, 0],
    [4, 0],
  ])('does a body %f cells away %i damage', (distance, damage) => {
    expect(blastDamage(lick, hall, 4, 10, 4 + distance, 10, 0)).toBeCloseTo(damage, 6)
  })

  it('is measured to the edge of the body', () => {
    expect(blastDamage(lick, hall, 4, 10, 4.5, 10, 0.5)).toBe(110)
    expect(blastDamage(lick, hall, 4, 10, 5.75, 10, 0.5)).toBeCloseTo(55, 6)
  })

  it('does not reach through a wall', () => {
    expect(blastDamage(lick, hall, 14.8, 5.5, 16.2, 5.5, 0)).toBe(0)
  })

  it.each([
    ['in front of', 10.7, 535.8],
    ['behind', 9.3, 450],
  ])('landing %s the Matriarch leaves her %f health', (_side, z, left) => {
    const matriarch = spawnEnemy('matriarch', 10, 10)
    matriarch.facing = SOUTH
    explode(lick, hall, 10, z, [matriarch], mulberry32(1))
    expect(matriarch.mind.hp).toBeCloseTo(left, 6)
  })

  it('gibs every creature but the Matriarch', () => {
    const gibbed = Object.keys(ENEMIES).filter((id) => {
      const enemy = spawnEnemy(id, 10, 10)
      enemy.facing = SOUTH
      // On its back edge, so plating does not come into it.
      explode(lick, hall, 10, 10 - enemy.def.radius, [enemy], mulberry32(1))
      return enemy.mind.gibbed
    })
    expect(gibbed).toEqual(Object.keys(ENEMIES).filter((id) => id !== 'matriarch'))
  })
})

describe('a lobbed block', () => {
  it('comes down on the floor under the crosshair', () => {
    // The eye is 2.2 units up and a cell is 4, so a pitch of atan(2.2 / 16)
    // looks at the floor four cells ahead.
    const { at } = toss(-Math.atan(2.2 / 16), [])
    expect(at.x / 4).toBeCloseTo(10.5, 1)
    expect(at.z / 4).toBeCloseTo(12.5, 1)
    expect(at.y).toBeCloseTo(0, 6)
  })

  it('goes off against the near side of a wall', () => {
    // Level, up the hall: the far wall's face is at z = 1.
    const { at } = toss(0, [])
    expect(at.z / 4).toBeGreaterThanOrEqual(1)
    expect(at.z / 4).toBeLessThan(1.5)
  })

  it('goes off against a creature in its way and hurts it', () => {
    const matriarch = spawnEnemy('matriarch', 10.5, 12.5)
    const { at } = toss(-0.02, [matriarch])
    expect(at.z / 4).toBeCloseTo(13.2, 1)
    expect(matriarch.mind.hp).toBeLessThan(560)
  })

  it('hurts the thrower it lands beside, by the same falloff', () => {
    // Straight down at the floor a cell ahead: 1 cell, less the body's 0.35,
    // is 0.65 of the 2.5 cells.
    const { self } = toss(-Math.atan(2.2 / 4), [])
    expect(self).toBeCloseTo(110 * (1 - 0.65 / 2.5), 0)
  })

  it('leaves a distant thrower alone', () => {
    expect(toss(-Math.atan(2.2 / 16), []).self).toBe(0)
  })
})
