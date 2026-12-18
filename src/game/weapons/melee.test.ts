import { describe, expect, it } from 'vitest'
import { cut, cutsThrough, gapTo } from './melee.ts'
import { WEAPONS } from './definitions.ts'
import { createArsenal, fire, tickArsenal } from './arsenal.ts'
import { mulberry32 } from '../engine/math.ts'
import { parseLevel } from '../world/level.ts'
import e1m1 from '../world/levels/e1m1.ts'
import { armourScale, spawnEnemy, type Enemy } from '../enemies/enemy.ts'
import { ENEMIES } from '../enemies/definitions.ts'
import { advance, buildSim, facing, shoot, STEP } from '../sim/world.ts'

/**
 * The approved roguelike plan's salt saw: 7 damage a bite to ONE creature,
 * reaching 1 cell past its edge, through a Shellback's plating open or shut but
 * not the Matriarch's, noise 14, no flash.
 */

const saw = WEAPONS.saltsaw
const hall = parseLevel({
  ...e1m1,
  ambushes: [],
  grid: Array.from({ length: 21 }, (_, z) =>
    z === 0 || z === 20 ? '#'.repeat(21) : `#${'.'.repeat(19)}#`,
  ),
  entities: [{ type: 'player', x: 10.5, z: 16.5 }],
})
/** Facing -z, which is yaw 0. */
const from = { x: 10.5, z: 16.5, yaw: 0 }

/** A creature `gap` cells from the player's edge-to-edge, `angle` radians off the aim, facing the player. */
function stand(type: string, gap: number, angle = 0): Enemy {
  const radius = ENEMIES[type].radius
  const d = gap + radius
  const enemy = spawnEnemy(type, from.x - Math.sin(angle) * d, from.z - Math.cos(angle) * d)
  enemy.facing = facing(enemy.x, enemy.z, from.x, from.z)
  return enemy
}

const rng = mulberry32(3)
const bite = (...enemies: Enemy[]) => cut(saw, hall, from, enemies, rng)

describe('the salt saw: what a bite reaches', () => {
  it('is the number the plan gave: 7 damage a bite, 1 cell, no ammo', () => {
    expect(saw.damage).toBe(7)
    expect(saw.melee!.reach).toBe(1)
    expect(saw.ammo).toBeNull()
    expect(saw.noise).toBe(14)
  })

  it('cuts a creature 1 cell past its edge and not one 1.1 cells past it', () => {
    const near = stand('shellback', 0.95)
    const far = stand('shellback', 1.1)
    // One at a time: a bite takes only the nearest, so together the far one proves nothing.
    bite(near)
    bite(far)
    expect(near.mind.hp).toBe(ENEMIES.shellback.hp - 7)
    expect(far.mind.hp).toBe(ENEMIES.shellback.hp)
  })

  it('cuts within half a radian of the aim and not a full radian off it', () => {
    const inside = stand('shellback', 0.5, 0.3)
    const outside = stand('shellback', 0.5, 1)
    bite(inside)
    bite(outside)
    expect(inside.mind.hp).toBe(ENEMIES.shellback.hp - 7)
    expect(outside.mind.hp).toBe(ENEMIES.shellback.hp)
  })

  it('cuts only the nearest of two in the line', () => {
    const front = stand('shellback', 0.2)
    const back = stand('shellback', 0.5)
    back.x = front.x
    back.z = front.z - 0.6
    bite(front, back)
    expect(front.mind.hp).toBeLessThan(ENEMIES.shellback.hp)
    expect(back.mind.hp).toBe(ENEMIES.shellback.hp)
  })

  it('does not cut through a wall', () => {
    // A pillar cell at x = 9 between the player and a Grub 1.15 cells off.
    const walled = parseLevel({
      ...e1m1,
      ambushes: [],
      grid: Array.from({ length: 21 }, (_, z) =>
        z === 0 || z === 20
          ? '#'.repeat(21)
          : z === 16
            ? `#${'.'.repeat(8)}#${'.'.repeat(10)}#`
            : `#${'.'.repeat(19)}#`,
      ),
      entities: [{ type: 'player', x: 10.5, z: 16.5 }],
    })
    const grub = spawnEnemy('grub', 8.9, 16.5)
    const west = { x: 10.05, z: 16.5, yaw: Math.PI / 2 }
    expect(gapTo(west, grub)).toBeLessThan(saw.melee!.reach)
    expect(cut(saw, walled, west, [grub], rng)).toEqual([])
    expect(grub.mind.hp).toBe(ENEMIES.grub.hp)
    expect(cut(saw, hall, west, [grub], rng)).toHaveLength(1)
  })

  it('does not flash the creature white or push it', () => {
    const grub = stand('shellback', 0.3)
    bite(grub)
    expect(grub.hitAge).toBe(Infinity)
    expect(grub.shoveTime).toBe(0)
  })
})

describe('the salt saw: plating', () => {
  it('has a Shellback whose front the guns cannot get through', () => {
    // The fixture is worth nothing if the shell is not on the side being cut.
    const shell = stand('shellback', 0.5)
    expect(armourScale(shell, from.x, from.z)).toBeLessThan(1)
  })

  it('takes the full 7 off a Shellback, open or shut', () => {
    const open = stand('shellback', 0.5)
    bite(open)
    expect(open.mind.hp).toBe(ENEMIES.shellback.hp - 7)

    const shut = stand('shellback', 0.5)
    shut.mind.state = 'tuck'
    shut.mind.timer = 1.5
    bite(shut)
    expect(shut.mind.hp).toBe(ENEMIES.shellback.hp - 7)
    expect(shut.mind.state).toBe('tuck')
  })

  it('never counts towards shutting the shell', () => {
    const shell = stand('shellback', 0.5)
    shell.mind.hp = 10_000
    for (let i = 0; i < 10; i++) bite(shell)
    expect(shell.mind.plated).toEqual([])
    expect(shell.mind.state).not.toBe('tuck')
  })

  it("does not ignore the Matriarch's shell", () => {
    const mother = stand('matriarch', 0.5)
    expect(cutsThrough(saw.melee!, mother)).toBe(false)
    const scale = armourScale(mother, from.x, from.z)
    expect(scale).toBeLessThan(1)
    bite(mother)
    expect(mother.mind.hp).toBeCloseTo(ENEMIES.matriarch.hp - 7 * scale, 6)
  })

  it('is not turned away by plating once the shell is off her, though she takes half', () => {
    const mother = stand('matriarch', 0.5)
    mother.mind.hp = ENEMIES.matriarch.hp * 0.3
    const scale = armourScale(mother, from.x, from.z)
    expect(scale).toBe(1)
    const before = mother.mind.hp
    bite(mother)
    expect(mother.mind.hp).toBe(before - 7 * ENEMIES.matriarch.enrage!.def.resist!)
  })
})

describe('the salt saw: held in the sim', () => {
  /** Hold the trigger on the saw for `seconds` and count what it did to a Shellback in reach. */
  function hold(seconds: number) {
    const shell = spawnEnemy('shellback', 10.5, 16.5 - 0.5 - ENEMIES.shellback.radius)
    shell.facing = facing(shell.x, shell.z, 10.5, 16.5)
    shell.mind.hp = 10_000
    const world = buildSim(hall, mulberry32(1), [shell])
    world.arsenal.current = 'saltsaw'
    world.player.yaw = 0
    const held = new Set<never>()
    const bites: number[] = []
    for (let t = 0; t < seconds; t += STEP) {
      const before = shell.mind.hp
      shoot(world, { autoAim: false })
      if (shell.mind.hp < before) bites.push(world.t)
      advance(world, held)
    }
    return { world, shell, bites }
  }

  it('waits out the spin-up, then bites every tenth of a second', () => {
    const { bites } = hold(1)
    expect(bites[0]).toBeGreaterThanOrEqual(0.25 - 1e-6)
    expect(bites[0]).toBeLessThan(0.25 + 2 * STEP)
    for (let i = 1; i < bites.length; i++) expect(bites[i] - bites[i - 1]).toBeCloseTo(0.1, 1)
    expect(bites.length).toBe(8)
  })

  it('is heard 14 cells off, hit or miss, by a creature that has not noticed', () => {
    const sleeper = spawnEnemy('grub', 10.5, 3)
    sleeper.facing = 0
    const shell = spawnEnemy('shellback', 10.5, 1.5)
    const world = buildSim(hall, mulberry32(1), [sleeper, shell])
    world.arsenal.current = 'saltsaw'
    world.player.yaw = 0
    const before = sleeper.mind.state
    for (let i = 0; i < 40; i++) {
      shoot(world, { autoAim: false })
      advance(world, new Set())
    }
    expect(sleeper.mind.state).not.toBe(before)
    // 13.5 cells away on a straight line: inside 14 and outside the Shaker's 10.
    expect(Math.hypot(sleeper.x - world.player.x, sleeper.z - world.player.z)).toBeGreaterThan(
      WEAPONS.saltshaker.noise,
    )
  })

  it('fires with every ammo pool empty, once the chain is up to speed', () => {
    const arsenal = createArsenal()
    arsenal.current = 'saltsaw'
    expect(Object.values(arsenal.ammo).every((n) => n === 0)).toBe(true)
    let first = -1
    for (let t = 0; t < 1 && first < 0; t += STEP) {
      if (fire(arsenal, rng).fired) first = t
      tickArsenal(arsenal, STEP)
    }
    expect(first).toBeGreaterThanOrEqual(saw.spinUp - 1e-6)
    expect(first).toBeLessThan(saw.spinUp + 2 * STEP)
  })
})
