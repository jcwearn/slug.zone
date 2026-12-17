import { describe, expect, it } from 'vitest'
import { parseLevel } from './level.ts'
import { CELLAR } from './cellar.fixture.ts'
import { rollEntities } from './roll.ts'

/**
 * The captain's answer on the approved plan: every attempt at a level rolls its
 * creatures' places again, from a seed.
 */

/** A hall where each creature has several authored spots, and a pickup lies on the floor. */
const level = parseLevel({
  ...CELLAR,
  ambushes: [],
  grid: ['##########', '#........#', '#........#', '##########'],
  entities: [
    { type: 'player', x: 1.5, z: 1.5 },
    {
      type: 'grub',
      x: 2.5,
      z: 1.5,
      or: [
        { x: 4.5, z: 1.5 },
        { x: 6.5, z: 2.5 },
      ],
    },
    {
      type: 'spitter',
      x: 3.5,
      z: 2.5,
      or: [
        { x: 5.5, z: 1.5 },
        { x: 7.5, z: 2.5 },
      ],
    },
    { type: 'brute', x: 8.5, z: 1.5, or: [{ x: 7.5, z: 1.5 }] },
    { type: 'pickup', item: 'health', x: 1.5, z: 2.5 },
  ],
})
const layout = (seed: number) => JSON.stringify(rollEntities(level, seed))

describe('rollEntities', () => {
  it('gives the same layout for the same seed and others for other seeds', () => {
    expect(layout(5)).toBe(layout(5))
    expect(new Set(Array.from({ length: 20 }, (_, i) => layout(i + 1))).size).toBeGreaterThan(8)
  })

  it('stands each creature on one of its authored spots, and every spot gets used', () => {
    const used = level.entities.map(() => new Set<string>())
    for (let seed = 1; seed <= 200; seed++) {
      rollEntities(level, seed).forEach((e, i) => used[i].add(`${e.x},${e.z}`))
    }
    level.entities.forEach((e, i) => {
      const authored = [e, ...(e.or ?? [])].map((s) => `${s.x},${s.z}`)
      expect([...used[i]].sort(), e.type).toEqual(authored.sort())
    })
  })

  it('leaves pickups where they were put', () => {
    const pickups = (seed: number) => rollEntities(level, seed).filter((e) => e.type === 'pickup')
    expect(pickups(9)).toEqual(level.entities.filter((e) => e.type === 'pickup'))
  })

  it('never stands two creatures in the same place', () => {
    const shared = parseLevel({
      ...CELLAR,
      ambushes: [],
      grid: ['######', '#....#', '######'],
      entities: [
        { type: 'player', x: 1.5, z: 1.5 },
        { type: 'grub', x: 2.5, z: 1.5, or: [{ x: 3.5, z: 1.5 }] },
        { type: 'grub', x: 2.5, z: 1.5, or: [{ x: 3.5, z: 1.5 }] },
      ],
    })
    for (let seed = 1; seed <= 20; seed++) {
      const [a, b] = rollEntities(shared, seed)
      expect(a.x).not.toBe(b.x)
    }
  })
})
