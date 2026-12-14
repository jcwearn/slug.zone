import { describe, expect, it } from 'vitest'
import { PLAYER_RADIUS, hasLineOfSight } from '../engine/collision.ts'
import { mulberry32 } from '../engine/math.ts'
import { createHealth } from '../player/health.ts'
import { parseLevel, type Level } from '../world/level.ts'
import { LEVELS } from '../world/levels/index.ts'
import { updateCreatures, type CreatureEvent } from './creatures.ts'
import { ENEMIES } from './definitions.ts'
import { hitEnemy, makeNoise, spawnEnemy, type Enemy } from './enemy.ts'
import { canSee, createMind, step } from './fsm.ts'
import { Globs } from './projectiles.ts'
import { WEAPONS } from '../weapons/definitions.ts'

const STEP = 1 / 60

const room = (grid: string[]) =>
  parseLevel({ ...LEVELS[0], grid, entities: [{ type: 'player', x: 1.5, z: 1.5 }] })

/** A corridor along row 1, `length` cells of floor. */
const corridor = (length: number) =>
  room(['#'.repeat(length + 2), '#' + '.'.repeat(length) + '#', '#'.repeat(length + 2)])

/** The yaw that looks from an enemy at a point. */
const toward = (enemy: Enemy, x: number, z: number) => Math.atan2(-(x - enemy.x), -(z - enemy.z))

function world(level: Level, enemies: Enemy[], player: { x: number; z: number }) {
  return {
    level,
    enemies,
    player,
    playerRadius: PLAYER_RADIUS,
    health: createHealth(),
    globs: new Globs(),
    rng: mulberry32(1),
  }
}

/** Run the shared update until `seconds` pass, keeping every event. */
function run(w: ReturnType<typeof world>, seconds: number): CreatureEvent[] {
  const events: CreatureEvent[] = []
  for (let t = 0; t < seconds; t += STEP) events.push(...updateCreatures(w, STEP))
  return events
}

const opened = (level: Level, open: boolean) => {
  for (const cell of level.cells) if (cell.door) cell.open = open
}

describe('noise', () => {
  // Two rooms joined by a door.
  const grid = ['#########', '#...#...#', '#...D...#', '#...#...#', '#########']

  it('is stopped by a closed door', () => {
    const level = room(grid)
    const grub = spawnEnemy('grub', 6.5, 2.5)
    makeNoise([grub], level, 1.5, 2.5, WEAPONS.grinder.noise)
    expect(grub.mind.state).toBe('idle')
  })

  it('passes an open one', () => {
    const level = room(grid)
    opened(level, true)
    const grub = spawnEnemy('grub', 6.5, 2.5)
    makeNoise([grub], level, 1.5, 2.5, WEAPONS.grinder.noise)
    expect(grub.mind.state).toBe('investigate')
  })

  it('carries as many cells of walking as the weapon is loud, and no more', () => {
    const level = corridor(24)
    const reach = WEAPONS.saltshaker.noise
    const near = spawnEnemy('grub', 1.5 + reach, 1.5)
    const far = spawnEnemy('grub', 2.5 + reach, 1.5)
    makeNoise([near, far], level, 1.5, 1.5, reach)
    expect([near.mind.state, far.mind.state]).toEqual(['investigate', 'idle'])
  })

  it('goes further from the Grinder than from the Salt Shaker', () => {
    expect(WEAPONS.grinder.noise).toBeGreaterThan(WEAPONS.saltshaker.noise)
  })
})

describe('a creature that hears a shot', () => {
  it('walks to where the shot was fired, not to where the player has gone', () => {
    // The player is by now sealed in the pocket at the bottom, so anything
    // that led the creature there would have to be knowledge it cannot have.
    const level = room([
      '##########',
      '#........#',
      '#.######.#',
      '#........#',
      '##########',
      '#.########',
      '##########',
    ])
    const grub = spawnEnemy('grub', 7.5, 3.5)
    makeNoise([grub], level, 1.5, 1.5, 20)
    const w = world(level, [grub], { x: 1.5, z: 5.5 })

    let nearest = Infinity
    for (let t = 0; t < 8 && grub.mind.state === 'investigate'; t += STEP) {
      updateCreatures(w, STEP)
      nearest = Math.min(nearest, Math.hypot(grub.x - 1.5, grub.z - 1.5))
    }
    expect(nearest).toBeLessThan(0.5)
    expect(grub.mind.state).toBe('search')
    expect([grub.goalX, grub.goalZ]).toEqual([1.5, 1.5])
  })
})

describe('a call', () => {
  // Row 1 holds the caller and the player; the listener is round the end of the
  // wall, with no way to see either.
  const grid = ['###########', '#.........#', '#########.#', '#.........#', '###########']

  /** A listener `steps` cells of walking from a caller at (7.5, 1.5). */
  const hears = (steps: number) => {
    const level = room(grid)
    // 2 east, 2 south, then west along row 3.
    const caller = spawnEnemy('grub', 7.5, 1.5)
    const listener = spawnEnemy('grub', 9.5 - (steps - 4), 3.5)
    caller.facing = toward(caller, 2.5, 1.5)
    const w = world(level, [caller, listener], { x: 2.5, z: 1.5 })
    let called = false
    for (let t = 0; t < 1 && !called; t += STEP) {
      called = updateCreatures(w, STEP).some((e) => e.kind === 'call')
    }
    expect(called, 'the caller never called').toBe(true)
    return listener
  }

  it('reaches a creature six cells away, and tells it where the player is', () => {
    const listener = hears(6)
    expect(listener.mind.state).toBe('chase')
    expect([listener.goalX, listener.goalZ]).toEqual([2.5, 1.5])
  })

  it('does not reach one seven cells away', () => {
    expect(hears(7).mind.state).toBe('idle')
  })

  it('is made at most once every three seconds', () => {
    const level = corridor(16)
    const caller = spawnEnemy('spitter', 9.5, 1.5)
    caller.facing = toward(caller, 1.5, 1.5)
    const events = run(world(level, [caller], { x: 1.5, z: 1.5 }), 9)
    const calls = events.filter((e) => e.kind === 'call').length
    expect(calls).toBe(3)
  })

  it('does not make the listener growl as though it had spotted something', () => {
    const level = room(grid)
    const caller = spawnEnemy('grub', 7.5, 1.5)
    const listener = spawnEnemy('grub', 7.5, 3.5)
    caller.facing = toward(caller, 2.5, 1.5)
    const events = run(world(level, [caller, listener], { x: 2.5, z: 1.5 }), 1)
    expect(events.filter((e) => e.kind === 'alert').map((e) => e.enemy)).toEqual([caller])
  })
})

describe('losing the player', () => {
  // The captain's choice: search where it lost you, then go back on guard.
  const grid = ['##########', '#........#', '#.######.#', '#.######.#', '#........#', '##########']
  const post = { x: 6.5, z: 1.5 }
  const lastSeen = { x: 1.5, z: 1.5 }

  /** A Grub that sees the player, who then slips away round two corners. */
  function fooled() {
    const level = room(grid)
    const grub = spawnEnemy('grub', post.x, post.z)
    grub.facing = toward(grub, lastSeen.x, lastSeen.z)
    const player = { ...lastSeen }
    const w = world(level, [grub], player)
    run(w, grub.def.reactionTime + 4 * STEP)
    expect(grub.mind.state).toBe('chase')
    player.x = 5.5
    player.z = 4.5
    return { grub, w, player }
  }

  const until = (w: ReturnType<typeof world>, grub: Enemy, state: string) => {
    let t = 0
    for (; t < 20 && grub.mind.state !== state; t += STEP) updateCreatures(w, STEP)
    expect(grub.mind.state).toBe(state)
    return t
  }

  it('goes to where it last saw them and searches there', () => {
    const { grub, w } = fooled()
    until(w, grub, 'search')
    expect(Math.hypot(grub.x - lastSeen.x, grub.z - lastSeen.z)).toBeLessThan(0.5)
  })

  it('gives up after six seconds and goes back to its post on guard', () => {
    const { grub, w } = fooled()
    until(w, grub, 'search')
    expect(until(w, grub, 'return')).toBeCloseTo(6, 1)
    expect(grub.mind.guard).toBe(true)
    until(w, grub, 'idle')
    expect(Math.hypot(grub.x - post.x, grub.z - post.z)).toBeLessThan(0.5)
  })

  it('on guard, watches half as wide again', () => {
    const grub = ENEMIES.grub
    const off = { distance: 3, hasLineOfSight: true, angleToPlayer: grub.sightCone * 1.4 }
    expect(canSee(grub, off)).toBe(false)
    expect(canSee(grub, off, true)).toBe(true)
    expect(canSee(grub, { ...off, angleToPlayer: grub.sightCone * 1.6 }, true)).toBe(false)
  })

  it('on guard, reacts twice as fast', () => {
    const def = ENEMIES.grub
    const mind = createMind(def)
    mind.guard = true
    const seen = { distance: 4, hasLineOfSight: true, angleToPlayer: 0 }
    step(mind, def, seen, STEP)
    let t = 0
    for (; mind.state === 'alert'; t += STEP) step(mind, def, seen, STEP)
    expect(t).toBeCloseTo(def.reactionTime / 2, 1)
  })

  it('does not know the player has moved while it cannot see them', () => {
    const { grub, w } = fooled()
    run(w, 0.5)
    expect([grub.goalX, grub.goalZ]).toEqual([lastSeen.x, lastSeen.z])
    expect(hasLineOfSight(w.level, grub.x, grub.z, w.player.x, w.player.z)).toBe(false)
  })
})

describe('a creature that is shot', () => {
  it('goes hunting toward where the shot came from', () => {
    const grub = spawnEnemy('grub', 6.5, 1.5)
    hitEnemy(grub, 1, 0, 1.5, 1.5, () => 1)
    expect(grub.mind.state).toBe('chase')
    expect([grub.goalX, grub.goalZ]).toEqual([1.5, 1.5])
  })
})

describe('updateCreatures', () => {
  it('reports a death dealt before the tick, once', () => {
    // The shot lands first and the machine clears the flag as it steps, so an
    // update that stepped before looking would never see anyone die.
    const level = corridor(8)
    const grub = spawnEnemy('grub', 6.5, 1.5)
    hitEnemy(grub, grub.def.hp, 0, 1.5, 1.5, () => 1)
    const events = run(world(level, [grub], { x: 1.5, z: 1.5 }), 1)
    expect(events.filter((e) => e.kind === 'death')).toHaveLength(1)
  })

  it('hurts the player with a strike on the tick it lands', () => {
    const level = corridor(8)
    const grub = spawnEnemy('grub', 2.6, 1.5)
    grub.facing = toward(grub, 1.5, 1.5)
    const w = world(level, [grub], { x: 1.5, z: 1.5 })
    const events = run(w, grub.def.reactionTime + grub.def.attackWindup + 0.2)
    expect(events.filter((e) => e.kind === 'hurt')).toHaveLength(1)
    expect(w.health.hp).toBe(100 - grub.def.damage)
  })

  it('has an enraged Matriarch hit with her second phase, not spit with her first', () => {
    const level = corridor(8)
    const boss = spawnEnemy('matriarch', 3.5, 1.5)
    const enraged = ENEMIES.matriarch.enrage!
    boss.mind.hp = boss.def.hp * enraged.below - 1
    boss.facing = toward(boss, 1.5, 1.5)
    const w = world(level, [boss], { x: 1.5, z: 1.5 })
    const events = run(w, boss.def.reactionTime + enraged.def.attackWindup! + 0.2)
    expect(events.filter((e) => e.kind === 'spit')).toEqual([])
    expect(w.health.hp).toBe(100 - enraged.def.damage!)
  })
})
