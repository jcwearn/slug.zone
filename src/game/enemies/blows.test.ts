import { describe, expect, it } from 'vitest'
import { PLAYER_RADIUS } from '../engine/collision.ts'
import { mulberry32 } from '../engine/math.ts'
import { createHealth } from '../player/health.ts'
import { bearingTo, relativeTo } from '../player/blow.ts'
import { parseLevel } from '../world/level.ts'
import { LEVELS } from '../world/levels/index.ts'
import { updateCreatures, type CreatureEvent } from './creatures.ts'
import { ENEMIES } from './definitions.ts'
import { spawnEnemy, tell, type Enemy } from './enemy.ts'
import { Globs } from './projectiles.ts'

/**
 * The approved hit-feedback plan: a bite, a swing, a charge and a burst each
 * report the creature's own position with the damage, so the player can be
 * shown which side it came from.
 */

const STEP = 1 / 60

const hall = parseLevel({
  ...LEVELS[0],
  ambushes: [],
  grid: ['#'.repeat(16), ...Array<string>(7).fill('#' + '.'.repeat(14) + '#'), '#'.repeat(16)],
  entities: [{ type: 'player', x: 1.5, z: 1.5 }],
})

const player = { x: 8.5, z: 4.5 }

function fight(type: string, x: number, z: number) {
  const enemy = spawnEnemy(type, x, z)
  enemy.mind.state = 'chase'
  enemy.mind.hp = enemy.def.hp
  enemy.mind.contact = true
  enemy.braved = true
  enemy.facing = Math.atan2(-(player.x - x), -(player.z - z))
  tell(enemy, player.x, player.z)
  return {
    enemy,
    world: {
      level: hall,
      enemies: [enemy],
      player: { ...player, push: null as { x: number; z: number; time: number } | null },
      playerRadius: PLAYER_RADIUS,
      health: createHealth(),
      globs: new Globs(),
      rng: mulberry32(1),
    },
  }
}

type Hurt = Extract<CreatureEvent, { kind: 'hurt' }>

/** The first blow a creature lands, with where it stood on that tick. */
function firstBlow(type: string, x: number, z: number): { blow: Hurt; enemy: Enemy } {
  const { enemy, world } = fight(type, x, z)
  for (let t = 0; t < 6; t += STEP) {
    const blow = updateCreatures(world, STEP).find((e): e is Hurt => e.kind === 'hurt')
    if (blow) return { blow, enemy }
  }
  throw new Error(`a ${type} never hurt the player`)
}

describe('a blow from a creature', () => {
  it('is a Grub bite that reports the Grub, to the west of the player', () => {
    const { blow, enemy } = firstBlow('grub', player.x - 1, player.z)
    expect(blow.amount).toBe(ENEMIES.grub.damage)
    expect(blow.x).toBe(enemy.x)
    expect(blow.z).toBe(enemy.z)
    expect(blow.x).toBeLessThan(player.x)
  })

  it('is a Brute charge that reports the Brute, to the west of the player', () => {
    const { blow, enemy } = firstBlow('brute', player.x - 6, player.z)
    expect(blow.amount).toBe(22)
    expect(blow.x).toBeCloseTo(enemy.x, 5)
    expect(blow.x).toBeLessThan(player.x)
    expect(Math.abs(blow.z - player.z)).toBeLessThan(0.5)
  })

  it('is a Slimebloat burst that reports the bloat, to the south of the player', () => {
    const { blow, enemy } = firstBlow('slimebloat', player.x, player.z + 1)
    expect(blow.amount).toBeGreaterThan(0)
    expect(blow.x).toBe(enemy.x)
    expect(blow.z).toBe(enemy.z)
    expect(blow.z).toBeGreaterThan(player.z)
  })

  it('lands on the side the player is facing away from, for each of them', () => {
    // Yaw of a quarter turn faces west, along -X, so a creature there is ahead.
    const ahead = firstBlow('grub', player.x - 1, player.z).blow
    const yaw = Math.PI / 2
    expect(Math.abs(relativeTo(yaw, bearingTo(player, ahead.x, ahead.z)))).toBeLessThan(0.3)
    const behind = firstBlow('grub', player.x + 1, player.z).blow
    expect(Math.abs(relativeTo(yaw, bearingTo(player, behind.x, behind.z)))).toBeGreaterThan(
      Math.PI - 0.3,
    )
  })
})
