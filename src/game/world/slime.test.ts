import { describe, expect, it } from 'vitest'
import { ENEMIES, NESTS } from '../enemies/definitions.ts'
import { spawnEnemy, type Enemy } from '../enemies/enemy.ts'
import { GATE, LEAF, circleFits, moveWithCollision, solidAt } from '../engine/collision.ts'
import { generateLevel } from '../rooms/generate.ts'
import { createSim } from '../sim/world.ts'
import { FLOORS } from './floors.fixture.ts'
import { parseLevel } from './level.ts'
import { SLIME_TEXELS, SLIME_WIDTH, SlimeTrails } from './slime.ts'
import { SLIME_SECONDS } from './slimefilm.ts'

/**
 * Slime trails are picture only, so what is held here is the map's own contract: when each
 * point dries, that trails never add up, how wide they are, who lays them, and that no film
 * lies where a body cannot be. The SLZ-95 plan is the source of every figure.
 */

const level = parseLevel(FLOORS[0])
const TEXEL = 1 / SLIME_TEXELS

/** Every texel centre with film left, as grid coordinates and seconds. */
function wet(slime: SlimeTrails): { x: number; z: number; left: number }[] {
  const out = []
  for (let i = 0; i < slime.dryAt.length; i++) {
    const left = slime.dryAt[i] - slime.clock
    if (left <= 0) continue
    out.push({
      x: ((i % slime.width) + 0.5) * TEXEL,
      z: (Math.floor(i / slime.width) + 0.5) * TEXEL,
      left,
    })
  }
  return out
}

/** A creature of `type` that has been seen once at (x, z), so its next move is laid. */
function walker(slime: SlimeTrails, type: string, x: number, z: number): Enemy {
  const enemy = spawnEnemy(type, x, z)
  slime.step(0, [enemy])
  return enemy
}

/** Move it `dx` along x in the small steps a tick makes, stepping the map each time. */
function crawl(slime: SlimeTrails, enemy: Enemy, dx: number, dt = 1 / 60): void {
  const steps = Math.round(Math.abs(dx) / 0.05)
  for (let i = 0; i < steps; i++) {
    enemy.x += dx / steps
    slime.step(dt, [enemy])
  }
}

describe('how long a trail lasts', () => {
  it('dries at the fade time in the middle and at 45% of it at the very edge', () => {
    const slime = new SlimeTrails(level)
    slime.lay(10, 10, 10, 10, 0.3)
    const points = wet(slime)
    const longest = Math.max(...points.map((p) => p.left))
    const shortest = Math.min(...points.map((p) => p.left))
    expect(longest).toBeGreaterThan(SLIME_SECONDS * 0.99)
    expect(longest).toBeLessThanOrEqual(SLIME_SECONDS)
    // Every wet texel is inside the edge, where the quadratic has not yet reached 0.45.
    expect(shortest).toBeGreaterThan(SLIME_SECONDS * 0.45)
    expect(shortest).toBeLessThan(SLIME_SECONDS * 0.55)
  })

  it('dries from its edges inward and is gone at twenty seconds, however it is stepped', () => {
    const slime = new SlimeTrails(level)
    slime.lay(10, 10, 10.5, 10, 0.3)
    const counts = [wet(slime).length]
    for (const gap of [12, 6, 2]) {
      slime.step(gap, [])
      counts.push(wet(slime).length)
    }
    // The rim is dry first (it lasts at least 9 seconds), until nothing is left at twenty.
    expect(counts[1]).toBeLessThan(counts[0])
    expect(counts[2]).toBeLessThan(counts[1])
    expect(counts[2]).toBeGreaterThan(0)
    expect(counts[3]).toBe(0)
    // The same clock in ticks of a sixtieth, which is what the game steps.
    const ticked = new SlimeTrails(level)
    ticked.lay(10, 10, 10.5, 10, 0.3)
    for (let i = 0; i < 18 * 60; i++) ticked.step(1 / 60, [])
    expect(wet(ticked).length).toBeGreaterThan(0)
    for (let i = 0; i < 2 * 60; i++) ticked.step(1 / 60, [])
    expect(wet(ticked)).toHaveLength(0)
  })

  it('does not dry while the game is not stepped', () => {
    const slime = new SlimeTrails(level)
    slime.lay(10, 10, 10.5, 10, 0.3)
    const left = slime.secondsLeft(10.2, 10)
    expect(slime.secondsLeft(10.2, 10)).toBe(left)
    expect(left).toBeGreaterThan(SLIME_SECONDS * 0.9)
  })
})

describe('trails that cross', () => {
  it('keep the later time and never shorten a point already wet', () => {
    const slime = new SlimeTrails(level)
    slime.lay(10, 10, 11, 10, 0.3)
    slime.step(5, [])
    const before = Float32Array.from(slime.dryAt)
    // Across the first, then along its edge, where a fresh rim would dry sooner than the old middle.
    slime.lay(10.5, 9.5, 10.5, 10.5, 0.3)
    slime.lay(10, 10.15, 11, 10.15, 0.3)
    // One assertion: a million of them would take seconds.
    expect(slime.dryAt.findIndex((v, i) => v < before[i])).toBe(-1)
    // The crossing is as wet as a fresh trail, not twice as wet.
    expect(slime.secondsLeft(10.5, 10)).toBeGreaterThan(SLIME_SECONDS * 0.95)
    expect(slime.secondsLeft(10.5, 10)).toBeLessThanOrEqual(SLIME_SECONDS)
  })

  it('make the same film in either order', () => {
    const a = new SlimeTrails(level)
    a.lay(10, 10, 11, 10, 0.3)
    a.lay(10.5, 9.5, 10.5, 10.5, 0.3)
    const b = new SlimeTrails(level)
    b.lay(10.5, 9.5, 10.5, 10.5, 0.3)
    b.lay(10, 10, 11, 10, 0.3)
    expect(Array.from(a.dryAt)).toEqual(Array.from(b.dryAt))
  })
})

describe('how wide a trail is', () => {
  /** Full width across the middle of a long straight trail, in cells. */
  function width(type: string): number {
    const slime = new SlimeTrails(level)
    const enemy = walker(slime, type, 5, 10)
    crawl(slime, enemy, 3)
    const x = 6.5
    const column = wet(slime).filter((p) => Math.abs(p.x - x) < TEXEL / 2 + 1e-9)
    const zs = column.map((p) => p.z)
    return Math.max(...zs) - Math.min(...zs) + TEXEL
  }

  it.each(Object.keys(ENEMIES))(
    'follows the body of a %s, up to 0.73 of its radius a side',
    (type) => {
      const radius = ENEMIES[type].radius
      const across = width(type)
      expect(across).toBeLessThanOrEqual(2 * radius * 0.73 + TEXEL)
      // The edge only ever wavers down to 0.47 of the radius.
      expect(across).toBeGreaterThanOrEqual(2 * radius * SLIME_WIDTH * 0.78 - TEXEL)
    },
  )

  it('is more than twice as wide behind the Matriarch as behind a Grub', () => {
    expect(width('matriarch')).toBeGreaterThan(2 * width('grub'))
  })
})

describe('who lays slime', () => {
  it('lays nothing for a creature standing still or seen for the first time', () => {
    const slime = new SlimeTrails(level)
    const enemy = spawnEnemy('grub', 8, 8)
    slime.step(1, [enemy])
    slime.step(1, [enemy])
    expect(wet(slime)).toHaveLength(0)
  })

  it('lays for every creature that moves, hatchlings and the brood included', () => {
    for (const type of Object.keys(ENEMIES)) {
      const slime = new SlimeTrails(level)
      const enemy = walker(slime, type, 5, 10)
      enemy.parent = enemy
      crawl(slime, enemy, 1)
      expect(wet(slime).length, type).toBeGreaterThan(0)
    }
  })

  it('lays nothing for a rooted nest, even moved', () => {
    for (const type of Object.keys(NESTS)) {
      const slime = new SlimeTrails(level)
      const enemy = walker(slime, type, 5, 10)
      crawl(slime, enemy, 1)
      expect(wet(slime), type).toHaveLength(0)
    }
  })

  it('stops laying the moment a creature dies, and the trail it left goes on fading', () => {
    const slime = new SlimeTrails(level)
    const enemy = walker(slime, 'grub', 5, 10)
    crawl(slime, enemy, 1)
    const there = slime.secondsLeft(5.5, 10)
    expect(there).toBeGreaterThan(0)
    enemy.mind.state = 'dying'
    const count = wet(slime).length
    crawl(slime, enemy, 1)
    expect(wet(slime)).toHaveLength(count)
    expect(slime.secondsLeft(6.5, 10)).toBe(0)
    expect(slime.secondsLeft(5.5, 10)).toBeLessThan(there)
    expect(slime.secondsLeft(5.5, 10)).toBeGreaterThan(0)
  })

  it('leaves a gap where a Spitter hops, and goes on from where it lands', () => {
    const slime = new SlimeTrails(level)
    const enemy = walker(slime, 'spitter', 5, 10)
    enemy.hop = { x: 0, z: 0, time: 0.2 }
    crawl(slime, enemy, 1)
    expect(wet(slime)).toHaveLength(0)
    enemy.hop = null
    crawl(slime, enemy, 1)
    expect(slime.secondsLeft(6.5, 10)).toBeGreaterThan(0)
    // The stretch covered in the air stays bare.
    expect(slime.secondsLeft(5.5, 10)).toBe(0)
  })
})

describe('no film where a body cannot be', () => {
  /** Doorways of the first rooms of each floor, each with a hallway to press against. */
  const doorways = [0, 1, 2, 3, 4].flatMap((index) => {
    const world = createSim(parseLevel(generateLevel(index, 7).source), 7)
    const plan = world.level.plan!
    return plan.doors
      .filter((d) => d.a === plan.start || d.b === plan.start)
      .map((d) => ({ level: world.level, x: d.x, z: d.z }))
  })

  it('has a hallway to press against on every floor', () => {
    expect(doorways.length).toBeGreaterThanOrEqual(4)
  })

  it.each(doorways.map((d, i) => [i, d] as const))(
    'leaves none through a shut door or bars on doorway %i, for any creature, from either side',
    (_, door) => {
      const lvl = door.level
      const cell = lvl.cells[door.z * lvl.width + door.x]
      const { dx, dz } = cell.hall!
      cell.leafShut = true
      cell.open = false
      cell.gateShut = true
      const cx = door.x + 0.5
      const cz = door.z + 0.5
      const slime = new SlimeTrails(lvl)
      const tried = new Set<string>()
      for (const [type, def] of Object.entries(ENEMIES)) {
        for (const side of [-1, 1]) {
          for (const drift of [-0.6, 0, 0.6]) {
            slime.dryAt.fill(0)
            // From the room on `side`, walking into the hallway's end, sliding as it presses.
            // A body too big for the room's edge (the Matriarch) starts a little further in.
            const back = [1.2, 1.6, 2, 2.5].find((b) =>
              circleFits(lvl, cx + dx * side * b, cz + dz * side * b, def.radius),
            )
            if (back === undefined) continue
            const start = { x: cx + dx * side * back, z: cz + dz * side * back }
            let { x, z } = start
            const enemy = walker(slime, type, x, z)
            for (let i = 0; i < 150; i++) {
              const step = 0.04
              const move = moveWithCollision(
                lvl,
                x,
                z,
                -dx * side * step + dz * drift * step,
                -dz * side * step + dx * drift * step,
                def.radius,
              )
              x = move.x
              z = move.z
              enemy.x = x
              enemy.z = z
              slime.step(1 / 60, [enemy])
            }
            // Walking along the hallway's step, the bars are the first barrier from the near
            // side and the door's leaf from the far one.
            const toward = -side
            const wall = toward > 0 ? -(0.5 - GATE) : 0.5 - LEAF
            const points = wet(slime)
            const label = `${type} from ${side} drifting ${drift}`
            // A body wider than the hallway (the Matriarch) cannot move at all, so lays nothing.
            if (Math.hypot(x - start.x, z - start.z) < 0.1) continue
            tried.add(type)
            expect(points.length, `${label} left a trail`).toBeGreaterThan(0)
            for (const p of points) {
              const along = (p.x - cx) * dx + (p.z - cz) * dz
              const past = toward > 0 ? along > wall : along < wall
              expect(past, `${label}: film past the barrier at ${p.x},${p.z}`).toBe(false)
              expect(solidAt(lvl, p.x, p.z), `${label}: film in a solid at ${p.x},${p.z}`).toBe(
                false,
              )
            }
          }
        }
      }
      expect(tried.size, 'creatures pressed against it').toBeGreaterThanOrEqual(4)
    },
  )
})
