import { describe, expect, it } from 'vitest'
import { PLAYER_RADIUS } from '../engine/collision.ts'
import { angleDelta, mulberry32 } from '../engine/math.ts'
import { createHealth } from '../player/health.ts'
import { createSim } from '../sim/world.ts'
import { WEAPONS } from '../weapons/definitions.ts'
import { parseLevel, type Level } from '../world/level.ts'
import { CELLAR } from '../world/cellar.fixture.ts'
import { updateCreatures, type CreatureEvent } from './creatures.ts'
import { ENEMIES } from './definitions.ts'
import { hitEnemy, makeNoise, spawnEnemy, type Enemy } from './enemy.ts'
import { createMind, GIVE_UP_SECONDS, rouse, step, WATCH_SECONDS } from './fsm.ts'
import { Globs } from './projectiles.ts'
import { createAmbushes, releaseAmbushes } from './spawner.ts'
import { FLOORS } from '../world/floors.fixture.ts'

/**
 * The keep-each-fight-where-it-starts plan, creature by creature: how much it
 * takes to be noticed, what a call or a shot does, the ground each keeps to and
 * which way it faces.
 */

const STEP = 1 / 60

const room = (grid: string[], extra: object = {}) =>
  parseLevel({
    ...CELLAR,
    ambushes: [],
    grid,
    entities: [{ type: 'player', x: 1.5, z: 1.5 }],
    ...extra,
  })

/** A corridor along row 1, `length` cells of floor. */
const corridor = (length: number) =>
  room(['#'.repeat(length + 2), '#' + '.'.repeat(length) + '#', '#'.repeat(length + 2)])

/** Facing +x, and -x. */
const EAST = -Math.PI / 2
const WEST = Math.PI / 2

const placed = (level: Level, type: string, x: number, angle = EAST) => {
  const enemy = spawnEnemy(type, x, 1.5, { level, angle })
  // Alone, a Grub runs for help, which is not what these watch.
  enemy.braved = true
  return enemy
}

function world(level: Level, enemies: Enemy[], x: number) {
  return {
    level,
    enemies,
    player: { x, z: 1.5, push: null as { x: number; z: number; time: number } | null },
    playerRadius: PLAYER_RADIUS,
    health: createHealth(),
    globs: new Globs(),
    rng: mulberry32(1),
  }
}

function run(w: ReturnType<typeof world>, seconds: number, each?: () => void): CreatureEvent[] {
  const events: CreatureEvent[] = []
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    events.push(...updateCreatures(w, STEP))
    each?.()
  }
  return events
}

/** Seconds until the creature is in `state`, which it has to reach within twenty. */
function until(w: ReturnType<typeof world>, enemy: Enemy, state: string): number {
  let t = 0
  for (; t < 20 && enemy.mind.state !== state; t += STEP) updateCreatures(w, STEP)
  expect(enemy.mind.state).toBe(state)
  return t
}

describe('a creature standing at its post', () => {
  const def = ENEMIES.grub
  const sees = (distance: number, angleToPlayer = 0) => {
    const mind = createMind(def)
    step(mind, def, { distance, angleToPlayer, hasLineOfSight: true }, STEP)
    return mind.state === 'alert'
  }

  it('sees seven tenths as far', () => {
    expect(sees(def.sightRange * 0.7 - 0.1)).toBe(true)
    expect(sees(def.sightRange * 0.7 + 0.1)).toBe(false)
  })

  it('watches six tenths as wide', () => {
    expect(sees(3, def.sightCone * 0.6 - 0.05)).toBe(true)
    expect(sees(3, def.sightCone * 0.6 + 0.05)).toBe(false)
  })

  it('takes twice its reaction time', () => {
    const mind = createMind(def)
    const near = { distance: 3, angleToPlayer: 0, hasLineOfSight: true }
    step(mind, def, near, STEP)
    let t = 0
    for (; mind.state === 'alert'; t += STEP) step(mind, def, near, STEP)
    expect(t).toBeCloseTo(def.reactionTime * 2, 1)
  })

  it('is set on whoever hits it, from behind and from any distance', () => {
    const level = corridor(30)
    const grub = placed(level, 'grub', 25.5)
    hitEnemy(grub, 1, 0, 2.5, 1.5, () => 1)
    expect(grub.mind.state).toBe('chase')
  })
})

describe('a shot', () => {
  const noise = WEAPONS.saltshaker.noise

  /** A Grub facing away from a shot fired `cells` cells behind it. */
  function heard(cells: number) {
    const level = corridor(24)
    const grub = placed(level, 'grub', 1.5 + cells)
    makeNoise([grub], level, 1.5, 1.5, noise)
    return { level, grub }
  }

  it('within half its reach sends a creature to look', () => {
    expect(heard(noise / 2).grub.mind.state).toBe('investigate')
  })

  it('from farther off turns it to watch, where it stands', () => {
    const { level, grub } = heard(noise / 2 + 1)
    expect(grub.mind.state).toBe('watch')
    // The player stays too far off to be seen from there.
    const w = world(level, [grub], 30)
    run(w, 2)
    expect(Math.abs(angleDelta(grub.facing, WEST))).toBeLessThan(0.05)
    expect(grub.x).toBe(1.5 + noise / 2 + 1)
    expect(until(w, grub, 'return') + 2).toBeCloseTo(WATCH_SECONDS, 1)
  })

  it('leaves it no longer sighted than at its post', () => {
    const { level, grub } = heard(noise)
    grub.facing = WEST
    // Ten cells off: inside a Grub's full 14, outside seven tenths of it.
    run(world(level, [grub], 1.5), 2)
    expect(grub.mind.state).toBe('watch')
  })

  it('leaves it no longer sighted once it has stopped watching', () => {
    const { level, grub } = heard(noise)
    grub.facing = WEST
    run(world(level, [grub], 1.5), WATCH_SECONDS + 1)
    expect(grub.mind.state).toBe('idle')
  })

  it("takes none of a guard's sight away", () => {
    const level = corridor(24)
    const grub = placed(level, 'grub', 13.5)
    grub.mind.guard = true
    makeNoise([grub], level, 13.5 - noise, 1.5, noise)
    // Twelve cells off: inside a Grub's full 14, outside seven tenths of it.
    run(world(level, [grub], 1.5), 2)
    expect(grub.mind.state).toBe('chase')
  })
})

describe('a creature and its area', () => {
  const reach = ENEMIES.grub.area as number

  /** A Grub at cell 2 hunting a player two cells past its edge. */
  function chasing() {
    const level = corridor(40)
    const grub = placed(level, 'grub', 2.5)
    rouse(grub.mind)
    return { grub, w: world(level, [grub], 2.5 + reach + 2) }
  }

  it('stops at the edge and goes on watching', () => {
    const { grub, w } = chasing()
    run(w, 10)
    // The last cell of its area is the one `reach` steps from its post.
    expect(grub.x).toBeGreaterThan(2 + reach)
    expect(grub.x).toBeLessThan(2 + reach + 1)
    expect(grub.mind.state).toBe('chase')
  })

  it('goes home on guard three seconds after losing a player out there', () => {
    const { grub, w } = chasing()
    run(w, 6)
    w.player.x = 39.5
    expect(until(w, grub, 'return')).toBeCloseTo(GIVE_UP_SECONDS, 1)
    expect(grub.mind.guard).toBe(true)
    until(w, grub, 'idle')
    expect(Math.abs(grub.x - 2.5)).toBeLessThan(0.5)
  })

  /** Hunting a player it cannot see, a tick short of giving up on them. */
  function givingUp(type: string) {
    const level = corridor(60)
    const enemy = placed(level, type, 2.5)
    rouse(enemy.mind)
    enemy.goalX = 40.5
    enemy.mind.lost = GIVE_UP_SECONDS - STEP
    // Farther off than it can see, down the open corridor.
    return { enemy, w: world(level, [enemy], 58.5) }
  }

  it('settles at its post after giving up on the way to cover', () => {
    const { enemy, w } = givingUp('spitter')
    enemy.duck = { cover: { x: 8.5, z: 1.5 }, peek: { x: 2.5, z: 1.5 }, phase: 'wait', time: 0 }
    until(w, enemy, 'idle')
    expect(Math.abs(enemy.x - 2.5)).toBeLessThan(0.5)
  })

  it('settles at its post after giving up while running away', () => {
    const { enemy, w } = givingUp('grub')
    enemy.braved = false
    enemy.fleeing = true
    until(w, enemy, 'idle')
    expect(Math.abs(enemy.x - 2.5)).toBeLessThan(0.5)
  })

  it('attacks from the edge if it can reach', () => {
    const level = corridor(40)
    const spitter = placed(level, 'spitter', 2.5)
    rouse(spitter.mind)
    const edge = 2 + (ENEMIES.spitter.area as number) + 1
    const w = world(level, [spitter], edge + ENEMIES.spitter.attackRange - 1)
    let farthest = 0
    let threw = false
    run(w, 10, () => {
      farthest = Math.max(farthest, spitter.x)
      threw ||= spitter.mind.didStrike
    })
    expect(threw).toBe(true)
    expect(farthest).toBeLessThan(edge)
  })

  it('may retreat out of it, and comes back', () => {
    const level = corridor(40)
    const spitter = placed(level, 'spitter', 10.5)
    const home = 10 - (ENEMIES.spitter.area as number)
    rouse(spitter.mind)
    const w = world(level, [spitter], 13.5)
    // Walk at it until it has given ground past the edge.
    for (let t = 0; t < 12 && spitter.x >= home; t += STEP) {
      w.player.x = spitter.x + 3
      updateCreatures(w, STEP)
    }
    expect(spitter.x).toBeLessThan(home)
    w.player.x = spitter.x + ENEMIES.spitter.attackRange + 4
    run(w, 4)
    expect(spitter.x).toBeGreaterThanOrEqual(home)
  })

  it('keeps the Matriarch to her nest', () => {
    const level = room(['#########', '#...#...#', '#...D...#', '#########'])
    const boss = spawnEnemy('matriarch', 2.5, 1.5, { level })
    const area = boss.area as ReadonlySet<number>
    // Three by two cells west of the door.
    expect(area.size).toBe(6)
  })

  it('has no area for one that arrives in an ambush, which hunts anywhere', () => {
    const level = room(['#'.repeat(42), '#' + '.'.repeat(40) + '#', '#'.repeat(42)], {
      ambushes: [
        {
          on: { room: { x0: 1, z0: 1, x1: 40, z1: 1 } },
          creatures: ['grub'],
          vents: [{ x: 38.5, z: 1.5 }],
        },
      ],
    })
    const [grub] = releaseAmbushes(
      createAmbushes(level),
      level,
      [],
      { x: 2.5, z: 1.5 },
      mulberry32(1),
    )
    grub.braved = true
    run(world(level, [grub], 2.5), 25)
    expect(grub.x).toBeLessThan(38.5 - reach - 10)
  })
})

describe('the way a creature faces at its post', () => {
  const hall = ['############', '#..........#', '#..........#', '#..........#', '############']

  it('is the one its level gives it, on whichever spot it takes', () => {
    const level = room(hall, {
      entities: [
        { type: 'player', x: 1.5, z: 1.5 },
        { type: 'grub', x: 5.5, z: 2.5, angle: 1, or: [{ x: 7.5, z: 2.5, angle: 2 }] },
      ],
    })
    const faced = new Set<number>()
    for (let seed = 1; seed <= 16; seed++) faced.add(createSim(level, seed).enemies[0].facing)
    expect([...faced].sort()).toEqual([1, 2])
  })

  it('is toward the middle of its room without one', () => {
    const level = room(hall)
    const west = spawnEnemy('grub', 1.5, 2.5, { level })
    const east = spawnEnemy('grub', 10.5, 2.5, { level })
    expect(Math.abs(angleDelta(west.facing, EAST))).toBeLessThan(0.1)
    expect(Math.abs(angleDelta(east.facing, WEST))).toBeLessThan(0.1)
  })

  it.each(FLOORS.map((l) => [l.id, l] as const))('is not one for all of %s', (_id, source) => {
    const facings = createSim(parseLevel(source), 1).enemies.map((e) => e.facing.toFixed(1))
    expect(new Set(facings).size).toBeGreaterThan(3)
  })
})
