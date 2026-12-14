import { describe, expect, it } from 'vitest'
import { hasLineOfSight } from '../engine/collision.ts'
import { ENEMIES, NESTS } from '../enemies/definitions.ts'
import { ITEMS } from '../pickups/definitions.ts'
import { isSolid, parseLevel, type Level } from './level.ts'
import { REBUILT } from './rebuilt.ts'
import { rollEntities } from './roll.ts'
import { cellIndex, deadEnds, fastestFinish, SHOT_REACH, stepsFrom, walkable } from './routes.ts'
import type { EntitySpec, LevelSource, Spot } from './types.ts'

/**
 * The approved rules a rebuilt level holds. Each rule is a measure over a
 * level, checked on the level as shipped and again with the fault it is there
 * to catch put into a copy of it.
 */

const ROLLS = Array.from({ length: 16 }, (_, i) => i + 1)
/** Cells of walking within which a place counts as passed. */
const PASSED = 2
const FIRST_FIGHT = 10
const COMPANION_RANGE = 8

const isCreature = (e: EntitySpec) => e.type in ENEMIES
const spotsOf = (e: EntitySpec): Spot[] => [{ x: e.x, z: e.z }, ...(e.or ?? [])]
const spotName = (type: string, s: Spot) => `${type}@${s.x},${s.z}`

const rolled = (level: Level, seed: number): Level => ({
  ...level,
  entities: rollEntities(level, seed),
})

function gives(e: EntitySpec): boolean {
  if (e.type in NESTS) return true
  if (e.type !== 'pickup') return false
  const item = ITEMS[e.item!]
  return (
    item.effect.kind === 'weapon' ||
    item.effect.kind === 'armour' ||
    item.id === 'medkit' ||
    item.id.endsWith('key')
  )
}

/** Regions behind one cell that hold nothing worth going in for. */
function idleDeadEnds(level: Level): number[] {
  // Loot nothing but a secret panel leads to makes the panel worth the walk.
  const behindSecret = (cell: number) => {
    const beside = [-1, 1, -level.width, level.width]
    return beside.some((d) => {
      const panel = cell + d
      if (!level.cells[panel]?.secretWall) return false
      const hidden = stepsFrom(
        {
          ...level,
          cells: level.cells.map((c, i) => (i === cell ? { x: c.x, z: c.z, wall: 'brick' } : c)),
        },
        beside.map((b) => panel + b).filter((n) => n !== cell && walkable(level, n)),
      )
      return level.entities.some((e) => e.type === 'pickup' && hidden[cellIndex(level, e)] >= 0)
    })
  }
  return deadEnds(level)
    .filter(
      (end) =>
        !level.entities.some((e) => end.cells.has(cellIndex(level, e)) && gives(e)) &&
        ![...end.cells].some(behindSecret),
    )
    .map((end) => end.cut)
}

/** How near each cell is to the fastest finish. */
function fromRoute(level: Level): Int32Array {
  const route = fastestFinish(level)
  if (!route) throw new Error(`${level.id} cannot be finished`)
  return stepsFrom(level, route)
}

const passed = (steps: number) => steps >= 0 && steps <= PASSED

function floorPassed(level: Level): number {
  const near = fromRoute(level)
  const floor = level.cells.map((_, i) => i).filter((i) => walkable(level, i))
  return floor.filter((i) => passed(near[i])).length / floor.length
}

function spotsPassed(level: Level, authored: Level): number {
  const near = fromRoute(level)
  const spots = authored.entities.filter(isCreature).flatMap(spotsOf)
  return spots.filter((s) => passed(near[cellIndex(authored, s)])).length / spots.length
}

function accompanied(level: Level): number {
  const foes = level.entities.filter(isCreature)
  const paired = foes.filter((a) =>
    foes.some(
      (b) =>
        a !== b &&
        Math.hypot(a.x - b.x, a.z - b.z) <= COMPANION_RANGE &&
        hasLineOfSight(level, a.x, a.z, b.x, b.z),
    ),
  )
  return paired.length / foes.length
}

function firstFight(level: Level): { seen: number; unseen: string[] } {
  const start = level.playerStart
  const close = level.entities.filter(
    (e) => isCreature(e) && Math.hypot(e.x - start.x, e.z - start.z) < FIRST_FIGHT,
  )
  const unseen = close.filter((e) => !hasLineOfSight(level, start.x, start.z, e.x, e.z))
  return { seen: close.length - unseen.length, unseen: unseen.map((e) => spotName(e.type, e)) }
}

/** A doorway, or a way one cell wide. */
function threshold(level: Level, at: Spot): boolean {
  const x = Math.floor(at.x)
  const z = Math.floor(at.z)
  const door = (dx: number, dz: number) =>
    Boolean(level.cells[(z + dz) * level.width + x + dx].door)
  const wall = (dx: number, dz: number) => isSolid(level, x + dx, z + dz) && !door(dx, dz)
  return (
    door(1, 0) ||
    door(-1, 0) ||
    door(0, 1) ||
    door(0, -1) ||
    (wall(1, 0) && wall(-1, 0)) ||
    (wall(0, 1) && wall(0, -1))
  )
}

/** Spots that put a creature in a wall, or an armoured or charging one in a doorway. */
function badSpots(level: Level): string[] {
  return level.entities
    .filter((e) => e.type !== 'pickup')
    .flatMap((e) => {
      const def = ENEMIES[e.type]
      const heavy = Boolean(def?.armour) || Boolean(def?.charge)
      return spotsOf(e)
        .filter(
          (s) => isSolid(level, Math.floor(s.x), Math.floor(s.z)) || (heavy && threshold(level, s)),
        )
        .map((s) => spotName(e.type, s))
    })
}

/** A copy of a level with some cells redrawn. */
function redrawn(source: LevelSource, cells: [number, number, string][]): LevelSource {
  const grid = source.grid.map((row) => row.split(''))
  for (const [x, z, ch] of cells) grid[z][x] = ch
  return { ...source, grid: grid.map((row) => row.join('')) }
}

describe.each(REBUILT)('$source.id holds the level rules', ({ source }) => {
  const level = parseLevel(source)

  it('has no dead end without a purpose, on any roll', () => {
    for (const seed of ROLLS) expect(idleDeadEnds(rolled(level, seed)), `seed ${seed}`).toEqual([])
  })

  it('cannot be finished without passing most of the floor', () => {
    for (const seed of ROLLS) {
      expect(floorPassed(rolled(level, seed)), `seed ${seed}`).toBeGreaterThanOrEqual(0.75)
    }
  })

  it('puts most creature spots where the fastest finish goes', () => {
    for (const seed of ROLLS) {
      expect(spotsPassed(rolled(level, seed), level), `seed ${seed}`).toBeGreaterThanOrEqual(2 / 3)
    }
  })

  it('keeps companions in sight and the first fight in view on every roll', () => {
    for (const seed of ROLLS) {
      const roll = rolled(level, seed)
      expect(accompanied(roll), `company, seed ${seed}`).toBeGreaterThanOrEqual(2 / 3)
      const opening = firstFight(roll)
      expect(opening.unseen, `hidden from spawn, seed ${seed}`).toEqual([])
      expect(opening.seen, `first fight, seed ${seed}`).toBeGreaterThanOrEqual(4)
    }
  })

  it('stands nothing in a wall, and nothing armoured or charging in a doorway', () => {
    expect(badSpots(level)).toEqual([])
  })
})

describe('the level rules', () => {
  const [{ source }] = REBUILT
  const level = parseLevel(source)

  it('reject a branch that leads to nothing', () => {
    // A blind passage cut west from the south wing.
    const spur = parseLevel(
      redrawn(source, [
        [10, 14, '.'],
        [9, 14, '.'],
        [8, 14, '.'],
      ]),
    )
    expect(idleDeadEnds(spur)).not.toEqual([])
    // The same passage with a first aid crate at its end has a reason.
    const stocked = {
      ...spur,
      entities: [...spur.entities, { type: 'pickup', item: 'medkit', x: 8.5, z: 14.5 }],
    }
    expect(idleDeadEnds(stocked)).toEqual([])
  })

  it('do not count health or ammo as a purpose', () => {
    const spur = parseLevel(
      redrawn(source, [
        [10, 14, '.'],
        [9, 14, '.'],
      ]),
    )
    for (const item of ['health', 'coarsebox']) {
      const stocked = {
        ...spur,
        entities: [...spur.entities, { type: 'pickup', item, x: 9.5, z: 14.5 }],
      }
      expect(idleDeadEnds(stocked), item).not.toEqual([])
    }
  })

  it('see a level that can be raced', () => {
    const unsealed = { ...level, entities: level.entities.filter((e) => !(e.type in NESTS)) }
    const open = {
      ...unsealed,
      cells: unsealed.cells.map((c) => (c.door?.key ? { ...c, door: { key: null } } : c)),
    }
    expect(floorPassed(open)).toBeLessThan(0.75)
    expect(spotsPassed(open, open)).toBeLessThan(2 / 3)
  })

  it('make the fastest finish go and salt a clutch behind the start', () => {
    const corridor = parseLevel({
      ...source,
      grid: ['################', '#............|X#', '################'],
      ambushes: [],
      entities: [
        { type: 'player', x: 11.5, z: 1.5 },
        { type: 'clutch', x: 1.5, z: 1.5 },
      ],
    })
    const columns = fastestFinish(corridor)!.map((cell) => cell % corridor.width)
    // West until the clutch is within reach, then back and out past the seal.
    expect(Math.min(...columns)).toBe(1 + SHOT_REACH)
    expect(columns[columns.length - 1]).toBe(14)
  })

  it('see creatures met one at a time', () => {
    let next = 0
    const corners = [
      [1.5, 7.5],
      [23.5, 1.5],
      [11.5, 16.5],
      [27.5, 6.5],
    ]
    const scattered = {
      ...level,
      entities: level.entities
        .filter(isCreature)
        .slice(0, 4)
        .map((e) => {
          const [x, z] = corners[next++]
          return { type: e.type, x, z }
        }),
    }
    expect(accompanied(scattered)).toBeLessThan(2 / 3)
  })

  it('see a first fight round a corner', () => {
    const hidden = {
      ...level,
      // Inside the north wing, behind its shut door and near enough to count.
      entities: [{ type: 'grub', x: 11.5, z: 4.5 }],
      playerStart: { x: 6.5, z: 8.5, angle: -Math.PI / 2 },
    }
    expect(firstFight(hidden).unseen).toEqual(['grub@11.5,4.5'])
  })

  it.each([
    ['a creature in a wall', { type: 'grub', x: 0.5, z: 0.5 }],
    ['armour under a door', { type: 'shellback', x: 15.5, z: 6.5 }],
    ['a charger in a doorway', { type: 'brute', x: 22.5, z: 12.5 }],
  ])('see %s', (_name, entity) => {
    expect(badSpots({ ...level, entities: [entity] })).toEqual([spotName(entity.type, entity)])
  })

  it('see a fault in any of a creature’s spots, not only its first', () => {
    const second = { type: 'shellback', x: 22.5, z: 15.5, or: [{ x: 22.5, z: 12.5 }] }
    expect(badSpots({ ...level, entities: [second] })).toEqual(['shellback@22.5,12.5'])
  })
})
