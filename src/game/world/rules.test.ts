import { describe, expect, it } from 'vitest'
import { ENEMIES } from '../enemies/definitions.ts'
import { isSolid, parseLevel, type Level } from './level.ts'
import { generateLevel } from '../rooms/generate.ts'
import { LEVELS } from './levels/index.ts'
import type { EntitySpec, Spot } from './types.ts'

/**
 * The rule about where a creature may stand, held on every generated floor of
 * every level: not in a wall, and nothing armoured or charging in a doorway,
 * where it is an armoured front with a wall either side and no way round, or a
 * lunge landed before the player is through. What a floor must be is held by
 * `rooms/generate.test.ts`.
 */

const spotsOf = (e: EntitySpec): Spot[] => [{ x: e.x, z: e.z }, ...(e.or ?? [])]
const spotName = (type: string, s: Spot) => `${type}@${s.x},${s.z}`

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

describe.each(LEVELS.map((look, index) => [look.id, index] as const))(
  'the level rules on generated %s',
  (_id, index) => {
    it('stand nothing in a wall, and nothing armoured or charging in a doorway', () => {
      for (let seed = 1; seed <= 60; seed++) {
        const level = parseLevel(generateLevel(index, seed).source)
        expect(badSpots(level), `seed ${seed}`).toEqual([])
      }
    }, 60_000)
  },
)
