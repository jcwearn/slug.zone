import { describe, expect, it } from 'vitest'
import { PLAYER_RADIUS, hasLineOfSight, moveWithCollision } from '../engine/collision.ts'
import { angleDelta, mulberry32 } from '../engine/math.ts'
import { updatePlayer, createPlayer, pushPlayer } from '../player/controller.ts'
import { createHealth } from '../player/health.ts'
import { isSolid, parseLevel, type Level } from '../world/level.ts'
import { WEAPONS } from '../weapons/definitions.ts'
import { CELLAR } from '../world/cellar.fixture.ts'
import { updateCreatures, type CreatureEvent } from './creatures.ts'
import { ENEMIES } from './definitions.ts'
import { armourScale, brineEnemy, hitEnemy, spawnEnemy, tell, type Enemy } from './enemy.ts'
import { damage, douse, hear } from './fsm.ts'
import { Globs } from './projectiles.ts'
import { createRun } from '../run.ts'
import { levelFor } from '../world/episode.ts'
import { LEVELS } from '../world/levels/index.ts'

/**
 * The approved personalities plan: each creature has its own way to move,
 * attack and defend. Each is run through the shared creature update, and each
 * has the case where it must not happen.
 */

const STEP = 1 / 60

const room = (grid: string[]) =>
  parseLevel({
    ...CELLAR,
    grid,
    ambushes: [],
    entities: [{ type: 'player', x: 1.5, z: 1.5 }],
  })

/** An empty walled room of floor `wide` by `deep` cells. */
const hall = (wide: number, deep: number) => {
  const wall = '#'.repeat(wide + 2)
  return room([wall, ...Array<string>(deep).fill('#' + '.'.repeat(wide) + '#'), wall])
}

function world(level: Level, enemies: Enemy[], player: { x: number; z: number }) {
  return {
    level,
    enemies,
    player: { ...player, push: null as { x: number; z: number; time: number } | null },
    playerRadius: PLAYER_RADIUS,
    health: createHealth(),
    globs: new Globs(),
    rng: mulberry32(1),
  }
}

type World = ReturnType<typeof world>

function run(w: World, seconds: number, each?: () => void): CreatureEvent[] {
  const events: CreatureEvent[] = []
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    events.push(...updateCreatures(w, STEP))
    each?.()
  }
  return events
}

/** A creature already fighting, facing the player. */
function hunting(
  type: string,
  x: number,
  z: number,
  player: { x: number; z: number },
  level?: Level,
): Enemy {
  // Given its level it keeps to its area, as one the level placed does.
  const enemy = spawnEnemy(type, x, z, level && { level })
  enemy.mind.state = 'chase'
  enemy.mind.noticed = true
  enemy.wasUnaware = false
  enemy.facing = Math.atan2(-(player.x - x), -(player.z - z))
  return enemy
}

/** Keep it from attacking, to watch how it moves. */
const unarmed = (enemy: Enemy) => {
  enemy.mind.attackCooldown = 1000
  return enemy
}

const apart = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z)

const tells = (events: CreatureEvent[]) =>
  events.flatMap((event) => (event.kind === 'tell' ? [event.tell] : []))

const front = (enemy: Enemy) => ({
  x: enemy.x - Math.sin(enemy.facing) * 3,
  z: enemy.z - Math.cos(enemy.facing) * 3,
})

describe('a Grub with company', () => {
  const player = { x: 7.5, z: 7.5 }
  const bearing = (e: Enemy) => Math.atan2(e.z - player.z, e.x - player.x)

  it('spreads round the player as it closes', () => {
    const grubs = [hunting('grub', 12.5, 7.2, player), hunting('grub', 12.5, 7.8, player)]
    const w = world(hall(13, 13), grubs, player)
    const events = run(w, 1)
    // Walking straight in they would still be under 0.45 rad apart.
    expect(Math.abs(angleDelta(bearing(grubs[0]), bearing(grubs[1])))).toBeGreaterThan(0.7)
    events.push(...run(w, 5))
    for (const grub of grubs) expect(apart(grub, player)).toBeLessThanOrEqual(1.4 + 0.2)
    expect(tells(events)).toContain('chitter')
  })

  // SLZ-22's review answer: about a second of circling, none inside the ring.
  it('goes straight in from inside the ring, whichever side its own is', () => {
    // The far one is behind the near one, so their sides are a turn apart.
    const near = hunting('grub', 8.8, 7.5, player)
    const grubs = [near, hunting('grub', 12.5, 7.5, player)].map(unarmed)
    run(world(hall(13, 13), grubs, player), 0.2)
    expect(near.slot).not.toBeNull()
    expect(Math.abs(angleDelta(0, near.slot!))).toBeGreaterThan(1)
    expect(Math.abs(bearing(near))).toBeLessThan(0.05)
  })

  it('gives up on its own side after about a second', () => {
    const grubs = [hunting('grub', 12.5, 7.2, player), hunting('grub', 12.5, 7.8, player)]
    const w = world(hall(13, 13), grubs.map(unarmed), player)
    run(w, 0.8)
    for (const grub of grubs) expect(grub.circling).toBeGreaterThan(0.7)
    run(w, 1)
    for (const grub of grubs) expect(grub.circling).toBeCloseTo(1, 1)
  })

  it('comes straight in when it has no one to share the player with', () => {
    const grub = hunting('grub', 12.5, 7.5, player)
    grub.braved = true
    const events = run(world(hall(13, 13), [grub], player), 6)
    expect(Math.abs(bearing(grub))).toBeLessThan(0.3)
    expect(tells(events)).not.toContain('chitter')
  })

  it('weaves 0.4 cells either side on a long approach, and not up close', () => {
    const grub = unarmed(hunting('grub', 13.5, 7.5, player))
    grub.braved = true
    const far: number[] = []
    const near: number[] = []
    let last = grub.z
    run(world(hall(13, 13), [grub], player), 4, () => {
      const distance = apart(grub, player)
      if (distance > 3) far.push(grub.z)
      else if (distance < 2.6) near.push(Math.abs(grub.z - last))
      last = grub.z
    })
    const swing = (Math.max(...far) - Math.min(...far)) / 2
    expect(swing).toBeGreaterThan(0.25)
    expect(swing).toBeLessThan(0.5)
    expect(Math.max(...near)).toBeLessThan(0.01)
  })
})

describe('a Grub on its own', () => {
  const player = { x: 2.5, z: 2.5 }

  it('squeals and runs, faster than it walks', () => {
    const grub = hunting('grub', 7.5, 2.5, player)
    const w = world(hall(20, 3), [grub], player)
    const events = run(w, 0.5)
    const from = grub.x
    run(w, 1)
    expect(grub.x - from).toBeCloseTo(ENEMIES.grub.speed * 1.3, 1)
    expect(tells(events)).toEqual(['squeal'])
  })

  it('stands its ground with another creature within six cells', () => {
    const grub = hunting('grub', 7.5, 2.5, player)
    const friend = hunting('shellback', 12.5, 2.5, player)
    const events = run(world(hall(20, 3), [grub, friend], player), 1)
    expect(grub.x).toBeLessThan(7)
    expect(tells(events)).not.toContain('squeal')
  })

  it('stops running once it reaches company', () => {
    const grub = hunting('grub', 7.5, 2.5, player)
    const friend = spawnEnemy('shellback', 17.5, 2.5)
    const w = world(hall(20, 3), [grub, friend], player)
    run(w, 0.2)
    expect(grub.fleeing).toBe(true)
    for (let t = 0; t < 8 && grub.fleeing; t += STEP) updateCreatures(w, STEP)
    expect(grub.fleeing).toBe(false)
    expect(apart(grub, friend)).toBeLessThan(3.5)
    const from = grub.x
    run(w, 0.5)
    expect(grub.x).toBeLessThan(from)
  })

  it('turns and fights after two seconds out of sight', () => {
    // A wall to get behind, with the floor going on round its end.
    const level = room(['##########', '#........#', '########.#', '#........#', '##########'])
    const at = { x: 1.5, z: 1.5 }
    const grub = hunting('grub', 6.5, 1.5, at)
    const w = world(level, [grub], at)
    run(w, 0.2)
    expect(grub.fleeing).toBe(true)
    let hidden = 0
    for (let t = 0; t < 8 && grub.fleeing; t += STEP) {
      updateCreatures(w, STEP)
      hidden = hasLineOfSight(level, grub.x, grub.z, at.x, at.z) ? 0 : hidden + STEP
    }
    expect(grub.fleeing).toBe(false)
    expect(hidden).toBeCloseTo(2, 1)
  })
})

/**
 * Every level of four runs: Spitters stand mostly on the last level now that it is theirs, so
 * one run's five floors held too few to walk at.
 */
const SPITTER_FLOORS = [1, 2, 3, 4].flatMap((seed) =>
  LEVELS.map((_, i) => levelFor(createRun(1, seed), i)),
)

describe('a Spitter', () => {
  const player = { x: 2.5, z: 6.5 }
  const open = () => hall(13, 11)

  it('strafes 1.2 cells across the line between throws', () => {
    const spitter = unarmed(hunting('spitter', 8.5, 6.5, player))
    const across: number[] = []
    run(world(open(), [spitter], player), 5, () => across.push(spitter.z))
    expect(Math.max(...across) - Math.min(...across)).toBeGreaterThan(1)
    expect(Math.max(...across) - Math.min(...across)).toBeLessThan(1.5)
    const turns = across.filter(
      (z, i) => i > 1 && Math.sign(z - across[i - 1]) !== Math.sign(across[i - 1] - across[i - 2]),
    )
    expect(turns.length).toBeGreaterThanOrEqual(3)
  })

  it('leads a walking player with every second glob', () => {
    const level = hall(13, 30)
    const spitter = hunting('spitter', 9.5, 5.5, { x: 3.5, z: 5.5 })
    const w = world(level, [spitter], { x: 3.5, z: 5.5 })
    const landed: boolean[] = []
    let flying = false
    for (let t = 0; t < 14 && landed.length < 4; t += STEP) {
      w.player.z += 1.5 * STEP
      // Held where it is, so each throw is made from the same range.
      spitter.x = 9.5
      spitter.z = w.player.z
      if (updateCreatures(w, STEP).some((event) => event.kind === 'spit')) flying = true
      const [outcome] = w.globs.step(level, STEP, w.player.x, w.player.z, PLAYER_RADIUS, 4)
      if (flying && outcome) {
        landed.push(outcome.kind === 'hit')
        flying = false
      }
    }
    expect(landed).toEqual([false, true, false, true])
  })

  // A pillar beside the line to the player, with room behind it.
  const pillar = () =>
    room(['###########', '#.........#', '#...#.....#', '#.........#', '###########'])

  it('gets out of sight after a throw, waits a second and steps out', () => {
    const at = { x: 9.5, z: 2.5 }
    const level = pillar()
    const spitter = hunting('spitter', 2.5, 1.5, at)
    const w = world(level, [spitter], at)
    const seen: boolean[] = []
    let threw = false
    const events: CreatureEvent[] = []
    for (let t = 0; t < 6; t += STEP) {
      const now = updateCreatures(w, STEP)
      events.push(...now)
      threw ||= now.some((event) => event.kind === 'spit')
      // One throw is all this watches.
      if (threw) spitter.mind.attackCooldown = 1000
      if (threw) seen.push(hasLineOfSight(level, spitter.x, spitter.z, at.x, at.z))
    }
    const hidden = seen.indexOf(false)
    const out = seen.indexOf(true, hidden)
    expect(hidden).toBeGreaterThan(0)
    expect((out - hidden) * STEP).toBeGreaterThan(1)
    // The second of waiting, and the walk back to the corner.
    expect((out - hidden) * STEP).toBeLessThan(2.5)
    expect(tells(events)).toContain('gurgle')
  })

  it('stays in the open where there is nothing to get behind', () => {
    const at = { x: 9.5, z: 6.5 }
    const spitter = hunting('spitter', 3.5, 6.5, at)
    const events = run(world(open(), [spitter], at), 5)
    expect(events.some((event) => event.kind === 'spit')).toBe(true)
    expect(spitter.duck).toBeNull()
    expect(tells(events)).not.toContain('gurgle')
  })

  it('jerks a cell aside when shot, no more than once in two seconds', () => {
    const spitter = hunting('spitter', 8.5, 6.5, player)
    const w = world(open(), [spitter], player)
    // Mid wind-up, so that nothing but the sidestep moves it.
    const hit = () => {
      spitter.mind.state = 'attack'
      spitter.mind.timer = 100
      hitEnemy(spitter, 1, 0, player.x, player.z, () => 1)
      const from = { x: spitter.x, z: spitter.z }
      const events = run(w, 0.3)
      return { moved: apart(spitter, from), slips: tells(events) }
    }
    const first = hit()
    expect(first.moved).toBeCloseTo(1, 2)
    expect(first.slips).toEqual(['slip'])
    expect(hit()).toEqual({ moved: 0, slips: [] })
    run(w, 1.5)
    expect(hit().moved).toBeCloseTo(1, 2)
  })

  // The approval asks that it is never pinned on a wall for over a second as a
  // player walks at it, from any side, anywhere a Spitter is placed.
  it('is never pinned for a second as the player walks at it', () => {
    const pinned: string[] = []
    let approaches = 0
    let ducked = 0
    for (const source of SPITTER_FLOORS) {
      for (const placed of source.entities.filter((e) => e.type === 'spitter')) {
        for (const [ox, oz] of [
          [3, 0],
          [-3, 0],
          [0, 3],
          [0, -3],
        ]) {
          const level = parseLevel(source)
          for (const cell of level.cells) if (cell.door) cell.open = true
          let at = { x: placed.x + ox, z: placed.z + oz }
          if (isSolid(level, Math.floor(at.x), Math.floor(at.z))) continue
          if (!hasLineOfSight(level, placed.x, placed.z, at.x, at.z)) continue
          approaches++
          const spitter = hunting('spitter', placed.x, placed.z, at, level)
          const w = world(level, [spitter], at)
          let sought = false
          const trail: { x: number; z: number }[] = []
          for (let t = 0; t < 6; t += STEP) {
            const distance = apart(spitter, at)
            if (distance > 1.2) {
              const move = (2.6 * STEP) / distance
              at = moveWithCollision(
                level,
                at.x,
                at.z,
                (spitter.x - at.x) * move,
                (spitter.z - at.z) * move,
                PLAYER_RADIUS,
              )
            }
            w.player.x = at.x
            w.player.z = at.z
            updateCreatures(w, STEP)
            // Waiting in cover, and winding up a throw, are standing still on
            // purpose.
            const waiting = spitter.duck?.phase === 'wait'
            sought ||= spitter.duck !== null
            if (waiting || spitter.mind.state === 'attack') trail.length = 0
            trail.push({ x: spitter.x, z: spitter.z })
            if (trail.length <= 60) continue
            const [from] = trail.splice(0, 1)
            const stayed = trail.every((spot) => apart(spot, from) < 0.15)
            if (stayed && apart(spitter, at) < 4.5) {
              pinned.push(`${source.id} (${placed.x}, ${placed.z}) from ${ox},${oz}`)
              break
            }
          }
          if (sought) ducked++
        }
      }
    }
    expect(approaches).toBeGreaterThan(20)
    // Some made for cover after a throw, which only the whole tick sends them to.
    expect(ducked).toBeGreaterThan(0)
    expect(pinned).toEqual([])
  })
})

describe('a Slimebloat', () => {
  const player = { x: 2.5, z: 4.5 }
  const at = (distance: number) => {
    const bloat = hunting('slimebloat', player.x + distance, player.z, player)
    return { bloat, w: world(hall(14, 7), [bloat], player) }
  }
  const lit = () => {
    const made = at(1)
    run(made.w, 0.5)
    expect(made.bloat.mind.state).toBe('attack')
    return made
  }
  const deaths = (events: CreatureEvent[]) => events.filter((e) => e.kind === 'death').length

  it('breaks into a run inside four cells', () => {
    for (const [distance, speed] of [
      [8, 1.1],
      [3.5, 2],
    ]) {
      const { bloat, w } = at(distance)
      run(w, 0.5)
      expect(player.x + distance - bloat.x).toBeCloseTo(speed * 0.5, 1)
    }
  })

  it('swells for a second, then bursts and is counted dead', () => {
    const { bloat, w } = at(1)
    const early = run(w, 0.9)
    expect(tells(early)).toEqual(['hiss'])
    expect(w.health.hp).toBe(100)
    expect(bloat.mind.state).toBe('attack')
    expect(deaths(run(w, 0.3))).toBe(1)
    expect(w.health.hp).toBeGreaterThan(70)
    expect(w.health.hp).toBeLessThan(90)
  })

  it('cannot be called off by walking away, only escaped', () => {
    const { w } = lit()
    w.player.x = player.x - 2
    expect(deaths(run(w, 1))).toBe(1)
    expect(w.health.hp).toBe(100)
  })

  it('bursts at once when killed with the fuse lit', () => {
    const { bloat, w } = lit()
    damage(bloat.mind, bloat.def, 999, () => 1)
    expect(deaths(run(w, STEP))).toBe(1)
    expect(w.health.hp).toBeLessThan(90)
  })

  it('does not flinch from a shot', () => {
    const { bloat } = at(6)
    damage(bloat.mind, bloat.def, 30, () => 0)
    expect(bloat.mind.state).toBe('chase')
  })

  it('fizzles in brine, and cannot light until it has dried', () => {
    const { bloat, w } = lit()
    douse(bloat.mind, bloat.def, 0)
    bloat.mind.brine = 1.5
    run(w, 1.4)
    expect(bloat.mind.state).toBe('chase')
    expect(w.health.hp).toBe(100)
  })
})

describe('a Brute', () => {
  const player = { x: 8.5, z: 4.5 }
  const facing = (distance: number, level = hall(14, 7)) => {
    const brute = hunting('brute', player.x - distance, player.z, player)
    return { brute, w: world(level, [brute], player) }
  }

  it('paws for 0.6 s, then charges at 6 cells a second and throws the player', () => {
    const { brute, w } = facing(6)
    const early = run(w, 0.55)
    expect(brute.mind.state).toBe('paw')
    expect(brute.x).toBe(2.5)
    expect(tells(early)).toEqual(['snort'])
    run(w, 0.15)
    const from = brute.x
    run(w, 0.3)
    expect(brute.x - from).toBeCloseTo(1.8, 1)
    run(w, 1)
    expect(w.health.hp).toBe(78)
    expect(w.player.push!.x).toBeCloseTo(1.5)
    expect(w.player.push!.z).toBeCloseTo(0)
  })

  it('runs past a player who steps aside, and is dazed by the wall', () => {
    const { brute, w } = facing(6, hall(9, 7))
    run(w, 0.3)
    w.player.z += 2
    const events = run(w, 2)
    expect(brute.z).toBe(4.5)
    expect(brute.x).toBeGreaterThan(9)
    expect(w.health.hp).toBe(100)
    expect(brute.mind.state).toBe('daze')
    expect(tells(events)).toContain('daze')

    // Dazed, it neither turns nor bites whoever is beside it.
    w.player.x = brute.x - 1
    w.player.z = brute.z
    const looking = brute.facing
    run(w, 0.3)
    expect(brute.facing).toBe(looking)
    expect(w.health.hp).toBe(100)
    run(w, 1.5)
    expect(brute.mind.state).not.toBe('daze')
  })

  it('does not charge from too near, too far or a passage with no way aside', () => {
    const from = (level: Level, distance: number) => {
      const at = { x: 1.5 + distance, z: 1.5 }
      const brute = hunting('brute', 1.5, 1.5, at)
      return { brute, w: world(level, [brute], at) }
    }
    const cases = [from(hall(14, 3), 2.5), from(hall(14, 3), 9), from(hall(14, 1), 6)]
    for (const { brute, w } of cases) {
      run(w, 0.1)
      expect(brute.mind.state).toBe('chase')
    }
  })

  it('is stopped by the shot that would break its lunge', () => {
    for (const [amount, state] of [
      [ENEMIES.brute.breakAt! - 1, 'charge'],
      [ENEMIES.brute.breakAt!, 'pain'],
    ] as const) {
      const { brute, w } = facing(6)
      run(w, 0.75)
      hitEnemy(brute, amount, 0, player.x, player.z, () => 1)
      expect(brute.mind.state).toBe(state)
    }
  })

  it('charges again twice as soon below half health', () => {
    /** Seconds from the end of one charge to the paw of the next. */
    const rest = (hp: number) => {
      const { brute, w } = facing(6)
      brute.mind.hp = hp
      const until = (done: () => boolean) => {
        let ticks = 0
        for (; !done() && ticks < 600; ticks++) updateCreatures(w, STEP)
        return ticks * STEP
      }
      until(() => brute.mind.state === 'charge')
      until(() => brute.mind.state !== 'charge')
      // Back where it started, with the same room to run at them again.
      brute.x = player.x - 6
      return until(() => brute.mind.state === 'paw')
    }
    expect(rest(ENEMIES.brute.hp)).toBeCloseTo(1.6, 1)
    expect(rest(ENEMIES.brute.hp / 2 - 1)).toBeCloseTo(0.8, 1)
  })
})

describe('a Shellback', () => {
  const player = { x: 3.5, z: 4.5 }
  const shellback = (distance = 4) => {
    const enemy = hunting('shellback', player.x + distance, player.z, player)
    return { enemy, w: world(hall(14, 7), [enemy], player) }
  }
  const shoot = (enemy: Enemy) => {
    const from = front(enemy)
    hitEnemy(enemy, 1, 0, from.x, from.z, () => 1)
  }

  it('turns at 1.2 rad a second, where a Grub turns at 4.5', () => {
    for (const [type, turned] of [
      ['shellback', 0.6],
      ['grub', 2.25],
    ] as const) {
      const enemy = unarmed(hunting(type, 7.5, 4.5, player))
      enemy.braved = true
      enemy.facing += Math.PI
      const from = enemy.facing
      const w = world(hall(14, 7), [enemy], player)
      const events = run(w, 0.5)
      expect(Math.abs(angleDelta(from, enemy.facing))).toBeCloseTo(turned, 1)
      expect(tells(events).includes('scrape')).toBe(type === 'shellback')
    }
  })

  it('does not scrape while it is only going to see about a noise', () => {
    // A wall between them, and the noise behind where it is looking.
    const level = room(['##########', '#........#', '##########', '#........#', '##########'])
    const enemy = spawnEnemy('shellback', 4.5, 3.5)
    enemy.facing = Math.atan2(-1, 0)
    tell(enemy, 1.5, 3.5)
    hear(enemy.mind, true)
    const from = enemy.facing
    const events = run(world(level, [enemy], { x: 1.5, z: 1.5 }), 3)
    expect(Math.abs(angleDelta(from, enemy.facing))).toBeGreaterThan(2)
    expect(tells(events)).not.toContain('scrape')
  })

  it('shuts itself in after three hits to the front within a second', () => {
    const { enemy, w } = shellback()
    shoot(enemy)
    shoot(enemy)
    expect(enemy.mind.state).toBe('chase')
    shoot(enemy)
    expect(enemy.mind.state).toBe('tuck')
    const ahead = front(enemy)
    expect(armourScale(enemy, ahead.x, ahead.z)).toBe(0)
    expect(armourScale(enemy, 2 * enemy.x - ahead.x, 2 * enemy.z - ahead.z)).toBe(1)
    const events = run(w, 1.4)
    expect(tells(events)).toContain('clack')
    expect([enemy.x, enemy.z, enemy.mind.state]).toEqual([7.5, 4.5, 'tuck'])
    run(w, 0.3)
    expect(enemy.mind.state).toBe('chase')
  })

  it('stays open when the hits are spread out, or land from behind', () => {
    const spread = shellback()
    for (let i = 0; i < 3; i++) {
      shoot(spread.enemy)
      run(spread.w, 0.6)
    }
    expect(spread.enemy.mind.state).not.toBe('tuck')

    const { enemy } = shellback()
    for (let i = 0; i < 3; i++) hitEnemy(enemy, 1, 0, enemy.x + 3, enemy.z, () => 1)
    expect(enemy.mind.state).toBe('chase')
  })

  it('counts brine landing on its front, so the Ice Melter shuts it too', () => {
    const { enemy, w } = shellback()
    const from = front(enemy)
    for (let i = 0; i < 3; i++) brineEnemy(enemy, 1, from.x, from.z)
    expect(enemy.mind.state).toBe('tuck')
    expect(tells(run(w, STEP))).toEqual(['clack'])
  })

  // SLZ-22's review answer: a started bite lands, then it shuts.
  it('lands a bite it is committed to before it shuts, and drops an early one', () => {
    for (const [wound, bites] of [
      [0.25, true],
      [0, false],
    ] as const) {
      const { enemy, w } = shellback(0.9)
      for (let t = 0; t < 3 && enemy.mind.state !== 'attack'; t += STEP) updateCreatures(w, STEP)
      run(w, wound)
      for (let i = 0; i < 3; i++) shoot(enemy)
      const events = run(w, 0.5)
      expect(w.health.hp < 100).toBe(bites)
      expect(enemy.mind.state).toBe('tuck')
      if (bites) expect(tells(events)).toContain('clack')
    }
  })

  // SLZ-22's review answer: a held trigger does not keep it from biting.
  it.each([
    ['sprinkler', (enemy: Enemy) => shoot(enemy)],
    [
      'icemelter',
      (enemy: Enemy) => {
        const from = front(enemy)
        brineEnemy(
          enemy,
          WEAPONS.icemelter.damage * armourScale(enemy, from.x, from.z),
          from.x,
          from.z,
        )
      },
    ],
  ] as const)('bites between shuts under a held %s', (weapon, hit) => {
    const { enemy, w } = shellback(0.9)
    let due = 0
    let shuts = 0
    let shut = false
    run(w, 4, () => {
      due -= STEP
      if (due <= 1e-6) {
        hit(enemy)
        due += WEAPONS[weapon].cooldown
      }
      if (!shut && enemy.mind.state === 'tuck') shuts++
      shut = enemy.mind.state === 'tuck'
    })
    expect(w.health.hp).toBeLessThan(100)
    expect(shuts).toBeGreaterThanOrEqual(2)
  })

  // SLZ-22's review answer: it stays open a second.
  it('cannot be shut again for a second after it opens', () => {
    const { enemy, w } = shellback()
    const volley = () => {
      for (let i = 0; i < 3; i++) shoot(enemy)
      return enemy.mind.state === 'tuck'
    }
    expect(volley()).toBe(true)
    for (let t = 0; t < 3 && enemy.mind.state === 'tuck'; t += STEP) updateCreatures(w, STEP)
    run(w, 0.8)
    expect(volley()).toBe(false)
    run(w, 0.4)
    expect(volley()).toBe(true)
  })

  it('shoves the player a cell with its bite', () => {
    const { w } = shellback(0.9)
    for (let t = 0; t < 3 && w.health.hp === 100; t += STEP) updateCreatures(w, STEP)
    expect(w.health.hp).toBeLessThan(100)
    expect(w.player.push!.x).toBeCloseTo(-1)
    expect(w.player.push!.z).toBeCloseTo(0)
  })

  it('stands 1.5 cells in front of a Spitter within six cells, and not one further off', () => {
    // Far enough off that no Shellback here is close enough to bite instead.
    const far = { x: 1.5, z: 4.5 }
    for (const [gap, guards] of [
      [4, true],
      [8, false],
    ] as const) {
      const spitter = unarmed(hunting('spitter', 11.5, 4.5, far))
      const guard = unarmed(hunting('shellback', 11.5 - gap, 3.5, far))
      const w = world(hall(14, 7), [guard, spitter], far)
      run(w, 8, () => {
        spitter.x = 11.5
        spitter.z = 4.5
      })
      expect(apart(guard, { x: 10, z: 4.5 }) < 0.3).toBe(guards)
    }
  })
})

describe('a blow that throws the player', () => {
  const level = hall(8, 3)
  const still = { isDown: () => false, consumeLook: () => ({ yaw: 0, pitch: 0 }) }
  const thrown = (x: number) => {
    const player = createPlayer(level)
    player.x = 4.5
    player.z = 2.5
    pushPlayer(player, x, 0)
    for (let i = 0; i < 30; i++) updatePlayer(player, level, still as never, STEP)
    return player
  }

  it('carries them as far as it says', () => {
    expect(thrown(1.5).x).toBeCloseTo(6)
    expect(thrown(1.5).push).toBeNull()
  })

  it('stops them at a wall', () => {
    // The floor runs from x = 1 to x = 9.
    const { x } = thrown(9)
    expect(x).toBeLessThanOrEqual(9 - PLAYER_RADIUS)
    expect(x).toBeGreaterThan(8)
  })
})
