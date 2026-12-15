import { describe, expect, it } from 'vitest'
import { PLAYER_RADIUS, hasLineOfSight } from '../engine/collision.ts'
import { mulberry32 } from '../engine/math.ts'
import { createHealth } from '../player/health.ts'
import { parseLevel, type Level } from '../world/level.ts'
import { LEVELS } from '../world/levels/index.ts'
import { updateCreatures, type CreatureEvent } from './creatures.ts'
import { ENEMIES } from './definitions.ts'
import { brineEnemy, hitEnemy, makeNoise, spawnEnemy, updateEnemy, type Enemy } from './enemy.ts'
import { AT_POST, canSee, createMind, sensesOf, step } from './fsm.ts'
import { Globs } from './projectiles.ts'
import { WEAPONS } from '../weapons/definitions.ts'

const STEP = 1 / 60

const room = (grid: string[]) =>
  parseLevel({ ...LEVELS[0], ambushes: [], grid, entities: [{ type: 'player', x: 1.5, z: 1.5 }] })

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
    expect([near.mind.state, far.mind.state]).toEqual(['watch', 'idle'])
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
  const grid = ['#################', '#...............#', '#################']

  /** A listener `steps` cells behind the caller, looking away from the player. */
  const hears = (steps: number) => {
    const level = room(grid)
    const caller = spawnEnemy('grub', 7.5, 1.5)
    const listener = spawnEnemy('grub', 7.5 + steps, 1.5)
    caller.facing = toward(caller, 2.5, 1.5)
    listener.facing = toward(listener, 15.5, 1.5)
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
    expect(listener.mind.state).toBe('alert')
    expect([listener.goalX, listener.goalZ]).toEqual([2.5, 1.5])
  })

  it('does not reach one seven cells away', () => {
    expect(hears(7).mind.state).toBe('idle')
  })

  // The keep-each-fight-where-it-starts plan: a call is by sight.
  it('does not move one six cells of walking away that cannot see the caller', () => {
    const level = room(['###########', '#.........#', '#########.#', '#.........#', '###########'])
    const caller = spawnEnemy('grub', 7.5, 1.5)
    // 2 east, 2 south, 2 west.
    const listener = spawnEnemy('grub', 7.5, 3.5)
    caller.facing = toward(caller, 2.5, 1.5)
    const events = run(world(level, [caller, listener], { x: 2.5, z: 1.5 }), 2)
    expect(events.filter((e) => e.kind === 'call')).toHaveLength(1)
    expect(listener.mind.state).toBe('idle')
    expect([listener.x, listener.z]).toEqual([7.5, 3.5])
  })

  /** A Spitter watching the player down row 1, with a row to hide in below. */
  function watching() {
    const level = room([
      '##################',
      '#................#',
      '#.################',
      '#................#',
      '##################',
    ])
    const caller = spawnEnemy('spitter', 9.5, 1.5)
    caller.facing = toward(caller, 1.5, 1.5)
    const player = { x: 1.5, z: 1.5 }
    const w = world(level, [caller], player)
    const calls = (seconds: number) => run(w, seconds).filter((e) => e.kind === 'call').length
    /** Out of sight for `seconds`, then back where it was. */
    const slipAway = (seconds: number) => {
      player.z = 3.5
      player.x = 5.5
      const during = calls(seconds)
      expect(caller.mind.contact).toBe(false)
      player.x = 1.5
      player.z = 1.5
      return during
    }
    return { calls, slipAway }
  }

  it('is made once on spotting the player, not again while they stay in sight', () => {
    expect(watching().calls(9)).toBe(1)
  })

  it('is made again on spotting them afresh', () => {
    const { calls, slipAway } = watching()
    calls(4)
    expect(slipAway(0.5)).toBe(0)
    expect(calls(0.5)).toBe(1)
  })

  it('is not made again within three seconds of the last', () => {
    const { calls, slipAway } = watching()
    calls(1)
    slipAway(0.5)
    expect(calls(1)).toBe(0)
  })

  it('is not made again by shaking off a hit', () => {
    // Fighting a player who has circled behind it: the sight cone no longer
    // covers them, so only the contact it already had carries it through.
    const level = corridor(16)
    const caller = spawnEnemy('shellback', 9.5, 1.5)
    caller.facing = toward(caller, 1.5, 1.5)
    const w = world(level, [caller], { x: 6.5, z: 1.5 })
    run(w, 4)
    caller.facing = toward(caller, 16.5, 1.5)
    hitEnemy(caller, 1, 0, w.player.x, w.player.z, () => 0)
    expect(caller.mind.state).toBe('pain')
    expect(run(w, 2).filter((e) => e.kind === 'call')).toEqual([])
  })

  it('does not make the listener growl as though it had spotted something', () => {
    const level = room(grid)
    const caller = spawnEnemy('grub', 7.5, 1.5)
    const listener = spawnEnemy('grub', 10.5, 1.5)
    caller.facing = toward(caller, 2.5, 1.5)
    listener.facing = toward(listener, 15.5, 1.5)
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
    // A lone Grub runs for help first; this one has had that fright already.
    grub.braved = true
    grub.facing = toward(grub, lastSeen.x, lastSeen.z)
    const player = { ...lastSeen }
    const w = world(level, [grub], player)
    run(w, grub.def.reactionTime * AT_POST.reaction + 4 * STEP)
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
    const guard = sensesOf({ ...createMind(grub), guard: true })
    expect(canSee(grub, off, guard)).toBe(true)
    expect(canSee(grub, { ...off, angleToPlayer: grub.sightCone * 1.6 }, guard)).toBe(false)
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

// The captain's choice: it looks back and forth along the way it came, and its
// back stays blind.
describe.each(Object.keys(ENEMIES))('a %s searching', (type) => {
  const level = room([
    '###########',
    ...Array.from({ length: 9 }, () => '#.........#'),
    '###########',
    '#.#########',
    '###########',
  ])
  const at = { x: 5.5, z: 5.5 }

  /** Just arrived looking along -z, facing 0, with the whole search ahead. */
  function searching(guard = false) {
    const enemy = spawnEnemy(type, at.x, at.z)
    enemy.mind.state = 'search'
    enemy.mind.timer = 6
    enemy.mind.guard = guard
    return enemy
  }

  /** Search out, with the player standing still at (x, z). */
  function watch(enemy: Enemy, x: number, z: number) {
    for (let t = 0; t < 7 && enemy.mind.state === 'search'; t += STEP) {
      updateEnemy(enemy, level, x, z, STEP)
    }
    return enemy.mind.state
  }

  it.each([false, true])('never sees a player in the open behind it (on guard: %s)', (guard) => {
    // Dead behind, and most of the way to the edge of the blind wedge.
    for (const off of [0, 0.5, -0.5]) {
      const x = at.x + 3 * Math.sin(off)
      const z = at.z + 3 * Math.cos(off)
      expect(hasLineOfSight(level, at.x, at.z, x, z)).toBe(true)
      expect(watch(searching(guard), x, z), `${off} from dead behind`).toBe('return')
    }
  })

  it('sees a player off to either side once the sweep reaches them', () => {
    expect(watch(searching(), 8.5, 5.5)).toBe('alert')
    expect(watch(searching(), 2.5, 5.5)).toBe('alert')
  })

  it('sweeps about the way it arrived, to both sides, without turning round', () => {
    // It heard a shot to the east and walks there. The player is sealed away.
    const enemy = spawnEnemy(type, 2.5, 5.5)
    enemy.facing = -Math.PI / 2
    makeNoise([enemy], level, 6.5, 5.5, 20)
    const off: number[] = []
    for (let t = 0; t < 20 && enemy.mind.state !== 'return'; t += STEP) {
      updateEnemy(enemy, level, 1.5, 11.5, STEP)
      if (enemy.mind.state === 'search') off.push(enemy.facing - -Math.PI / 2)
    }
    expect(Math.max(...off)).toBeCloseTo(1.2, 1)
    expect(Math.min(...off)).toBeCloseTo(-1.2, 1)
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

// The same rule as for a shot, applied to the Ice Melter: being hit says where
// it was fired from, and dying of the brine is a death like any other.
describe('a creature that is sprayed', () => {
  it('goes to where the spray came from when it cannot see the player', () => {
    const grub = spawnEnemy('grub', 10.5, 1.5)
    grub.facing = toward(grub, 20.5, 1.5)
    brineEnemy(grub, 1, 2.5, 1.5)
    expect([grub.mind.state, grub.goalX]).toEqual(['chase', 2.5])
  })

  it('is heard to shrivel and then counted dead once when the brine finishes it', () => {
    const level = corridor(20)
    const grub = spawnEnemy('grub', 10.5, 1.5)
    brineEnemy(grub, grub.mind.hp - 1, 2.5, 1.5)
    const events = run(world(level, [grub], { x: 2.5, z: 1.5 }), 1)
    const kinds = events.map((e) => e.kind).filter((k) => k === 'shrivel' || k === 'death')
    expect(kinds).toEqual(['shrivel', 'death'])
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
    // Alone, it would run for help between bites.
    grub.braved = true
    grub.facing = toward(grub, 1.5, 1.5)
    const w = world(level, [grub], { x: 1.5, z: 1.5 })
    const events = run(w, grub.def.reactionTime * AT_POST.reaction + grub.def.attackWindup + 0.2)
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
