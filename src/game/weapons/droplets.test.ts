import { describe, expect, it } from 'vitest'
import { Droplets, type DropletOutcome } from './droplets.ts'
import { WEAPONS } from './definitions.ts'
import { enemyCylinder, spawnEnemy, type Enemy } from '../enemies/enemy.ts'
import type { HitCandidate } from '../enemies/hitscan.ts'
import { EYE_HEIGHT } from '../player/controller.ts'
import { parseLevel } from '../world/level.ts'
import { worldSpace } from '../world/space.ts'
import e1m1 from '../world/levels/e1m1.ts'

/**
 * The approved gunplay plan: the Ice Melter fires real droplets that arc and
 * reach about 6 cells.
 */

const STEP = 1 / 60
const hall = parseLevel({
  ...e1m1,
  ambushes: [],
  grid: ['#'.repeat(21), ...Array<string>(19).fill(`#${'.'.repeat(19)}#`), '#'.repeat(21)],
  entities: [{ type: 'player', x: 10.5, z: 16.5 }],
})
const s = hall.cellSize
const PX = 10.5
const PZ = 16.5
/** Facing -z, up the hall, and level. */
const shooter = { x: PX, z: PZ, yaw: 0, pitch: 0, eyeY: worldSpace(hall).eyeY(EYE_HEIGHT) }

const targetsOf = (enemies: Enemy[]): HitCandidate<Enemy>[] =>
  enemies.map((target) => ({ target, cylinder: enemyCylinder(target, s, hall.wallHeight) }))

/** Fire one droplet and follow it until it lands. */
function fly(
  enemies: Enemy[],
  from = shooter,
  level = hall,
): { outcome: DropletOutcome<Enemy> | null; heights: number[]; lastZ: number } {
  const droplets = new Droplets()
  droplets.launch(WEAPONS.icemelter, from, 0, s, targetsOf(enemies), 0.25)
  const heights: number[] = []
  let lastZ = from.z * level.cellSize
  for (let tick = 0; tick < 120; tick++) {
    const [outcome] = droplets.step(level, STEP, targetsOf(enemies))
    if (outcome) return { outcome, heights, lastZ: outcome.z }
    const flying = droplets.items.find((d) => d.active)
    if (!flying) break
    heights.push(flying.y)
    lastZ = flying.z
  }
  return { outcome: null, heights, lastZ }
}

describe('a droplet of brine', () => {
  it('takes time to get there', () => {
    const grub = spawnEnemy('grub', PX, PZ - 5)
    expect(fly([grub]).heights.length).toBeGreaterThan(20)
  })

  it('falls on the way, and lands about 6 cells out when nothing is there', () => {
    const { heights, lastZ } = fly([])
    expect(heights[heights.length - 1]).toBeLessThan(heights[0] - 1)
    const travelled = PZ - lastZ / s
    expect(travelled).toBeGreaterThan(5)
    expect(travelled).toBeLessThan(6.5)
  })

  // Fired level the floor ends the flight, so only a raised shot shows that
  // the reach itself is limited.
  it('gives out about 6 cells out when aimed a little high', () => {
    const { outcome, lastZ } = fly([], { ...shooter, pitch: 0.1 })
    expect(outcome).toBeNull()
    expect(PZ - lastZ / s).toBeGreaterThan(5)
    expect(PZ - lastZ / s).toBeLessThan(6.5)
  })

  // A Grub stands well under the eye, so this only lands if the lob allows for
  // the fall.
  it.each([2, 4, 5.5])('is lobbed onto a Grub %f cells off', (distance) => {
    const grub = spawnEnemy('grub', PX, PZ - distance)
    expect(fly([grub]).outcome).toMatchObject({ kind: 'hit', target: grub, damage: 1 })
  })

  it('does not reach a Grub 8 cells off', () => {
    const grub = spawnEnemy('grub', PX, PZ - 8)
    expect(fly([grub]).outcome?.kind).not.toBe('hit')
  })

  it('hits something standing right against the player', () => {
    const bloat = spawnEnemy('slimebloat', PX, PZ - 0.4)
    expect(fly([bloat]).outcome).toMatchObject({ kind: 'hit', target: bloat })
  })

  it('splashes on a wall rather than reaching what is behind it', () => {
    const walled = parseLevel({
      ...e1m1,
      ambushes: [],
      grid: [
        '#'.repeat(21),
        ...Array.from({ length: 19 }, (_, row) =>
          row + 1 === 14 ? '#'.repeat(21) : `#${'.'.repeat(19)}#`,
        ),
        '#'.repeat(21),
      ],
      entities: [{ type: 'player', x: PX, z: PZ }],
    })
    const grub = spawnEnemy('grub', PX, 12.5)
    const { outcome } = fly([grub], shooter, walled)
    expect(outcome?.kind).toBe('splash')
  })
})
