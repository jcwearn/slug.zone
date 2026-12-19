import { beforeAll, describe, expect, it } from 'vitest'
import { PLAYER_RADIUS } from '../engine/collision.ts'
import { mulberry32 } from '../engine/math.ts'
import { createHealth } from '../player/health.ts'
import { createSim } from '../sim/world.ts'
import { WEAPONS } from '../weapons/definitions.ts'
import { parseLevel, type Level } from '../world/level.ts'
import { CELLAR } from '../world/cellar.fixture.ts'
import HALL from '../world/levels/e1m1.ts'
import { updateCreatures } from './creatures.ts'
import { ENEMIES } from './definitions.ts'
import {
  burstChain,
  hitEnemy,
  makeNoise,
  separateEnemies,
  spawnEnemy,
  type Enemy,
} from './enemy.ts'
import { isDoorway, routineMove } from './habits.ts'
import { Globs } from './projectiles.ts'
import { inArea } from './territory.ts'
import { FLOORS } from '../world/floors.fixture.ts'

/**
 * The own-business plan: what each creature does before it notices anyone, and
 * the Brute that sleeps through it.
 */

const STEP = 1 / 60

const room = (grid: string[]) =>
  parseLevel({
    ...CELLAR,
    ambushes: [],
    grid,
    entities: [{ type: 'player', x: 1.5, z: 1.5 }],
  })

/** A corridor along row 1, `length` cells of floor. */
const corridor = (length: number) =>
  room(['#'.repeat(length + 2), '#' + '.'.repeat(length) + '#', '#'.repeat(length + 2)])

const world = (level: Level, enemies: Enemy[], x: number, z = 1.5) => ({
  level,
  enemies,
  player: { x, z, push: null },
  playerRadius: PLAYER_RADIUS,
  health: createHealth(),
  globs: new Globs(),
  rng: mulberry32(1),
})

/** A level's placed creatures, left alone: nobody is anywhere they could see. */
function undisturbed(
  source: (typeof FLOORS)[number],
  seed: number,
  each: (e: Enemy, all: Enemy[]) => void,
) {
  const level = parseLevel(source)
  const { enemies } = createSim(level, seed)
  const w = world(level, enemies, -100, -100)
  for (let i = 0; i < 60 / STEP; i++) {
    updateCreatures(w, STEP)
    for (const enemy of w.enemies) if (enemy.def.routine) each(enemy, w.enemies)
  }
  return { level, enemies: w.enemies.filter((e) => e.def.routine) }
}

const SEEDS = [1, 2, 3, 4]

describe.each(FLOORS.map((l) => [l.id, l] as const))('the routines of %s', (_id, source) => {
  const level = parseLevel(source)
  const strayed: string[] = []
  const inDoorways: string[] = []
  const walkers = new Set<Enemy>()
  const movers = new Set<Enemy>()

  beforeAll(() => {
    for (const seed of SEEDS) {
      const last = new Map<Enemy, { x: number; z: number }>()
      const waited = new Map<Enemy, boolean>()
      const pausedInDoorway = new Map<Enemy, boolean>()
      undisturbed(source, seed, (e, all) => {
        const at = `${e.def.id} at ${e.x.toFixed(1)},${e.z.toFixed(1)}, seed ${seed}`
        if (!inArea(level, e.area, e.postX, e.postZ, e.x, e.z)) strayed.push(at)
        const before = last.get(e)
        const standing = before !== undefined && Math.hypot(e.x - before.x, e.z - before.z) < 1e-4
        const away = Math.hypot(e.x - e.postX, e.z - e.postZ)
        const wait = e.stroll?.wait ?? 0
        if (wait > 0 && !(waited.get(e) ?? false))
          pausedInDoorway.set(e, isDoorway(level, Math.floor(e.x), Math.floor(e.z)))
        waited.set(e, wait > 0)
        const touching = (o: Enemy) =>
          o !== e && Math.hypot(o.x - e.x, o.z - e.z) < o.def.radius + e.def.radius + 0.05
        // A pause is the routine's own choice and is excused only if it began on legal ground
        // and a body beside it then squeezed the creature into the doorway. A creature that is
        // not pausing is walking, and one touching another body is waiting for it to move.
        const held = all.some(touching) && (wait > 0 ? pausedInDoorway.get(e) === false : true)
        if (standing && !held && away > 0.5 && isDoorway(level, Math.floor(e.x), Math.floor(e.z))) {
          inDoorways.push(at)
        }
        if (e.def.routine?.kind !== 'sleep') walkers.add(e)
        if (away > 0.5) movers.add(e)
        last.set(e, { x: e.x, z: e.z })
      })
    }
  })

  it('keep every creature inside its area for a minute', () => {
    expect(strayed.slice(0, 3)).toEqual([])
  })

  it('never leave one standing in a doorway', () => {
    expect(inDoorways.slice(0, 3)).toEqual([])
  })

  it('take most of those that are awake off their posts', () => {
    expect(movers.size).toBeGreaterThan(walkers.size / 2)
  })
})

describe('a routine', () => {
  // Fixed spots, so that only the routine's own draws can differ between seeds.
  const hall = parseLevel({
    ...CELLAR,
    ambushes: [],
    grid: ['############', '#..........#', '#..........#', '#..........#', '############'],
    entities: [
      { type: 'player', x: 1.5, z: 1.5 },
      { type: 'grub', x: 8.5, z: 2.5 },
      { type: 'grub', x: 9.5, z: 2.5 },
    ],
  })

  const walked = (seed: number) => {
    const { enemies } = createSim(hall, seed)
    const w = world(hall, enemies, -100, -100)
    return Array.from({ length: 30 / STEP }, () => {
      updateCreatures(w, STEP)
      return w.enemies.map((e) => [e.x, e.z, e.facing])
    })
  }

  it('is the same walk on the same seed, and another on another', () => {
    const first = walked(5)
    expect(walked(5)).toEqual(first)
    expect(walked(6)).not.toEqual(first)
  })
})

describe('isDoorway', () => {
  // Two rooms side by side with a door between them.
  const level = room([
    '###########',
    '#....#....#',
    '#....D....#',
    '#....#....#',
    '#....#....#',
    '#....#....#',
    '###########',
  ])
  const at = (x: number, z: number) => isDoorway(level, x, z)

  it('holds for a door and the floor beside it', () => {
    expect([at(5, 2), at(4, 2), at(6, 2)]).toEqual([true, true, true])
  })

  it('does not hold for open floor in a room', () => {
    expect([at(2, 3), at(8, 4), at(1, 1)]).toEqual([false, false, false])
  })

  it('holds for a gap one cell wide', () => {
    const gap = room(['#####', '#...#', '##.##', '#...#', '#####'])
    expect([isDoorway(gap, 2, 2), isDoorway(gap, 2, 1)]).toEqual([true, false])
  })
})

describe('a routine with nowhere to go', () => {
  it('goes on grazing where a Grub stands in a one-cell corridor', () => {
    const level = corridor(1)
    const grub = spawnEnemy('grub', 1.5, 1.5, { level, seed: 3 })
    for (let i = 0; i < 20 / STEP; i++) {
      expect(routineMove(grub, level, STEP)?.doing).toBe('graze')
    }
  })

  it('keeps a Slimebloat drifting through every arrival', () => {
    const level = room(['########', '#......#', '#......#', '########'])
    const bloat = spawnEnemy('slimebloat', 3.5, 1.5, { level, seed: 3 })
    let arrivals = 0
    let at = bloat.stroll?.goal
    for (let i = 0; i < 60 / STEP; i++) {
      const move = routineMove(bloat, level, STEP)
      expect(move?.doing).toBe('drift')
      if (move?.heading) {
        bloat.x += move.heading.x * move.speed * STEP
        bloat.z += move.heading.z * move.speed * STEP
      }
      if (bloat.stroll?.goal !== at) arrivals++
      at = bloat.stroll?.goal
    }
    expect(arrivals).toBeGreaterThan(1)
  })
})

describe('a sleeper among creatures walking past', () => {
  it('is not shoved along, and the one walking past gives way instead', () => {
    const level = corridor(10)
    const brute = spawnEnemy('brute', 5.5, 1.5, { level })
    const grub = spawnEnemy('grub', 5.6, 1.5)
    expect(brute.mind.asleep).toBe(true)
    for (let i = 0; i < 30; i++) separateEnemies([brute, grub], level)
    expect([brute.x, brute.z]).toEqual([5.5, 1.5])
    expect(Math.hypot(grub.x - brute.x, grub.z - brute.z)).toBeGreaterThanOrEqual(
      brute.def.radius + grub.def.radius - 1e-6,
    )
  })
})

describe('a creature its level holds in place', () => {
  it('stays at its post for a minute', () => {
    // The hand-built cellar's grubs graze, so one of them held is the difference.
    const grubs = HALL.entities.filter((e) => e.type === 'grub')
    const held = { ...grubs[0], or: undefined, holds: true }
    const source = { ...HALL, entities: HALL.entities.map((e) => (e === grubs[0] ? held : e)) }
    const places = new Set<string>()
    undisturbed(source, 1, (e) => {
      if (e.postX === held.x && e.postZ === held.z) places.add(`${e.x},${e.z}`)
    })
    expect([...places]).toEqual([`${held.x},${held.z}`])
  })

  it('is the only one of its type that stays, where the rest wander', () => {
    const grubs = HALL.entities.filter((e) => e.type === 'grub')
    const loose = { ...grubs[0], or: undefined }
    const source = { ...HALL, entities: HALL.entities.map((e) => (e === grubs[0] ? loose : e)) }
    const wandered = new Set<string>()
    undisturbed(source, 1, (e) => {
      if (e.postX === grubs[0].x && e.postZ === grubs[0].z) wandered.add(`${e.x},${e.z}`)
    })
    expect(wandered.size).toBeGreaterThan(1)
  })
})

describe('a sleeping Brute', () => {
  const near = ENEMIES.brute.routine as { kind: 'sleep'; within: number }
  const noise = WEAPONS.saltshaker.noise

  /** Facing east along a corridor, with the player `cells` down it. */
  function sleeper(cells: number, ...company: Enemy[]) {
    const level = corridor(30)
    const brute = spawnEnemy('brute', 2.5, 1.5, { level, angle: -Math.PI / 2 })
    const w = world(level, [brute, ...company], 2.5 + cells)
    const run = (seconds: number) => {
      for (let i = 0; i < seconds / STEP; i++) updateCreatures(w, STEP)
    }
    return { level, brute, run }
  }

  it('sleeps on with the player in plain view beyond arm of it', () => {
    const { brute, run } = sleeper(near.within + 1.5)
    run(10)
    expect(brute.mind.state).toBe('idle')
    expect(brute.x).toBe(2.5)
  })

  it('wakes on seeing the player close', () => {
    const { brute, run } = sleeper(near.within - 1)
    run(3)
    expect(brute.mind.state).not.toBe('idle')
  })

  it('sleeps through a shot from across the level', () => {
    const { level, brute } = sleeper(noise)
    makeNoise([brute], level, 2.5 + noise, 1.5, noise)
    expect(brute.mind.state).toBe('idle')
  })

  it('wakes on a shot near it, and goes to look', () => {
    const { level, brute } = sleeper(noise)
    makeNoise([brute], level, 2.5 + noise / 2, 1.5, noise)
    expect(brute.mind.state).toBe('investigate')
  })

  it('wakes on a hit', () => {
    const { brute } = sleeper(20)
    hitEnemy(brute, 1, 0, 22.5, 1.5, () => 1)
    expect(brute.mind.state).toBe('chase')
  })

  it('wakes when a Slimebloat bursts beside it', () => {
    const bloat = spawnEnemy('slimebloat', 3.5, 1.5)
    const { brute } = sleeper(20)
    hitEnemy(bloat, 1000, 1, 2.5, 1.5, () => 1)
    burstChain(bloat, [brute], () => 1)
    expect(brute.mind.state).toBe('chase')
  })

  it('sleeps through the call of a Grub that has seen the player', () => {
    const level = corridor(30)
    // Between the Brute and the player, and looking at the player.
    const grub = spawnEnemy('grub', 6.5, 1.5, { level, angle: -Math.PI / 2 })
    grub.braved = true
    const { brute, run } = sleeper(12, grub)
    run(3)
    expect(grub.mind.state).toBe('chase')
    expect(brute.mind.state).toBe('idle')
  })
})
