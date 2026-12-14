import { describe, expect, it } from 'vitest'
import { createFeel, kickFeel, shakeOffset, tickFeel } from './feel.ts'
import { WEAPONS } from './definitions.ts'

/**
 * The approved gunplay plan: the Grinder shakes the screen by 2 pixels for
 * 0.12 s and kicks the view, and the Salt Shaker does not shake at all.
 */

const STEP = 1 / 60

/** The offsets drawn on each frame of the second after a shot. */
function afterShot(id: string) {
  const feel = createFeel()
  kickFeel(feel, WEAPONS[id])
  return Array.from({ length: 60 }, () => {
    tickFeel(feel, STEP)
    return { ...shakeOffset(feel), climb: feel.climb }
  })
}

describe('a shot', () => {
  it('from the Grinder shakes by two pixels for about an eighth of a second', () => {
    const shaken = afterShot('grinder').filter((f) => f.x !== 0 || f.y !== 0)
    expect(shaken.length * STEP).toBeGreaterThan(0.09)
    expect(shaken.length * STEP).toBeLessThan(0.14)
    for (const f of shaken) expect([Math.abs(f.x), Math.abs(f.y)]).toEqual([2, 2])
  })

  it('from the Salt Shaker never shakes', () => {
    for (const f of afterShot('saltshaker')) expect(f).toMatchObject({ x: 0, y: 0 })
  })

  it('tips the view far further from the Grinder, and lets it settle', () => {
    const heavy = afterShot('grinder')
    const light = afterShot('saltshaker')
    expect(heavy[0].climb).toBeGreaterThan(light[0].climb * 3)
    expect(heavy[59].climb).toBeLessThan(heavy[0].climb * 0.05)
  })
})
