import { describe, expect, it } from 'vitest'
import { parseLevel } from '../world/level.ts'
import { CELLAR } from '../world/cellar.fixture.ts'
import { spawnEnemy } from './enemy.ts'
import { nestsLeft, sealHolds } from './objective.ts'
import { createAmbushes } from './spawner.ts'

/**
 * The captain's answers on the approved plan: the way out stays sealed until
 * every egg clutch is salted, and a level that names a boss needs it dead too.
 */

const level = (extra: object = {}) =>
  parseLevel({
    ...CELLAR,
    ambushes: [],
    grid: ['#####', '#...#', '#####'],
    entities: [{ type: 'player', x: 1.5, z: 1.5 }],
    ...extra,
  })

const dead = (type: string) => {
  const enemy = spawnEnemy(type, 2.5, 1.5)
  enemy.mind.state = 'dead'
  return enemy
}

describe('the sealed exit', () => {
  it('holds while any clutch lives, and not for other creatures', () => {
    const clutch = spawnEnemy('clutch', 3.5, 1.5)
    const grub = spawnEnemy('grub', 2.5, 1.5)
    expect(sealHolds(level(), [clutch, dead('clutch'), grub], [])).toBe(true)
    expect(nestsLeft([clutch, dead('clutch'), grub])).toBe(1)
    expect(sealHolds(level(), [dead('clutch'), grub], [])).toBe(false)
  })

  it('holds for a named boss until it is dead', () => {
    const boss = level({ boss: 'matriarch' })
    expect(sealHolds(boss, [spawnEnemy('matriarch', 2.5, 1.5)], [])).toBe(true)
    expect(sealHolds(boss, [dead('matriarch')], [])).toBe(false)
    expect(sealHolds(level(), [spawnEnemy('matriarch', 2.5, 1.5)], [])).toBe(false)
  })

  it('holds for a boss an ambush has yet to let out', () => {
    const boss = level({
      boss: 'matriarch',
      ambushes: [
        {
          on: { room: { x0: 1, z0: 1, x1: 3, z1: 1 } },
          creatures: ['matriarch'],
          vents: [{ x: 3.5, z: 1.5 }],
        },
      ],
    })
    const ambushes = createAmbushes(boss)
    expect(sealHolds(boss, [], ambushes)).toBe(true)
    ambushes[0].fired = true
    ambushes[0].waiting = ['matriarch']
    expect(sealHolds(boss, [], ambushes)).toBe(true)
    ambushes[0].waiting = []
    expect(sealHolds(boss, [dead('matriarch')], ambushes)).toBe(false)
  })
})
