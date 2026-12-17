import { describe, expect, it } from 'vitest'
import { PLAYER_RADIUS, hasLineOfSight } from '../engine/collision.ts'
import { parseLevel, type Level } from '../world/level.ts'
import { CELLAR } from '../world/cellar.fixture.ts'
import { spawnEnemy, tell, updateEnemy } from './enemy.ts'
import { ENEMIES } from './definitions.ts'
import { cellOf, clearWalk, headingAway, pathsFor } from './paths.ts'
import { FLOORS } from '../world/floors.fixture.ts'

const STEP = 1 / 60
/** Long enough for twelve cells at the slowest walk, and a corner or two. */
const PATIENCE = 15

const room = (grid: string[]) =>
  parseLevel({ ...CELLAR, ambushes: [], grid, entities: [{ type: 'player', x: 1.5, z: 1.5 }] })

/** Every door open, as a level looks to whoever has played through it. */
const opened = (source: (typeof FLOORS)[number]): Level => {
  const level = parseLevel(source)
  for (const cell of level.cells) if (cell.door) cell.open = true
  return level
}

/** Up to four cells 5 to 12 steps away from `from` that cannot be seen from it. */
function hidingSpots(level: Level, fromX: number, fromZ: number) {
  const steps = pathsFor(level).toward(cellOf(level, fromX, fromZ))
  const spots = level.cells
    .filter((cell) => {
      const away = steps[cell.z * level.width + cell.x]
      return (
        away >= 5 && away <= 12 && !hasLineOfSight(level, fromX, fromZ, cell.x + 0.5, cell.z + 0.5)
      )
    })
    .map((cell) => ({ x: cell.x + 0.5, z: cell.z + 0.5 }))
  const every = Math.max(1, Math.floor(spots.length / 4))
  return spots.filter((_, i) => i % every === 0).slice(0, 4)
}

describe('a chase round a corner', () => {
  // The task's own measure: before paths, fewer than half of these arrived.
  it.each(FLOORS.map((l) => [l.id, l] as const))(
    '%s: every creature reaches a player it cannot see',
    (_, source) => {
      const level = opened(source)
      const stranded: string[] = []
      let chases = 0

      for (const placed of source.entities) {
        // A nest is rooted: it gives no chase.
        if (!(placed.type in ENEMIES)) continue
        // She is wider than a doorway and keeps to her room, so a hiding place in the next one is
        // not hers to reach; matriarch.test.ts holds the fight inside the room.
        if (placed.type === 'matriarch') continue
        for (const spot of hidingSpots(level, placed.x, placed.z)) {
          chases++
          const enemy = spawnEnemy(placed.type, placed.x, placed.z)
          enemy.mind.state = 'chase'
          tell(enemy, spot.x, spot.z)

          const reach = ENEMIES[placed.type].attackRange + 0.3
          let arrived = false
          for (let t = 0; t < PATIENCE && !arrived; t += STEP) {
            updateEnemy(enemy, level, spot.x, spot.z, STEP, PLAYER_RADIUS)
            arrived =
              Math.hypot(spot.x - enemy.x, spot.z - enemy.z) <= reach &&
              hasLineOfSight(level, enemy.x, enemy.z, spot.x, spot.z)
          }
          if (!arrived) {
            stranded.push(
              `${placed.type} at ${placed.x},${placed.z} -> ${spot.x},${spot.z}, ` +
                `stopped at ${enemy.x.toFixed(1)},${enemy.z.toFixed(1)} ${enemy.mind.state}`,
            )
          }
        }
      }

      expect(chases).toBeGreaterThanOrEqual(15)
      expect(stranded).toEqual([])
    },
  )
})

describe('clearWalk', () => {
  // A body has a width: a line its centre clears can still catch a shoulder.
  const level = room(['######', '#....#', '#..#.#', '#....#', '######'])

  it('rejects a line that only the centre of a body fits past', () => {
    expect(hasLineOfSight(level, 1.5, 1.9, 4.5, 1.9)).toBe(true)
    expect(clearWalk(level, 1.5, 1.9, 4.5, 1.9, 0.3)).toBe(false)
  })

  it('accepts the same line along the middle of the row', () => {
    expect(clearWalk(level, 1.5, 1.5, 4.5, 1.5, 0.3)).toBe(true)
  })
})

describe('pathsFor', () => {
  const grid = ['#####', '#.#.#', '#.D.#', '#.#.#', '#####']

  it('goes through a door only once it is open', () => {
    const level = room(grid)
    const from = cellOf(level, 1.5, 1.5)
    const far = cellOf(level, 3.5, 1.5)
    expect(pathsFor(level).toward(from)[far]).toBe(-1)

    for (const cell of level.cells) if (cell.door) cell.open = true
    // Down one, through the door, out and up one.
    expect(pathsFor(level).toward(from)[far]).toBe(4)
  })
})

describe('headingAway', () => {
  it('backs out of a dead end toward the long way, rather than to the end of it', () => {
    // A long corridor along row 1 with a pocket two cells deep hanging off it.
    // The bottom of the pocket is farther from the threat than its mouth is.
    const level = room([
      '#'.repeat(34),
      '#' + '.'.repeat(32) + '#',
      '####.' + '#'.repeat(29),
      '####.' + '#'.repeat(29),
      '#'.repeat(34),
    ])
    expect(headingAway(level, 4.5, 2.5, 1.5, 1.5, 0.36)).toEqual({ x: 0, z: -1 })
  })
})
