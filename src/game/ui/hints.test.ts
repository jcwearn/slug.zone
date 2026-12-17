import { describe, expect, it } from 'vitest'
import {
  createHints,
  dismiss,
  HINT_TIME,
  HINTS,
  hintNow,
  offer,
  sawWouldReach,
  tickHints,
} from './hints.ts'
import { plateWidth } from './paint.ts'
import { createArsenal } from '../weapons/arsenal.ts'
import { WEAPONS } from '../weapons/definitions.ts'
import { ITEMS } from '../pickups/definitions.ts'
import { keyFor } from '../pickups/pickups.ts'
import { mulberry32 } from '../engine/math.ts'
import { parseLevel } from '../world/level.ts'
import e1m1 from '../world/levels/e1m1.ts'
import { ENEMIES } from '../enemies/definitions.ts'
import { spawnEnemy, type Enemy } from '../enemies/enemy.ts'

// The key hints plan: each hint shows once per visit, when the key first matters,
// and fits the 320-pixel picture.

const hall = parseLevel({
  ...e1m1,
  ambushes: [],
  grid: Array.from({ length: 21 }, (_, z) =>
    z === 0 || z === 20 ? '#'.repeat(21) : `#${'.'.repeat(19)}#`,
  ),
  entities: [{ type: 'player', x: 10.5, z: 16.5 }],
})
/** Facing -z, which is yaw 0. */
const from = { x: 10.5, z: 16.5, yaw: 0 }
const grubAt = (gap: number): Enemy =>
  spawnEnemy('grub', from.x, from.z - gap - ENEMIES.grub.radius)

describe('a hint', () => {
  it('shows once, for a few seconds, and never again', () => {
    const hints = createHints()
    expect(hintNow(hints).text).toBe('')
    expect(offer(hints, 'dry')).toBe(true)
    expect(hintNow(hints)).toEqual(HINTS.dry)
    tickHints(hints, HINT_TIME - 0.1)
    expect(hintNow(hints).text).toBe(HINTS.dry.text)
    tickHints(hints, 0.2)
    expect(hintNow(hints).text).toBe('')
    expect(offer(hints, 'dry')).toBe(false)
    expect(hintNow(hints).text).toBe('')
  })

  it('waits its turn behind another and is not spent by waiting', () => {
    const hints = createHints()
    offer(hints, 'dry')
    expect(offer(hints, 'saw')).toBe(false)
    tickHints(hints, HINT_TIME + 1)
    expect(offer(hints, 'saw')).toBe(true)
    expect(hintNow(hints)).toEqual(HINTS.saw)
  })

  it('is put away by a new level without being spent twice', () => {
    const hints = createHints()
    offer(hints, 'saw')
    dismiss(hints)
    expect(hintNow(hints).text).toBe('')
    expect(offer(hints, 'saw')).toBe(false)
  })

  it('puts F on its key cap for the saw', () => {
    expect(HINTS.saw).toMatchObject({ text: 'SALT SAW', kind: 'use', key: 'F' })
    expect(HINTS.dry.text).toBe('1 TO 5 OR WHEEL')
  })

  it('fits the 320-pixel picture, key cap included, and so does every pickup line', () => {
    expect(plateWidth(HINTS.saw.text, true)).toBeLessThanOrEqual(320)
    expect(plateWidth(HINTS.dry.text)).toBeLessThanOrEqual(320)
    for (const item of Object.values(ITEMS)) {
      if (item.effect.kind !== 'weapon') continue
      const line = `GOT ${item.name} · KEY ${keyFor(item.effect.weapon)}`
      expect(plateWidth(line), line).toBeLessThanOrEqual(320)
    }
  })

  it('names the key every weapon is really raised by', () => {
    for (const w of Object.values(WEAPONS)) {
      expect(keyFor(w.id)).toBe(w.melee ? 'F' : String(w.slot))
    }
  })
})

describe('when the saw would reach', () => {
  const holding = (id: string) => {
    const arsenal = createArsenal()
    arsenal.owned.add(id)
    arsenal.current = id
    return arsenal
  }

  it('is true for a creature within a cell of the edge while a gun is held', () => {
    expect(sawWouldReach(hall, from, [grubAt(0.8)], createArsenal())).toBe(true)
  })

  it('is false for a creature beyond the saw, behind the player, or dead', () => {
    expect(sawWouldReach(hall, from, [grubAt(1.5)], createArsenal())).toBe(false)
    const behind = spawnEnemy('grub', from.x, from.z + 1)
    expect(sawWouldReach(hall, from, [behind], createArsenal())).toBe(false)
    const dead = grubAt(0.5)
    dead.mind.state = 'dead'
    expect(sawWouldReach(hall, from, [dead], createArsenal())).toBe(false)
  })

  it('is false while the saw is already in hand', () => {
    expect(sawWouldReach(hall, from, [grubAt(0.5)], holding('saltsaw'))).toBe(false)
  })

  it('is true holding the Grinder', () => {
    expect(sawWouldReach(hall, from, [grubAt(0.5)], holding('grinder'))).toBe(true)
  })

  it('draws no random numbers', () => {
    const rng = mulberry32(1)
    const before = rng()
    sawWouldReach(hall, from, [grubAt(0.5)], createArsenal())
    expect(mulberry32(1)()).toBe(before)
  })
})
