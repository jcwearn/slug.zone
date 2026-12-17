import { describe, expect, it } from 'vitest'
import {
  createFeel,
  hitKick,
  hitKickAngles,
  kickFeel,
  shakeFeel,
  shakeOffset,
  tickFeel,
  viewFeel,
} from './feel.ts'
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

describe('a hit on the player', () => {
  const kick = (health: number, rel: number) => {
    const feel = createFeel()
    hitKick(feel, rel, health)
    return feel
  }
  const total = (feel: ReturnType<typeof createFeel>) => {
    const { roll, pitch } = hitKickAngles(feel)
    return (Math.hypot(roll, pitch) * 180) / Math.PI
  }

  it('tips the view 2.5 degrees at 6 damage, 0.19 more for each point above, and 7 at most', () => {
    expect(total(kick(6, 0))).toBeCloseTo(2.5, 6)
    expect(total(kick(22, 0))).toBeCloseTo(2.5 + 16 * 0.19, 6)
    expect(total(kick(200, 0))).toBeCloseTo(7, 6)
  })

  it('tips away from the attacker: up for ahead, down for behind, left for the right', () => {
    expect(hitKickAngles(kick(6, 0)).pitch).toBeGreaterThan(0)
    expect(hitKickAngles(kick(6, Math.PI)).pitch).toBeLessThan(0)
    expect(hitKickAngles(kick(6, Math.PI / 2)).roll).toBeGreaterThan(0)
    expect(hitKickAngles(kick(6, -Math.PI / 2)).roll).toBeLessThan(0)
  })

  it('is gone in 0.35 s and no sooner', () => {
    const feel = kick(22, 1)
    for (let i = 0; i < 20; i++) tickFeel(feel, STEP)
    expect(total(feel)).toBeGreaterThan(0)
    for (let i = 0; i < 2; i++) tickFeel(feel, STEP)
    expect(hitKickAngles(feel)).toEqual({ roll: 0, pitch: 0 })
  })

  it('is cleared by a fresh feel, as a death, restart or level does', () => {
    const feel = kick(22, 1)
    Object.assign(feel, createFeel())
    expect(hitKickAngles(feel)).toEqual({ roll: 0, pitch: 0 })
  })

  it('leaves the shot recoil and shake alone', () => {
    const feel = kick(22, 1)
    expect(feel).toMatchObject({ climb: 0, shakePixels: 0, shakeLeft: 0 })
  })
})

describe('under reduced motion', () => {
  it('a shot neither tips nor shakes the view', () => {
    const feel = createFeel()
    kickFeel(feel, WEAPONS.grinder, true)
    expect(feel).toEqual(createFeel())
  })

  it('a blast beside the player does not shake the view', () => {
    const feel = createFeel()
    shakeFeel(feel, 1, true)
    expect(feel).toEqual(createFeel())
    shakeFeel(feel, 1, false)
    expect(shakeOffset(feel)).not.toEqual({ x: 0, y: 0 })
  })
})

describe('the screen shake setting', () => {
  // The pause screen's row covers recoil, shake and the hit kick together.
  const busy = () => {
    const feel = createFeel()
    kickFeel(feel, WEAPONS.grinder)
    hitKick(feel, 0.7, 20)
    tickFeel(feel, STEP)
    return feel
  }

  it('shows all three while on', () => {
    const feel = busy()
    const view = viewFeel(feel, true)
    expect(view.climb).toBeGreaterThan(0)
    expect(view.kick.pitch).not.toBe(0)
    expect(view.kick.roll).not.toBe(0)
    expect(view.offset).toEqual(shakeOffset(feel))
    expect(Math.abs(view.offset.x)).toBeGreaterThan(0)
  })

  it('holds the view still while off, whatever is going on', () => {
    expect(viewFeel(busy(), false)).toEqual({
      climb: 0,
      kick: { roll: 0, pitch: 0 },
      offset: { x: 0, y: 0 },
    })
  })
})
