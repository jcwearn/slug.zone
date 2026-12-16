import { describe, expect, it } from 'vitest'
import { Globs } from '../enemies/projectiles.ts'
import { makeNoise, spawnEnemy } from '../enemies/enemy.ts'
import { findCover } from '../enemies/habits.ts'
import { cellOf, pathsFor } from '../enemies/paths.ts'
import {
  GATE,
  LEAF,
  PLAYER_RADIUS,
  hasLineOfSight,
  moveWithCollision,
  raycast,
  solidAt,
} from '../engine/collision.ts'
import { createSim, type SimWorld } from '../sim/world.ts'
import { generateLevelOne } from '../rooms/generate.ts'
import { Puddles } from '../weapons/puddles.ts'
import { Droplets } from '../weapons/droplets.ts'
import { explode } from '../weapons/blast.ts'
import { WEAPONS } from '../weapons/definitions.ts'
import { hallwayLamps } from './lightgrid.ts'
import { parseLevel, type Cell } from './level.ts'

/**
 * What a hallway's door and bars are to everything that moves, flies or looks. One doorway of
 * a real generated floor: `c` its middle and `h` the step from the barred end to the door's.
 * The bars are 0.08 deep and the door 0.125, against a cell that is one unit.
 */

interface Hall {
  world: SimWorld
  cell: Cell
  c: { x: number; z: number }
  h: { dx: number; dz: number }
}

function hallway(): Hall {
  const world = createSim(parseLevel(generateLevelOne(7).source), 7)
  const plan = world.level.plan!
  const spec = plan.doors.find((d) => d.a === plan.start || d.b === plan.start)!
  const cell = world.level.cells[spec.z * world.level.width + spec.x]
  return { world, cell, c: { x: spec.x + 0.5, z: spec.z + 0.5 }, h: cell.hall! }
}

/** The point `along` cells from the middle toward the door's end. */
const at = ({ c, h }: Hall, along: number) => ({ x: c.x + h.dx * along, z: c.z + h.dz * along })
const along = ({ c, h }: Hall, p: { x: number; z: number }) =>
  (p.x - c.x) * h.dx + (p.z - c.z) * h.dz

const level = (hall: Hall) => hall.world.level

const set = (hall: Hall, leaf: boolean, bars: boolean) => {
  hall.cell.leafShut = leaf
  hall.cell.open = !leaf
  hall.cell.gateShut = bars
}

describe('a hallway at the start of a generated floor', () => {
  it('has the bars at the end the player reaches first and a thin door at the other', () => {
    const hall = hallway()
    set(hall, true, true)
    const lvl = level(hall)
    const bars = at(hall, -(0.5 - GATE / 2))
    const door = at(hall, 0.5 - LEAF / 2)
    expect(solidAt(lvl, bars.x, bars.z), 'bars').toBe(true)
    expect(solidAt(lvl, door.x, door.z), 'door').toBe(true)
    expect(solidAt(lvl, hall.c.x, hall.c.z), 'the hallway between').toBe(false)
    // The start room is the one the player reaches first: the bars face it.
    const plan = level(hall).plan!
    const outside = at(hall, -1)
    expect(plan.rooms[plan.start].cells).toContain(
      Math.floor(outside.z) * level(hall).width + Math.floor(outside.x),
    )
  })
})

describe('a shut door or bars stop', () => {
  it('a body walking along the hallway, short of the thin face', () => {
    const hall = hallway()
    const from = at(hall, -0.1)
    set(hall, true, false)
    const forward = moveWithCollision(level(hall), from.x, from.z, hall.h.dx * 2, hall.h.dz * 2)
    expect(along(hall, forward)).toBeCloseTo(0.5 - LEAF - PLAYER_RADIUS, 3)

    set(hall, false, true)
    const back = moveWithCollision(level(hall), from.x, from.z, -hall.h.dx * 2, -hall.h.dz * 2)
    expect(along(hall, back)).toBeCloseTo(-0.5 + GATE + PLAYER_RADIUS, 3)

    set(hall, false, false)
    const free = moveWithCollision(level(hall), from.x, from.z, hall.h.dx * 2, hall.h.dz * 2)
    expect(along(hall, free) - along(hall, from)).toBeCloseTo(2, 5)
  })

  it('a shot, at the face of the door or the bars and not before', () => {
    const hall = hallway()
    const from = at(hall, -1.5)
    set(hall, true, false)
    const door = raycast(level(hall), from.x, from.z, hall.h.dx, hall.h.dz, 10)
    expect(door!.distance).toBeCloseTo(2 - LEAF, 5)

    set(hall, false, true)
    const farEnd = at(hall, 1.5)
    const bars = raycast(level(hall), farEnd.x, farEnd.z, -hall.h.dx, -hall.h.dz, 10)
    expect(bars!.distance).toBeCloseTo(2 - GATE, 5)

    set(hall, false, false)
    expect(raycast(level(hall), from.x, from.z, hall.h.dx, hall.h.dz, 3)).toBeNull()
  })

  it('sight', () => {
    const hall = hallway()
    const a = at(hall, -1.5)
    const b = at(hall, 1.5)
    set(hall, false, false)
    expect(hasLineOfSight(level(hall), a.x, a.z, b.x, b.z)).toBe(true)
    set(hall, true, false)
    expect(hasLineOfSight(level(hall), a.x, a.z, b.x, b.z)).toBe(false)
    set(hall, false, true)
    expect(hasLineOfSight(level(hall), a.x, a.z, b.x, b.z)).toBe(false)
  })

  it('a glob, which bursts on the door rather than reaching the other side', () => {
    const hall = hallway()
    const from = at(hall, -0.3)
    const to = at(hall, 2)
    const fly = () => {
      const globs = new Globs()
      const glob = globs.spawn(from.x, from.z, 1.2, to.x, to.z, 1.2, 5, 5)!
      for (let t = 0; t < 0.5; t += 1 / 60)
        globs.step(level(hall), 1 / 60, 99, 99, PLAYER_RADIUS, 4)
      return along(hall, glob)
    }
    set(hall, false, false)
    expect(fly(), 'an open hallway').toBeGreaterThan(0.6)
    set(hall, true, false)
    expect(fly()).toBeLessThan(0.5)
  })

  it('a block, brine and a glob at their real speeds, from every offset a tick can land on', () => {
    const hall = hallway()
    const s = level(hall).cellSize
    const speeds = [
      { name: 'block', speed: WEAPONS.saltlick.lob!.speed },
      { name: 'brine', speed: WEAPONS.icemelter.droplet!.speed },
    ]
    for (const shut of [
      { leaf: true, bars: false, end: 0.5 - LEAF },
      { leaf: false, bars: true, end: -(0.5 - GATE) },
    ]) {
      set(hall, shut.leaf, shut.bars)
      for (const { name, speed } of speeds) {
        // One tick of travel is longer than the door is deep, so the start
        // offsets must cover a whole tick's worth of phases.
        for (let phase = 0; phase < 24; phase++) {
          const start = shut.leaf ? -1.2 - phase * 0.025 : 1.2 + phase * 0.025
          const p = at(hall, start)
          const pool = new Droplets()
          const d = pool.items[0]
          d.active = true
          d.x = p.x * s
          d.z = p.z * s
          d.y = 1.2
          d.vx = hall.h.dx * (shut.leaf ? 1 : -1) * speed
          d.vz = hall.h.dz * (shut.leaf ? 1 : -1) * speed
          d.vy = 0
          d.gravity = 0
          d.damage = 1
          d.life = 5
          for (let t = 0; t < 120 && d.active; t++) pool.step(level(hall), 1 / 60, [])
          const reached = along(hall, { x: d.x / s, z: d.z / s })
          const past = shut.leaf ? reached > shut.end : reached < shut.end
          expect(past, `${name} from ${start} stopped at ${reached}`).toBe(false)
        }
      }
    }
  })

  it('a glob at every phase of its flight against the door and the bars', () => {
    const hall = hallway()
    for (const shut of [
      { leaf: true, bars: false, from: -1.3, to: 1.5, past: (a: number) => a > 0.5 - LEAF },
      { leaf: false, bars: true, from: 1.3, to: -1.5, past: (a: number) => a < -(0.5 - GATE) },
    ]) {
      set(hall, shut.leaf, shut.bars)
      for (let phase = 0; phase < 20; phase++) {
        const a = at(hall, shut.from + (shut.from < 0 ? -1 : 1) * phase * 0.01)
        const b = at(hall, shut.to)
        const globs = new Globs()
        const glob = globs.spawn(a.x, a.z, 1.2, b.x, b.z, 1.2, 5, 5)!
        glob.vx *= 4
        glob.vz *= 4
        for (let t = 0; t < 60 && glob.active; t++)
          globs.step(level(hall), 1 / 60, 99, 99, PLAYER_RADIUS, 4)
        expect(shut.past(along(hall, glob)), `phase ${phase} ended at ${along(hall, glob)}`).toBe(
          false,
        )
      }
    }
  })

  it('a blast, which a wall between puts out', () => {
    const hall = hallway()
    const blast = at(hall, -0.4)
    const target = at(hall, 1.2)
    const hurt = () => {
      const e = spawnEnemy('grub', target.x, target.z)
      explode(WEAPONS.saltlick, level(hall), blast.x, blast.z, [e], () => 0.5)
      return e.mind.hp < e.def.hp
    }
    set(hall, false, false)
    expect(hurt(), 'an open hallway').toBe(true)
    set(hall, true, false)
    expect(hurt()).toBe(false)
  })

  it('a Spitter looking for cover, which is never found past fallen bars', () => {
    const hall = hallway()
    const spitter = at(hall, -2)
    const player = at(hall, -2.5)
    const enemy = spawnEnemy('spitter', spitter.x, spitter.z)
    set(hall, false, true)
    const cover = findCover(level(hall), enemy, player.x, player.z, 6)
    const inside = cover ? along(hall, cover.cover) : null
    expect(inside === null || inside < -0.5, `cover at ${inside} cells into the hallway`).toBe(true)
  })

  it('a puddle, which burns only what it has a clear line to', () => {
    const hall = hallway()
    const burns = (puddleAt: number, creatureAt: number) => {
      const p = at(hall, puddleAt)
      const c = at(hall, creatureAt)
      const puddles = new Puddles()
      puddles.add(p.x, p.z, 5)
      const creature = spawnEnemy('grub', c.x, c.z)
      puddles.step(level(hall), 1 / 60, [creature])
      return creature.mind.brine > 0
    }
    set(hall, false, false)
    expect(burns(0.2, 0.8), 'an open hallway').toBe(true)
    set(hall, true, false)
    expect(burns(0.2, 0.8), 'behind the shut door').toBe(false)
    expect(burns(0.2, -0.1), 'in the same hallway').toBe(true)
    set(hall, false, true)
    expect(burns(-0.2, -0.8), 'behind the fallen bars').toBe(false)
  })

  it('a creature walking, and a shot it would hear', () => {
    const hall = hallway()
    const near = at(hall, -1.5)
    const far = at(hall, 1.5)
    const reach = () => pathsFor(level(hall)).toward(cellOf(level(hall), far.x, far.z))
    const nearCell = cellOf(level(hall), near.x, near.z)
    set(hall, false, false)
    expect(reach()[nearCell]).toBeGreaterThanOrEqual(0)
    set(hall, true, false)
    expect(reach()[nearCell], 'through a shut door').toBe(-1)
    // Open to `isSolid`, since the cell itself is no wall, so only `edgeShut` stops this one.
    set(hall, false, true)
    expect(reach()[nearCell], 'through fallen bars').toBe(-1)

    const heard = () => {
      const listener = spawnEnemy('grub', far.x, far.z)
      makeNoise([listener], level(hall), near.x, near.z, 20)
      return listener.mind.state !== 'idle' || listener.goalX !== listener.postX
    }
    set(hall, false, false)
    expect(heard(), 'an open hallway').toBe(true)
    set(hall, true, false)
    expect(heard(), 'through a shut door').toBe(false)
    set(hall, false, true)
    expect(heard(), 'through fallen bars').toBe(false)
  })
})

describe('the exit seal of a generated floor', () => {
  it('is a thin door with a lamp of its own and no bars', () => {
    const world = createSim(parseLevel(generateLevelOne(7).source), 7)
    const seals = world.level.cells.filter((c) => c.door?.seal)
    expect(seals.length).toBeGreaterThan(0)
    for (const seal of seals) {
      expect(seal.hall, 'no hallway on the seal').toBeDefined()
      expect(seal.leafShut).toBe(true)
      expect(seal.gateShut).toBe(false)
    }
    const lamps = hallwayLamps(world.level)
    for (const cell of [
      ...seals,
      ...world.level.plan!.doors.map((d) => world.level.cells[d.z * world.level.width + d.x]),
    ]) {
      expect(
        lamps.some((l) => l.cellX === cell.x && l.cellZ === cell.z),
        `lamp at ${cell.x},${cell.z}`,
      ).toBe(true)
    }
  })
})
