import { beforeEach, describe, expect, it } from 'vitest'
import {
  addAmmo,
  createArsenal,
  cycleWeapon,
  damageAtRange,
  definition,
  fire,
  giveWeapon,
  hasAmmoFor,
  LOWER_TIME,
  selectSlot,
  selectWeapon,
  spreadNow,
  takeUp,
  tickArsenal,
  toggleMelee,
  type Arsenal,
} from './arsenal.ts'
import { WEAPONS } from './definitions.ts'
import { mulberry32 } from '../engine/math.ts'

const STEP = 1 / 60
/** Run the arsenal forward in real fixed steps, as the game loop would. */
const advance = (a: Arsenal, seconds: number) => {
  for (let t = 0; t < seconds; t += STEP) tickArsenal(a, STEP)
}

let arsenal: Arsenal
let rng: () => number

beforeEach(() => {
  arsenal = createArsenal()
  rng = mulberry32(42)
})

describe('starting state', () => {
  // The approved roguelike plan: the salt saw is carried from the start of
  // every run, beside the Salt Shaker, which is what the player holds.
  it('starts holding the salt shaker, with the salt saw beside it', () => {
    expect(arsenal.current).toBe('saltshaker')
    expect([...arsenal.owned]).toEqual(['saltshaker', 'saltsaw'])
  })

  it('can always fire the salt shaker, because it takes no ammo', () => {
    // A player who burns every pool must still be able to kill a Grub, or a
    // level becomes unwinnable.
    expect(hasAmmoFor(arsenal, WEAPONS.saltshaker)).toBe(true)
    expect(fire(arsenal, rng).fired).toBe(true)
  })
})

describe('fire-rate gating', () => {
  it('refuses a second shot inside the cooldown', () => {
    expect(fire(arsenal, rng).fired).toBe(true)
    expect(fire(arsenal, rng)).toMatchObject({ fired: false, reason: 'cooldown' })
  })

  it('allows the next shot once the cooldown elapses', () => {
    fire(arsenal, rng)
    advance(arsenal, WEAPONS.saltshaker.cooldown + STEP)
    expect(fire(arsenal, rng).fired).toBe(true)
  })

  it('does not let spamming fire beat the rate limit', () => {
    // The case that matters: fire() called every frame for a second should
    // yield exactly the weapon's rate, not one shot per frame.
    let shots = 0
    for (let t = 0; t < 1; t += STEP) {
      if (fire(arsenal, rng).fired) shots++
      tickArsenal(arsenal, STEP)
    }
    const expected = Math.floor(1 / WEAPONS.saltshaker.cooldown)
    expect(shots).toBeGreaterThanOrEqual(expected)
    expect(shots).toBeLessThanOrEqual(expected + 1)
  })
})

describe('ammo', () => {
  beforeEach(() => {
    giveWeapon(arsenal, 'grinder')
    selectWeapon(arsenal, 'grinder')
    advance(arsenal, LOWER_TIME + WEAPONS.grinder.raiseTime + STEP)
  })

  it('consumes exactly ammoPerShot', () => {
    addAmmo(arsenal, 'coarse', 10)
    fire(arsenal, rng)
    expect(arsenal.ammo.coarse).toBe(10 - WEAPONS.grinder.ammoPerShot)
  })

  it('refuses to fire on an empty pool and does not go negative', () => {
    expect(arsenal.ammo.coarse).toBe(0)
    expect(fire(arsenal, rng)).toMatchObject({ fired: false, reason: 'no-ammo' })
    expect(arsenal.ammo.coarse).toBe(0)
  })

  it('does not start the cooldown on a refused shot', () => {
    fire(arsenal, rng)
    expect(arsenal.cooldown).toBe(0)
  })

  it('caps at the pool maximum and reports what was taken', () => {
    const taken = addAmmo(arsenal, 'coarse', 9999)
    expect(taken).toBe(arsenal.ammoMax.coarse)
    expect(arsenal.ammo.coarse).toBe(arsenal.ammoMax.coarse)
    expect(addAmmo(arsenal, 'coarse', 10)).toBe(0)
  })
})

describe('weapon switching', () => {
  beforeEach(() => giveWeapon(arsenal, 'grinder'))

  it('lowers, swaps at the bottom, then raises', () => {
    expect(selectWeapon(arsenal, 'grinder')).toBe(true)
    expect(arsenal.phase).toBe('lowering')
    // Still holding the old weapon while it lowers.
    expect(arsenal.current).toBe('saltshaker')

    advance(arsenal, LOWER_TIME + STEP)
    expect(arsenal.phase).toBe('raising')
    expect(arsenal.current).toBe('grinder')

    advance(arsenal, WEAPONS.grinder.raiseTime + STEP)
    expect(arsenal.phase).toBe('ready')
  })

  it('cannot fire mid-switch', () => {
    selectWeapon(arsenal, 'grinder')
    expect(fire(arsenal, rng)).toMatchObject({ fired: false, reason: 'switching' })
    advance(arsenal, LOWER_TIME + STEP)
    expect(fire(arsenal, rng)).toMatchObject({ fired: false, reason: 'switching' })
  })

  it('refuses a weapon the player does not own', () => {
    const bare = createArsenal()
    expect(selectWeapon(bare, 'grinder')).toBe(false)
    expect(bare.phase).toBe('ready')
  })

  it('refuses reselecting the weapon already held', () => {
    expect(selectWeapon(arsenal, 'saltshaker')).toBe(false)
    expect(arsenal.phase).toBe('ready')
  })

  it('drops switch input mid-switch rather than queueing it', () => {
    // Queueing means mashing 1-2-1-2 builds a backlog the player has to watch
    // play out, which reads as the game being stuck.
    selectWeapon(arsenal, 'grinder')
    expect(selectWeapon(arsenal, 'saltshaker')).toBe(false)
    advance(arsenal, LOWER_TIME + WEAPONS.grinder.raiseTime + 2 * STEP)
    expect(arsenal.current).toBe('grinder')
    expect(arsenal.phase).toBe('ready')
  })

  it('always settles in a consistent state under mashed input', () => {
    for (let i = 0; i < 400; i++) {
      selectSlot(arsenal, (i % 2) + 1)
      tickArsenal(arsenal, STEP)
    }
    advance(arsenal, 2)
    expect(arsenal.phase).toBe('ready')
    expect(arsenal.pending).toBeNull()
    expect(arsenal.owned.has(arsenal.current)).toBe(true)
  })

  it('selects by number key', () => {
    expect(selectSlot(arsenal, 2)).toBe(true)
    advance(arsenal, LOWER_TIME + WEAPONS.grinder.raiseTime + STEP)
    expect(arsenal.current).toBe('grinder')
  })

  it('ignores a slot with no weapon in it', () => {
    expect(selectSlot(arsenal, 9)).toBe(false)
  })

  it('cycles through owned guns and wraps, never landing on the saw', () => {
    giveWeapon(arsenal, 'grinder')
    giveWeapon(arsenal, 'sprinkler')
    const seen: string[] = []
    for (let i = 0; i < 4; i++) {
      expect(cycleWeapon(arsenal, 1)).toBe(true)
      advance(arsenal, LOWER_TIME + 1)
      seen.push(arsenal.current)
    }
    expect(seen).toEqual(['grinder', 'sprinkler', 'saltshaker', 'grinder'])
  })

  it('does not cycle with only one gun in hand, though the saw is owned', () => {
    const lone = createArsenal()
    expect(lone.owned.has('saltsaw')).toBe(true)
    expect(cycleWeapon(lone, 1)).toBe(false)
  })

  it('takes the wheel from the saw back to the only gun owned', () => {
    const lone = createArsenal()
    toggleMelee(lone)
    advance(lone, LOWER_TIME + 1)
    expect(lone.current).toBe('saltsaw')
    expect(cycleWeapon(lone, 1)).toBe(true)
    expect(lone.pending).toBe('saltshaker')
  })

  it('has no number key for the saw', () => {
    expect(selectSlot(arsenal, WEAPONS.saltsaw.slot)).toBe(false)
    expect(arsenal.pending).toBeNull()
  })

  it('switches to the saw and back to the gun that was in hand', () => {
    giveWeapon(arsenal, 'grinder')
    selectSlot(arsenal, 2)
    advance(arsenal, LOWER_TIME + 1)
    expect(arsenal.current).toBe('grinder')

    expect(toggleMelee(arsenal)).toBe(true)
    advance(arsenal, LOWER_TIME + 1)
    expect(arsenal.current).toBe('saltsaw')

    expect(toggleMelee(arsenal)).toBe(true)
    advance(arsenal, LOWER_TIME + 1)
    expect(arsenal.current).toBe('grinder')
  })

  it('moves the wheel on from the gun the saw replaced', () => {
    giveWeapon(arsenal, 'grinder')
    toggleMelee(arsenal)
    advance(arsenal, LOWER_TIME + 1)
    expect(cycleWeapon(arsenal, 1)).toBe(true)
    advance(arsenal, LOWER_TIME + 1)
    expect(arsenal.current).toBe('grinder')
  })

  it('refuses a second press while the first is still switching', () => {
    expect(toggleMelee(arsenal)).toBe(true)
    expect(toggleMelee(arsenal)).toBe(false)
    advance(arsenal, LOWER_TIME + 1)
    expect(arsenal.current).toBe('saltsaw')
  })

  it('does nothing when no melee weapon is owned', () => {
    arsenal.owned.delete('saltsaw')
    expect(toggleMelee(arsenal)).toBe(false)
  })
})

describe('spread', () => {
  it('is reproducible for a given seed', () => {
    const a = fire(createArsenal(), mulberry32(7)).angles
    const b = fire(createArsenal(), mulberry32(7)).angles
    expect(a).toEqual(b)
  })

  it('differs between seeds, so shots are not identical', () => {
    const a = fire(createArsenal(), mulberry32(1)).angles
    const b = fire(createArsenal(), mulberry32(2)).angles
    expect(a).not.toEqual(b)
  })

  it('emits one angle per pellet', () => {
    const a = createArsenal()
    giveWeapon(a, 'grinder')
    selectWeapon(a, 'grinder')
    advance(a, LOWER_TIME + WEAPONS.grinder.raiseTime + STEP)
    addAmmo(a, 'coarse', 5)
    expect(fire(a, rng).angles).toHaveLength(WEAPONS.grinder.pellets)
  })

  it("puts the shotgun's first pellet dead centre so point-blank aim is honest", () => {
    const a = createArsenal()
    giveWeapon(a, 'grinder')
    selectWeapon(a, 'grinder')
    advance(a, LOWER_TIME + WEAPONS.grinder.raiseTime + STEP)
    addAmmo(a, 'coarse', 5)
    expect(fire(a, rng).angles![0]).toBe(0)
  })

  it('keeps every pellet inside the weapon spread cone', () => {
    const a = createArsenal()
    giveWeapon(a, 'grinder')
    selectWeapon(a, 'grinder')
    advance(a, LOWER_TIME + WEAPONS.grinder.raiseTime + STEP)
    addAmmo(a, 'coarse', 60)
    const r = mulberry32(3)
    for (let shot = 0; shot < 40; shot++) {
      const result = fire(a, r)
      if (!result.fired) {
        advance(a, WEAPONS.grinder.cooldown + STEP)
        continue
      }
      for (const angle of result.angles!) {
        expect(Math.abs(angle)).toBeLessThanOrEqual(WEAPONS.grinder.spread)
      }
      advance(a, WEAPONS.grinder.cooldown + STEP)
    }
  })
})

describe('damageAtRange', () => {
  const def = WEAPONS.saltshaker

  it('is full damage at the muzzle', () => {
    expect(damageAtRange(def, 0)).toBeCloseTo(def.damage, 9)
  })

  it('falls to the floor value at the edge of range', () => {
    expect(damageAtRange(def, def.range - 0.001)).toBeCloseTo(def.damage * def.falloff, 2)
  })

  it('is zero beyond range rather than negative', () => {
    expect(damageAtRange(def, def.range)).toBe(0)
    expect(damageAtRange(def, def.range * 10)).toBe(0)
  })

  it('decreases monotonically', () => {
    let previous = Infinity
    for (let d = 0; d < def.range; d += def.range / 50) {
      const dmg = damageAtRange(def, d)
      expect(dmg).toBeLessThanOrEqual(previous)
      previous = dmg
    }
  })
})

describe('definitions', () => {
  it('gives every weapon a unique slot', () => {
    const slots = Object.values(WEAPONS).map((w) => w.slot)
    expect(new Set(slots).size).toBe(slots.length)
  })

  it('matches each definition id to its key', () => {
    for (const [key, def] of Object.entries(WEAPONS)) expect(def.id).toBe(key)
  })

  it('reports the definition of the held weapon', () => {
    expect(definition(arsenal).id).toBe('saltshaker')
  })
})

describe('the salt shaker under a mashed trigger', () => {
  it('deals about 31 damage a second', () => {
    // The rate chosen when the gunplay plan was approved: slow enough that
    // the rest of the arsenal is worth its ammo.
    let shots = 0
    for (let tick = 0; tick < 60 * 30; tick++) {
      if (fire(arsenal, rng).fired) shots++
      tickArsenal(arsenal, STEP)
    }
    const perSecond = (shots * WEAPONS.saltshaker.damage) / 30
    expect(perSecond).toBeGreaterThan(30)
    expect(perSecond).toBeLessThan(32.5)
  })
})

describe('taking up a found weapon', () => {
  it('redirects a switch that is already putting a weapon away', () => {
    giveWeapon(arsenal, 'grinder')
    selectWeapon(arsenal, 'grinder')
    advance(arsenal, 1)
    selectWeapon(arsenal, 'saltshaker')
    takeUp(arsenal, 'grinder')
    advance(arsenal, 1)
    expect(arsenal.current).toBe('grinder')
    expect(arsenal.phase).toBe('ready')
  })

  it('interrupts a weapon that is still coming up', () => {
    giveWeapon(arsenal, 'grinder')
    selectWeapon(arsenal, 'grinder')
    advance(arsenal, LOWER_TIME + STEP)
    expect(arsenal.phase).toBe('raising')
    takeUp(arsenal, 'saltshaker')
    advance(arsenal, 1)
    expect(arsenal.current).toBe('saltshaker')
  })

  it('will not bring up something not owned', () => {
    takeUp(arsenal, 'grinder')
    advance(arsenal, 1)
    expect(arsenal.current).toBe('saltshaker')
  })
})

// The Sprinkler's numbers are the approved gunplay plan's: a 0.15 s spin-up, a
// grain every 0.1 s, and a cone opening from 0.02 to 0.09 over 1 s of fire that
// closes again in 0.3 s. At 60 ticks a second.
describe('the sprinkler', () => {
  /** Every draw at the top of the range, so a shot's angle is the cone's edge. */
  const edge = () => 1

  beforeEach(() => {
    giveWeapon(arsenal, 'sprinkler')
    takeUp(arsenal, 'sprinkler')
    advance(arsenal, 1)
    addAmmo(arsenal, 'fine', 200)
  })

  /** Hold the trigger for `ticks`, noting which of them fired and at what angle. */
  const hold = (ticks: number) => {
    const shots: { tick: number; angle: number }[] = []
    for (let tick = 0; tick < ticks; tick++) {
      const result = fire(arsenal, edge)
      if (result.fired) shots.push({ tick, angle: result.angles![0] })
      tickArsenal(arsenal, STEP)
    }
    return shots
  }
  const release = (ticks: number) => {
    for (let tick = 0; tick < ticks; tick++) tickArsenal(arsenal, STEP)
  }

  it('spins for 0.15 s before the first grain, then fires every 0.1 s', () => {
    expect(hold(34).map((s) => s.tick)).toEqual([9, 15, 21, 27, 33])
  })

  it('loses the spin when the trigger is let go', () => {
    expect(hold(8)).toEqual([])
    release(1)
    expect(hold(10).map((s) => s.tick)).toEqual([9])
  })

  it('spins up again after every release, not only the first', () => {
    hold(40)
    release(20)
    expect(hold(16).map((s) => s.tick)).toEqual([9, 15])
  })

  it('takes one round of fine salt per grain', () => {
    hold(34)
    expect(arsenal.ammo.fine).toBe(195)
  })

  it('refuses a dry trigger as empty rather than spinning it up', () => {
    arsenal.ammo.fine = 0
    expect(fire(arsenal, edge)).toMatchObject({ fired: false, reason: 'no-ammo' })
  })

  it('opens the cone from 0.02 to 0.09 over a second of fire', () => {
    const shots = hold(9 + 60 + 6 * 5 + 1)
    const at = (tick: number) => shots.find((s) => s.tick === tick)!.angle
    expect(at(9)).toBeCloseTo(0.02, 9)
    // Half a second in, half way open.
    expect(at(9 + 30)).toBeCloseTo(0.055, 9)
    expect(at(9 + 60)).toBeCloseTo(0.09, 9)
    // And no further, however long it is held.
    expect(at(9 + 90)).toBeCloseTo(0.09, 9)
  })

  it('closes the cone again over 0.3 s off the trigger', () => {
    hold(9 + 120)
    release(9)
    expect(spreadNow(arsenal)).toBeCloseTo(0.055, 9)
    release(9)
    expect(spreadNow(arsenal)).toBeCloseTo(0.02, 9)
  })

  it('does not hand an open cone back after a switch away and back', () => {
    hold(9 + 60)
    selectWeapon(arsenal, 'saltshaker')
    release(9)
    expect(arsenal.current).toBe('saltshaker')
    expect(arsenal.bloom).toBe(0)
  })
})

// The approved gunplay plan: a droplet every 0.05 s while the trigger is held,
// one round of brine each.
describe('the ice melter', () => {
  it('lets twenty droplets go in a second', () => {
    giveWeapon(arsenal, 'icemelter')
    takeUp(arsenal, 'icemelter')
    advance(arsenal, 1)
    addAmmo(arsenal, 'brine', 300)

    let droplets = 0
    for (let tick = 0; tick < 60; tick++) {
      if (fire(arsenal, mulberry32(1)).fired) droplets++
      tickArsenal(arsenal, STEP)
    }
    expect(droplets).toBe(20)
    expect(arsenal.ammo.brine).toBe(280)
  })
})
