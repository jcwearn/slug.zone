import { describe, expect, it } from 'vitest'
import { PLAYER_RADIUS } from '../engine/collision.ts'
import { mulberry32 } from '../engine/math.ts'
import { createHealth } from '../player/health.ts'
import { parseLevel, type Level } from '../world/level.ts'
import { LEVELS } from '../world/levels/index.ts'
import { updateCreatures, type CreatureEvent, type CreatureWorld } from './creatures.ts'
import { countsAsKill, hitEnemy, ROAR_SECONDS, spawnEnemy, type Enemy } from './enemy.ts'
import { isAlive, isUnaware } from './fsm.ts'
import { Globs } from './projectiles.ts'
import { hatch } from './spawner.ts'

/**
 * The approved brood plan for the Matriarch: in her first phase she lays a pair
 * of Grubs every 8 s at range, at most 4 of hers alive and none of them part of
 * the kill total; on losing her shell she roars the whole nest awake and takes
 * up the Brute's charge, wall daze and all.
 */

const STEP = 1 / 60

const room = (grid: string[]) =>
  parseLevel({
    ...LEVELS[0],
    legend: { ...LEVELS[0].legend, D: { door: { key: null } } },
    grid,
    ambushes: [],
    entities: [{ type: 'player', x: 1.5, z: 1.5 }],
  })

/** An open floor 17 cells by 7. */
const floor = () =>
  room(['#'.repeat(19), ...Array<string>(7).fill('#' + '.'.repeat(17) + '#'), '#'.repeat(19)])

const facing = (enemy: Enemy, x: number, z: number) => Math.atan2(-(x - enemy.x), -(z - enemy.z))

function matriarch(x: number, z: number): Enemy {
  const boss = spawnEnemy('matriarch', x, z)
  boss.facing = -Math.PI / 2
  return boss
}

/** Below two fifths of her health, where the shell has split. */
function enrage(boss: Enemy): Enemy {
  boss.mind.hp = boss.def.hp * 0.4 - 1
  // Already in the fight, so that the roar is not part of what is being watched.
  boss.roared = true
  return boss
}

function world(level: Level, enemies: Enemy[], x: number, z: number): CreatureWorld {
  const health = createHealth()
  health.hp = 1e6
  return {
    level,
    enemies,
    player: { x, z },
    playerRadius: PLAYER_RADIUS,
    health,
    globs: new Globs(),
    rng: mulberry32(1),
  }
}

/** Tick for `seconds`, adding arrivals as the game does. */
function run(
  w: CreatureWorld,
  seconds: number,
  each?: (events: CreatureEvent[], t: number) => void,
) {
  for (let t = STEP; t <= seconds; t += STEP) {
    const events = updateCreatures(w, STEP)
    for (const event of events) if (event.kind === 'spawn') w.enemies.push(event.enemy)
    each?.(events, t)
  }
}

const broodOf = (boss: Enemy, enemies: readonly Enemy[]) =>
  enemies.filter((e) => e.parent === boss && isAlive(e.mind))

describe('the Matriarch laying', () => {
  /** When each of her Grubs arrived, and where it lay from her and the player. */
  function laid(seconds: number) {
    const boss = matriarch(9.5, 4.5)
    const w = world(floor(), [boss], 16.5, 4.5)
    const arrivals: { t: number; side: number; apart: number; type: string }[] = []
    let tells = 0
    run(w, seconds, (events, t) => {
      for (const event of events) {
        if (event.kind === 'tell' && event.tell === 'lay') tells++
        if (event.kind !== 'spawn') continue
        const grub = event.enemy
        const toPlayer = [w.player.x - boss.x, w.player.z - boss.z]
        const toGrub = [grub.x - boss.x, grub.z - boss.z]
        arrivals.push({
          t,
          type: grub.def.id,
          side: Math.sign(toPlayer[0] * toGrub[1] - toPlayer[1] * toGrub[0]),
          apart: Math.hypot(...toGrub),
        })
      }
    })
    return { boss, w, arrivals, tells: () => tells }
  }

  it('lays two Grubs, one to each side of her, every 8 s', () => {
    const { arrivals, tells } = laid(17)
    expect(arrivals.map((a) => a.type)).toEqual(['grub', 'grub', 'grub', 'grub'])
    expect(arrivals.map((a) => a.side)).toEqual([1, -1, 1, -1])
    for (const { apart } of arrivals) expect(apart).toBeLessThan(1.5)
    const [first, second, third, fourth] = arrivals.map((a) => a.t)
    // The clock starts once her reaction beat is over and she knows you are there.
    expect(first).toBeGreaterThanOrEqual(8)
    expect(first).toBeLessThan(8.7)
    expect(second).toBe(first)
    expect(third - first).toBeCloseTo(8, 1)
    expect(fourth).toBe(third)
    expect(tells()).toBe(2)
  })

  it('never has more than 4 of hers alive, and makes good only what has died', () => {
    const { boss, w, arrivals } = laid(60)
    expect(arrivals).toHaveLength(4)
    expect(broodOf(boss, w.enemies)).toHaveLength(4)

    broodOf(boss, w.enemies)[0].mind.state = 'dead'
    run(w, 30)
    expect(broodOf(boss, w.enemies)).toHaveLength(4)
    expect(w.enemies.filter((e) => e.parent === boss)).toHaveLength(5)
  })

  it('leaves her brood out of the kill total', () => {
    const { boss, w } = laid(9)
    const brood = broodOf(boss, w.enemies)
    expect(brood).toHaveLength(2)
    expect(brood.map(countsAsKill)).toEqual([false, false])
    expect(countsAsKill(boss)).toBe(true)
    expect(countsAsKill(spawnEnemy('grub', 2.5, 2.5))).toBe(true)
  })

  /** What 20 s of her clock produces, the player `distance` cells off. */
  function clock(distance: number, contact: boolean, enraged = false) {
    const boss = matriarch(2.5, 4.5)
    if (enraged) enrage(boss)
    boss.mind.contact = contact
    const level = floor()
    const rng = mulberry32(1)
    const enemies = [boss]
    for (let t = 0; t < 20; t += STEP) {
      enemies.push(...hatch(boss, level, enemies, { x: 2.5 + distance, z: 4.5 }, rng, STEP))
    }
    return enemies.length - 1
  }

  it('lays only while she has the player within throwing range', () => {
    expect(clock(8.9, true)).toBe(4)
    expect(clock(9.1, true)).toBe(0)
    expect(clock(5, false)).toBe(0)
  })

  it('lays no more once her shell is off', () => {
    expect(clock(5, true, true)).toBe(0)
  })
})

describe("the Matriarch's roar", () => {
  it('is over before she starts pawing', () => {
    const boss = matriarch(4.5, 4.5)
    boss.mind.hp = boss.def.hp * 0.4 - 1
    const w = world(floor(), [boss], 10.5, 4.5)
    let pawed = 0
    run(w, 3, (_events, t) => {
      if (!pawed && boss.mind.state === 'paw') pawed = t
    })
    expect(pawed).toBeGreaterThan(ROAR_SECONDS - STEP)
  })

  /**
   * A long room with a wall across most of it, and a second room through a
   * door. Every other creature is out of a call's reach of her, and looks away.
   */
  const rooms = () =>
    room([
      '##################',
      '#.......#....D...#',
      '#.......#....#...#',
      '#.......#....#...#',
      '#.......#....#...#',
      '#............#...#',
      '##################',
    ])

  function scene(open: boolean) {
    const level = rooms()
    for (const cell of level.cells) if (cell.door) cell.open = open
    const boss = matriarch(2.5, 1.5)
    const behindWall = spawnEnemy('brute', 10.5, 1.5)
    const farCorner = spawnEnemy('spitter', 12.5, 4.5)
    const nextRoom = spawnEnemy('grub', 15.5, 2.5)
    for (const other of [behindWall, farCorner, nextRoom]) {
      other.facing = facing(other, other.x + 1, other.z)
    }
    const w = world(level, [boss, behindWall, farCorner, nextRoom], 2.5, 5.5)
    boss.mind.hp = boss.def.hp * 0.4 + 5
    return { boss, behindWall, farCorner, nextRoom, w }
  }

  const roars = (events: CreatureEvent[]) =>
    events.filter((e) => e.kind === 'tell' && e.tell === 'roar').length

  const shoot = (boss: Enemy, amount: number) =>
    hitEnemy(boss, amount / 0.22, 0, boss.x + 1, boss.z, () => 1)

  it.each([
    ['shut', false],
    ['open', true],
  ])('calls everything in her room, and nothing past a door that is %s', (_door, open) => {
    const { boss, behindWall, farCorner, nextRoom, w } = scene(open)
    expect(roars(updateCreatures(w, STEP))).toBe(0)
    expect([behindWall, farCorner, nextRoom].map((e) => isUnaware(e.mind))).toEqual([
      true,
      true,
      true,
    ])

    shoot(boss, 10)
    expect(roars(updateCreatures(w, STEP))).toBe(1)
    for (const called of [behindWall, farCorner]) {
      expect(called.mind.state).toBe('chase')
      expect([called.goalX, called.goalZ]).toEqual([2.5, 5.5])
    }
    expect(isUnaware(nextRoom.mind)).toBe(true)
  })

  it('roars once', () => {
    const { boss, farCorner, w } = scene(false)
    shoot(boss, 10)
    let heard = 0
    run(w, STEP, (events) => (heard += roars(events)))
    farCorner.mind.state = 'idle'
    farCorner.mind.contact = false
    run(w, 1, (events) => (heard += roars(events)))
    expect(heard).toBe(1)
  })

  it('has no roar left in her if the blow kills', () => {
    const { boss, farCorner, w } = scene(false)
    shoot(boss, 1000)
    expect(roars(updateCreatures(w, STEP))).toBe(0)
    expect(isUnaware(farCorner.mind)).toBe(true)
  })

  it("wakes E1M5's nest and nothing outside it, even with every door open", () => {
    const source = LEVELS.find((l) => l.id === 'e1m5')!
    const level = parseLevel(source)
    for (const cell of level.cells) if (cell.door) cell.open = true
    const enemies = level.entities
      .filter((e) => e.type !== 'pickup')
      .map((e) => spawnEnemy(e.type, e.x, e.z))
    const boss = enemies.find((e) => e.def.id === 'matriarch')!
    boss.mind.hp = boss.def.hp * 0.4 - 1
    // Behind the secret panel, where none of them can see the player, so only
    // the roar can wake one.
    updateCreatures(world(level, enemies, 8.5, 10.5), STEP)

    const woken = enemies
      .filter((e) => e !== boss && !isUnaware(e.mind))
      .map((e) => `${e.def.id} ${e.postX},${e.postZ}`)
    expect(woken.sort()).toEqual([
      'brute 28.5,17.5',
      'grub 21.5,10.5',
      'grub 21.5,14.5',
      'grub 25.5,2.5',
      'grub 29.5,16.5',
      'shellback 22.5,3.5',
      'slimebloat 26.5,6.5',
      'spitter 26.5,17.5',
      'spitter 29.5,2.5',
    ])
  })
})

describe('the Matriarch with her shell off', () => {
  it('paws, charges and gores as the Brute does', () => {
    const boss = enrage(matriarch(4.5, 4.5))
    const w = world(floor(), [boss], 10.5, 4.5)
    const states: string[] = []
    const hurt: number[] = []
    let before = w.health.hp
    run(w, 2.5, () => {
      if (states[states.length - 1] !== boss.mind.state) states.push(boss.mind.state)
      if (w.health.hp < before) hurt.push(before - w.health.hp)
      before = w.health.hp
    })
    expect(states.slice(0, 4)).toEqual(['alert', 'chase', 'paw', 'charge'])
    expect(hurt[0]).toBe(22)
  })

  it('is dazed for 1.5 s by the wall when the player steps out of her way', () => {
    // Six cells short of the east wall, so that the charge reaches it.
    const boss = enrage(matriarch(9.5, 4.5))
    const w = world(floor(), [boss], 15.5, 4.5)
    boss.facing = -Math.PI / 2
    let dazed = 0
    let tells = 0
    run(w, 5, (events) => {
      if (boss.mind.state === 'paw') w.player.z = 1.5
      if (boss.mind.state === 'daze') dazed += STEP
      // Well out of the way again, so that she does not charge a second time.
      if (boss.mind.state === 'daze') w.player.x = boss.x - 2
      tells += events.filter((e) => e.kind === 'tell' && e.tell === 'daze').length
    })
    expect(tells).toBe(1)
    expect(dazed).toBeCloseTo(1.5, 1)
  })

  it('does not charge while her shell holds', () => {
    const boss = matriarch(4.5, 4.5)
    const w = world(floor(), [boss], 10.5, 4.5)
    const states = new Set<string>()
    run(w, 6, () => states.add(boss.mind.state))
    expect(states).not.toContain('paw')
    expect(states).toContain('attack')
  })
})
