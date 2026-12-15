import { describe, expect, it } from 'vitest'
import { PLAYER_RADIUS } from '../engine/collision.ts'
import { mulberry32 } from '../engine/math.ts'
import { createHealth } from '../player/health.ts'
import { parseLevel, type Level } from '../world/level.ts'
import { LEVELS } from '../world/levels/index.ts'
import type { AmbushSpec } from '../world/types.ts'
import { updateCreatures } from './creatures.ts'
import { NESTS } from './definitions.ts'
import { countsAsKill, hitEnemy, separateEnemies, spawnEnemy, type Enemy } from './enemy.ts'
import { isAlive, isUnaware } from './fsm.ts'
import { Globs } from './projectiles.ts'
import { createAmbushes, hatch, releaseAmbushes, VENT_SIGHT } from './spawner.ts'

/**
 * The approved plan for arrivals: egg clutches that hatch Grubs, and ambushes
 * that release creatures at vents the player cannot see.
 */

const STEP = 1 / 60
const BROOD = NESTS.clutch.brood!

const room = (grid: string[], ambushes: AmbushSpec[] = []) =>
  parseLevel({
    ...LEVELS[0],
    grid,
    ambushes,
    entities: [{ type: 'player', x: 1.5, z: 1.5 }],
  })

/** A hall along row 1 with `length` cells of floor. */
const hall = (length: number) =>
  room(['#'.repeat(length + 2), '#' + '.'.repeat(length) + '#', '#'.repeat(length + 2)])

/** Run one nest for `seconds`, with everything it hatches staying where it is. */
function brood(
  nest: Enemy,
  level: Level,
  player: { x: number; z: number },
  seconds: number,
  seed = 1,
) {
  const rng = mulberry32(seed)
  const enemies = [nest]
  const at: number[] = []
  for (let t = STEP; t <= seconds; t += STEP) {
    const [child] = hatch(nest, level, enemies, player, rng, STEP)
    if (!child) continue
    enemies.push(child)
    at.push(t)
  }
  return { enemies, children: enemies.slice(1), at }
}

describe('a clutch', () => {
  it('hatches a Grub every six seconds give or take two while it sees the player', () => {
    const waits = new Set<number>()
    for (let seed = 1; seed <= 20; seed++) {
      const { at } = brood(spawnEnemy('clutch', 6.5, 1.5), hall(8), { x: 1.5, z: 1.5 }, 25, seed)
      const gaps = at.map((t, i) => t - (at[i - 1] ?? 0))
      for (const gap of gaps) {
        expect(gap).toBeGreaterThanOrEqual(BROOD.every - BROOD.jitter - STEP)
        expect(gap).toBeLessThanOrEqual(BROOD.every + BROOD.jitter + STEP)
        waits.add(Math.round(gap))
      }
    }
    expect(waits.size, 'every wait the same').toBeGreaterThan(2)
    expect(BROOD).toMatchObject({ type: 'grub', every: 6, jitter: 2, cap: 3, reach: 8 })
  })

  it('never has more than three of its own alive, and hatches again when one dies', () => {
    const level = hall(8)
    const player = { x: 1.5, z: 1.5 }
    const nest = spawnEnemy('clutch', 6.5, 1.5)
    const { enemies, children } = brood(nest, level, player, 80)
    expect(children).toHaveLength(3)

    children[0].mind.state = 'dead'
    const rng = mulberry32(2)
    let next: Enemy[] = []
    for (let t = 0; t < 10 && next.length === 0; t += STEP) {
      next = hatch(nest, level, enemies, player, rng, STEP)
    }
    expect(next.map((child) => child.parent)).toEqual([nest])
  })

  it('hatches Grubs that come for the player and are no part of the tally', () => {
    const { children } = brood(spawnEnemy('clutch', 6.5, 1.5), hall(8), { x: 1.5, z: 1.5 }, 9)
    const [grub] = children
    expect(grub.def.id).toBe('grub')
    expect(isUnaware(grub.mind)).toBe(false)
    expect([grub.goalX, grub.goalZ]).toEqual([1.5, 1.5])
    expect(countsAsKill(grub)).toBe(false)
  })

  it('rests while the player is out of sight or too far off', () => {
    // Round a corner: unseen, though the walk is short. Down a long hall: seen,
    // but past its reach.
    const corner = room(['######', '#....#', '####.#', '####.#', '######'])
    expect(brood(spawnEnemy('clutch', 4.5, 3.5), corner, { x: 1.5, z: 1.5 }, 30).at).toEqual([])
    expect(brood(spawnEnemy('clutch', 12.5, 1.5), hall(12), { x: 1.5, z: 1.5 }, 30).at).toEqual([])
  })

  it('wakes once it has been hit, wherever the player is', () => {
    const nest = spawnEnemy('clutch', 12.5, 1.5)
    nest.mind.hp -= 1
    expect(brood(nest, hall(12), { x: 1.5, z: 1.5 }, 10).at.length).toBeGreaterThan(0)
  })

  it('stops with its death', () => {
    const nest = spawnEnemy('clutch', 6.5, 1.5)
    nest.mind.state = 'dead'
    expect(brood(nest, hall(8), { x: 1.5, z: 1.5 }, 30).at).toEqual([])
  })
})

// The approved plan: a clutch is stationary.
describe('a clutch underfoot', () => {
  const level = hall(8)

  it('neither moves, strikes, nor gives way to the player or a shot', () => {
    const nest = spawnEnemy('clutch', 3.5, 1.5)
    const health = createHealth()
    const world = {
      level,
      enemies: [nest],
      player: { x: 3.7, z: 1.5 },
      playerRadius: PLAYER_RADIUS,
      health,
      globs: new Globs(),
      rng: () => 0.99,
    }
    hitEnemy(nest, 10, 5, 1.5, 1.5, mulberry32(1))
    for (let t = 0; t < 3; t += STEP) updateCreatures(world, STEP)
    expect([nest.x, nest.z]).toEqual([3.5, 1.5])
    expect(health.hp).toBe(health.hpMax)
    expect(nest.mind.hp).toBe(NESTS.clutch.hp - 10)
  })

  it('makes a creature standing in it take the whole push', () => {
    const nest = spawnEnemy('clutch', 3.5, 1.5)
    const grub = spawnEnemy('grub', 3.6, 1.5)
    separateEnemies([nest, grub], level)
    expect([nest.x, nest.z]).toEqual([3.5, 1.5])
    expect(grub.x - nest.x).toBeGreaterThanOrEqual(nest.def.radius + grub.def.radius - 1e-9)
  })
})

describe('an ambush', () => {
  // A long hall with a pocket round a corner at its far end, and another near.
  const grid = [
    '####################',
    '#..................#',
    '##################.#',
    '####################',
  ]
  /** In the pocket: never in sight from row 1's western end. */
  const hidden = { x: 18.5, z: 2.5 }
  /** In the hall itself, four cells from the start. */
  const open = { x: 5.5, z: 1.5 }
  const player = { x: 1.5, z: 1.5 }
  const card = (vents: AmbushSpec['vents'], creatures = ['grub']): AmbushSpec => ({
    on: { key: 'red' },
    creatures,
    vents,
  })
  const release = (level: Level, at = player, keys = ['red']) =>
    releaseAmbushes(createAmbushes(level), level, [], at, new Set(keys), mulberry32(1))

  it('waits for its card, then fires once', () => {
    const level = room(grid, [card([hidden])])
    const list = createAmbushes(level)
    const run = (keys: string[]) =>
      releaseAmbushes(list, level, [], player, new Set(keys), mulberry32(1))
    expect(run([])).toEqual([])
    expect(run(['red']).map((e) => [e.def.id, e.x, e.z])).toEqual([['grub', 18.5, 2.5]])
    expect(run(['red'])).toEqual([])
  })

  it('fires on a door opening', () => {
    const level = room(
      ['#####', '#.D.#', '#...#', '#####'],
      [{ on: { door: { x: 2, z: 1 } }, creatures: ['grub'], vents: [{ x: 1.5, z: 2.5 }] }],
    )
    const far = { x: 40, z: 40 }
    expect(release(level, far)).toEqual([])
    level.cells.find((c) => c.door)!.open = true
    expect(release(level, far)).toHaveLength(1)
  })

  it('fires on the player walking into a room', () => {
    const level = room(grid, [
      { on: { room: { x0: 8, z0: 1, x1: 9, z1: 1 } }, creatures: ['grub'], vents: [hidden] },
    ])
    expect(release(level, { x: 7.9, z: 1.5 }, [])).toEqual([])
    expect(release(level, { x: 8.1, z: 1.5 }, [])).toHaveLength(1)
  })

  it('never uses a vent the player can see within reach of sight', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const level = room(grid, [card([open, hidden])])
      const out = releaseAmbushes(
        createAmbushes(level),
        level,
        [],
        player,
        new Set(['red']),
        mulberry32(seed),
      )
      expect(out.map((e) => e.x)).toEqual([hidden.x])
    }
  })

  it('uses a vent in plain line that is too far off to be seen', () => {
    const vent = { x: player.x + VENT_SIGHT + 1, z: 1.5 }
    expect(release(room(grid, [card([vent])]))).toHaveLength(1)
  })

  it('holds back while every vent is watched, and comes once they are not', () => {
    const level = room(grid, [card([open])])
    const list = createAmbushes(level)
    const at = (p: { x: number; z: number }) =>
      releaseAmbushes(list, level, [], p, new Set(['red']), mulberry32(1))
    expect(at(player)).toEqual([])
    expect(at({ x: 18.5, z: 2.5 })).toHaveLength(1)
  })

  it('lets out one creature a vent at a time', () => {
    const level = room(grid, [card([hidden], ['grub', 'spitter'])])
    const list = createAmbushes(level)
    const enemies: Enemy[] = []
    const run = () => {
      const out = releaseAmbushes(list, level, enemies, player, new Set(['red']), mulberry32(1))
      enemies.push(...out)
      return out.map((e) => e.def.id)
    }
    expect(run()).toEqual(['grub'])
    expect(run()).toEqual([])
    enemies[0].x = 10
    enemies[0].z = 1.5
    expect(run()).toEqual(['spitter'])
  })

  it('sends out creatures that know where the player is and count as kills', () => {
    const [grub] = release(room(grid, [card([hidden])]))
    expect(isUnaware(grub.mind)).toBe(false)
    expect([grub.goalX, grub.goalZ]).toEqual([player.x, player.z])
    expect(isAlive(grub.mind)).toBe(true)
    expect(countsAsKill(grub)).toBe(true)
  })
})

describe('the creature update', () => {
  it('reports hatchlings and ambushers as arrivals, and no growl from a clutch', () => {
    const level = room(
      ['##########', '#........#', '########.#', '##########'],
      [{ on: { key: 'red' }, creatures: ['spitter'], vents: [{ x: 8.5, z: 2.5 }] }],
    )
    const enemies = [spawnEnemy('clutch', 5.5, 1.5)]
    // A hit that staggers it wakes it, and waking is what makes a creature growl.
    hitEnemy(enemies[0], 1, 0, 1.5, 1.5, () => 0)
    const world = {
      level,
      enemies,
      player: { x: 1.5, z: 1.5 },
      playerRadius: PLAYER_RADIUS,
      health: createHealth(),
      globs: new Globs(),
      rng: mulberry32(1),
      ambush: { list: createAmbushes(level), keys: new Set(['red']) },
    }
    const arrived: string[] = []
    for (let t = 0; t < 9; t += STEP) {
      for (const event of updateCreatures(world, STEP)) {
        if (event.kind === 'spawn') {
          enemies.push(event.enemy)
          arrived.push(event.enemy.def.id)
        }
        expect(event.kind === 'alert' && event.enemy.def.rooted).toBeFalsy()
      }
    }
    expect(arrived).toEqual(['spitter', 'grub'])
  })
})
