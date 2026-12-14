import { describe, expect, it } from 'vitest'
import { activeDef, damage, step, type Perception } from './fsm.ts'
import {
  armourScale,
  brineEnemy,
  burstChain,
  burstDamage,
  enemyCylinder,
  hitEnemy,
  spawnEnemy,
  updateEnemy,
  type Enemy,
} from './enemy.ts'
import { nearestHit, verticalAutoAim } from './hitscan.ts'
import { ENEMIES } from './definitions.ts'
import { createArsenal, damageAtRange, fire } from '../weapons/arsenal.ts'
import { WEAPONS } from '../weapons/definitions.ts'
import { aimDirection } from '../player/aim.ts'
import { EYE_HEIGHT } from '../player/controller.ts'
import { mulberry32 } from '../engine/math.ts'
import { parseLevel } from '../world/level.ts'
import { worldSpace } from '../world/space.ts'
import e1m1 from '../world/levels/e1m1.ts'

/**
 * What a hit does to a creature beyond its health.
 *
 * The intent is the gunplay request: the two weapons should feel different and
 * do different things to what they hit. The approved plan for it names the
 * numbers typed below.
 */

const STEP = 1 / 60

/** An open hall: nothing for a shot or a shove to meet but the outer wall. */
const hall = parseLevel({
  ...e1m1,
  ambushes: [],
  grid: ['#'.repeat(21), ...Array<string>(19).fill(`#${'.'.repeat(19)}#`), '#'.repeat(21)],
  entities: [{ type: 'player', x: 10.5, z: 16.5 }],
})
const space = worldSpace(hall)
const PX = 10.5
const PZ = 16.5

/** A creature `distance` cells north of the player, facing them. */
const facingPlayer = (type: string, distance: number): Enemy => {
  const enemy = spawnEnemy(type, PX, PZ - distance)
  enemy.facing = Math.PI
  return enemy
}

/** One trigger pull at the creature, summed into the volley main.ts applies. */
function volley(weaponId: 'saltshaker' | 'grinder', enemy: Enemy, seed: number): number {
  const weapon = WEAPONS[weaponId]
  const arsenal = createArsenal()
  arsenal.owned.add(weaponId)
  arsenal.current = weaponId
  arsenal.ammo.coarse = 1
  const eyeY = space.eyeY(EYE_HEIGHT)
  const s = hall.cellSize
  const targets = [{ target: enemy, cylinder: enemyCylinder(enemy, s, hall.wallHeight) }]

  let total = 0
  for (const offset of fire(arsenal, mulberry32(seed)).angles!) {
    const raw = aimDirection(offset, 0)
    const dir = verticalAutoAim(
      PX * s,
      eyeY,
      PZ * s,
      raw.x,
      raw.y,
      raw.z,
      targets,
      weapon.range * s,
      0.25,
    )
    const hit = nearestHit(PX * s, eyeY, PZ * s, dir.x, dir.y, dir.z, targets, weapon.range * s)
    if (hit) total += damageAtRange(weapon, hit.distance / s) * armourScale(enemy, PX, PZ)
  }
  return total
}

/** Wind a creature up until its swing can no longer be flinched. */
function commit(enemy: Enemy): Enemy {
  const { mind } = enemy
  const def = activeDef(mind, enemy.def)
  const near: Perception = {
    distance: def.attackRange * 0.5,
    hasLineOfSight: true,
    angleToPlayer: 0,
  }
  const committed = () =>
    mind.state === 'attack' && mind.timer < def.attackWindup * (1 - def.commitAt) - STEP
  for (let i = 0; i < 1200 && !committed(); i++) step(mind, def, near, STEP)
  expect(committed()).toBe(true)
  return enemy
}

const SEEDS = Array.from({ length: 50 }, (_, i) => i + 1)

describe('a heavy blast against a committed attack', () => {
  it.each([1, 1.5, 2])('a Grinder volley from %s cells always breaks a Brute lunge', (distance) => {
    for (const seed of SEEDS) {
      const brute = commit(facingPlayer('brute', distance))
      hitEnemy(brute, volley('grinder', brute, seed), WEAPONS.grinder.knockback, PX, PZ, () => 1)
      expect(brute.mind.state, `seed ${seed}`).toBe('pain')

      let struck = false
      for (let t = 0; t < brute.def.painTime; t += STEP) {
        updateEnemy(brute, hall, PX, PZ, STEP)
        struck ||= brute.mind.didStrike
      }
      expect(struck, `seed ${seed} still landed the lunge`).toBe(false)
    }
  })

  it('a Salt Shaker shot never breaks it, even point blank', () => {
    for (const seed of SEEDS) {
      const brute = commit(facingPlayer('brute', 1))
      const dealt = volley('saltshaker', brute, seed)
      expect(dealt).toBeGreaterThan(0)
      hitEnemy(brute, dealt, WEAPONS.saltshaker.knockback, PX, PZ, () => 0)
      expect(brute.mind.state, `seed ${seed}`).toBe('attack')
    }
  })

  it('cannot break the Matriarch until her shell has split', () => {
    const whole = commit(facingPlayer('matriarch', 2))
    hitEnemy(whole, volley('grinder', whole, 1), 0, PX, PZ, () => 0)
    expect(whole.mind.state).toBe('attack')

    const split = facingPlayer('matriarch', 2)
    damage(split.mind, split.def, split.def.hp * 0.6, () => 1)
    commit(split)
    hitEnemy(split, volley('grinder', split, 1), 0, PX, PZ, () => 1)
    expect(split.mind.state).toBe('pain')
  })

  const unbreakable = Object.values(ENEMIES).filter((d) => d.id !== 'brute')
  it.each(unbreakable.map((d) => [d.id, d] as const))(
    '%s keeps its swing through any blow it survives, in its first phase',
    (id, def) => {
      const enemy = commit(facingPlayer(id, 1))
      damage(enemy.mind, def, def.hp * 0.4, () => 0)
      expect(enemy.mind.state).toBe('attack')
    },
  )
})

/** How far one hit carries a creature, with it staggered so it cannot walk. */
function shoved(enemy: Enemy, amount: number, knockback: number): number {
  const from = enemy.z
  hitEnemy(enemy, amount, knockback, PX, PZ, () => 0)
  for (let i = 0; i < 9; i++) updateEnemy(enemy, hall, PX, PZ, STEP)
  return from - enemy.z
}

describe('knockback', () => {
  const grinder = WEAPONS.grinder.knockback
  const pointBlank = (type: string) => volley('grinder', facingPlayer(type, 1), 1)

  it('carries a Brute about two thirds of a cell on a point-blank volley', () => {
    const moved = shoved(facingPlayer('brute', 1), pointBlank('brute'), grinder)
    expect(moved).toBeGreaterThan(0.5)
    expect(moved).toBeLessThan(0.75)
  })

  it('carries a Grub farther than a Brute on the same hit', () => {
    // A whole volley kills a Grub outright, so this is a partial one.
    const grub = shoved(facingPlayer('grub', 1), 27, grinder)
    expect(grub).toBeGreaterThan(shoved(facingPlayer('brute', 1), 27, grinder))
  })

  it('barely moves the Matriarch', () => {
    const moved = shoved(facingPlayer('matriarch', 2), pointBlank('matriarch'), grinder)
    expect(moved).toBeLessThan(0.3)
  })

  it('does not come from the Salt Shaker', () => {
    const brute = facingPlayer('brute', 1)
    const dealt = volley('saltshaker', brute, 1)
    expect(shoved(brute, dealt, WEAPONS.saltshaker.knockback)).toBe(0)
  })

  it('plays out as a slide rather than a jump', () => {
    const brute = facingPlayer('brute', 2)
    const from = brute.z
    hitEnemy(brute, 60, grinder, PX, PZ, () => 0)
    expect(brute.z).toBe(from)
    updateEnemy(brute, hall, PX, PZ, STEP)
    const first = from - brute.z
    expect(first).toBeGreaterThan(0)
    updateEnemy(brute, hall, PX, PZ, STEP)
    expect(from - brute.z).toBeGreaterThan(first)
  })

  it('stops at a wall', () => {
    const brute = spawnEnemy('brute', PX, 1.6)
    shoved(brute, 60, grinder)
    // It was pushed north until the wall stopped it, short of the full shove.
    expect(brute.z).toBeLessThan(1.6)
    expect(brute.z).toBeGreaterThanOrEqual(1 + brute.def.radius - 1e-6)
  })

  it('leaves a corpse where it fell', () => {
    const grub = facingPlayer('grub', 1)
    expect(shoved(grub, 999, grinder)).toBe(0)
    expect(shoved(grub, 20, grinder)).toBe(0)
  })
})

// The approved gunplay plan: a brined Slimebloat does not burst, an unbrined
// one still does, and brine goes through the Shellback's plating.
describe.each([
  { brined: true, hurt: 0 },
  { brined: false, hurt: 32 },
])('a Slimebloat that dies brined: $brined', ({ brined, hurt }) => {
  const kill = () => {
    const bloat = facingPlayer('slimebloat', 3)
    const neighbour = spawnEnemy('slimebloat', bloat.x + 1, bloat.z)
    if (brined) brineEnemy(bloat, 1, 0, 0)
    hitEnemy(bloat, 200, 0, PX, PZ, () => 1)
    return { bloat, neighbour }
  }

  it(`does ${hurt} damage at its own feet`, () => {
    const { bloat } = kill()
    expect(burstDamage(bloat, bloat.x, bloat.z)).toBe(hurt)
  })

  it(brined ? 'leaves its neighbour alone' : 'catches its neighbour', () => {
    const { bloat, neighbour } = kill()
    burstChain(bloat, [bloat, neighbour], () => 1)
    expect(neighbour.mind.hp < 90).toBe(!brined)
  })
})

describe('brine against plating', () => {
  it('burns a Shellback from the front as fast as from anywhere', () => {
    const shellback = facingPlayer('shellback', 4)
    expect(armourScale(shellback, PX, PZ)).toBeLessThan(1)
    brineEnemy(shellback, 0, 0, 0)
    for (let tick = 0; tick < 60; tick++) updateEnemy(shellback, hall, PX, PZ, STEP)
    expect(shellback.mind.hp).toBeCloseTo(65 - 12, 6)
  })
})
