import { describe, expect, it } from 'vitest'
import {
  collect,
  createPickups,
  PICKUP_RADIUS,
  pickupsTouching,
  resetPickups,
  type Collector,
  type Pickup,
} from './pickups.ts'
import { ITEMS } from './definitions.ts'
import e1m3 from '../world/levels/e1m3.ts'
import { createHealth } from '../player/health.ts'
import { createArsenal, tickArsenal, type Arsenal } from '../weapons/arsenal.ts'
import { available, PERKS } from '../weapons/perks.ts'
import { PLAYER_RADIUS } from '../engine/collision.ts'
import { parseLevel } from '../world/level.ts'
import type { LevelSource } from '../world/types.ts'

/**
 * The rule under test is Doom's, and it is the whole reason `heal`,
 * `addArmour` and `addAmmo` report what they ACTUALLY took: an item you are
 * too full to benefit from must not be consumed. Getting that backwards is
 * invisible in play until the fight where you needed the medikit you had
 * already walked over at 100%.
 */

const target = (): Collector => ({
  health: createHealth(),
  arsenal: createArsenal(),
  keys: new Set<string>(),
})

describe('collect', () => {
  it('heals, and reports what it gave', () => {
    const into = target()
    into.health.hp = 50
    expect(collect(ITEMS.health, into)).toEqual({ taken: true, message: 'GOT MEDIKIT' })
    expect(into.health.hp).toBe(75)
  })

  it('refuses a medikit at full health and leaves hp alone', () => {
    const into = target()
    expect(into.health.hp).toBe(into.health.hpMax)
    expect(collect(ITEMS.health, into).taken).toBe(false)
    expect(into.health.hp).toBe(100)
  })

  it('takes a medikit that only partly fits, and clamps at the cap', () => {
    // The interesting case between the two above: it must be consumed even
    // though most of it is wasted, because it did something.
    const into = target()
    into.health.hp = 90
    expect(collect(ITEMS.health, into).taken).toBe(true)
    expect(into.health.hp).toBe(100)
  })

  it('a perk item asks for the choice and gives nothing itself', () => {
    const into = target()
    const result = collect(ITEMS.perk, into)
    expect(result.taken).toBe(true)
    expect(result.perk).toBe(true)
    expect(into.health.armour).toBe(0)
  })

  it('a perk item is salt plate once every perk on offer is held', () => {
    const into = target()
    for (const perk of PERKS) into.arsenal.perks.add(perk.id)
    expect(available(into.arsenal.owned, into.arsenal.perks)).toEqual([])
    const result = collect(ITEMS.perk, into)
    expect(result.perk).toBeUndefined()
    expect(result.taken).toBe(true)
    expect(into.health.armour).toBe(15)
  })

  it('a perk item with nothing to give is left where it lies', () => {
    const into = target()
    for (const perk of PERKS) into.arsenal.perks.add(perk.id)
    into.health.armour = into.health.armourMax
    expect(collect(ITEMS.perk, into).taken).toBe(false)
  })

  it('refuses armour at the cap and takes it below', () => {
    const into = target()
    into.health.armour = into.health.armourMax
    expect(collect(ITEMS.armour, into).taken).toBe(false)

    into.health.armour = 80
    expect(collect(ITEMS.armour, into).taken).toBe(true)
    expect(into.health.armour).toBe(100)
  })

  it('refuses ammo at the cap and takes it below', () => {
    const into = target()
    into.arsenal.ammo.coarse = into.arsenal.ammoMax.coarse
    expect(collect(ITEMS.coarse, into).taken).toBe(false)
    expect(into.arsenal.ammo.coarse).toBe(60)

    into.arsenal.ammo.coarse = 59
    expect(collect(ITEMS.coarse, into).taken).toBe(true)
    expect(into.arsenal.ammo.coarse).toBe(60)
  })

  it('gives a new weapon along with the rounds it arrives loaded with', () => {
    const into = target()
    expect(into.arsenal.owned.has('grinder')).toBe(false)
    expect(collect(ITEMS.grinder, into)).toEqual({ taken: true, message: 'GOT THE GRINDER' })
    expect(into.arsenal.owned.has('grinder')).toBe(true)
    expect(into.arsenal.ammo.coarse).toBe(8)
  })

  // The approved roguelike plan: the saw needs no ammo, so lifting one is
  // worth a weapon and nothing else, and a second is refused.
  it('gives the salt saw without any rounds, and refuses a second', () => {
    const into = target()
    into.arsenal.owned.delete('saltsaw')
    const before = { ...into.arsenal.ammo }
    expect(collect(ITEMS.saltsaw, into)).toEqual({ taken: true, message: 'GOT THE SALT SAW' })
    expect(into.arsenal.owned.has('saltsaw')).toBe(true)
    expect(into.arsenal.ammo).toEqual(before)
    expect(collect(ITEMS.saltsaw, into).taken).toBe(false)
  })

  it('takes a duplicate weapon for its ammo alone', () => {
    const into = target()
    collect(ITEMS.grinder, into)
    expect(collect(ITEMS.grinder, into).taken).toBe(true)
    expect(into.arsenal.ammo.coarse).toBe(16)
  })

  it('refuses a duplicate weapon when the ammo pool is already full', () => {
    // Owning it and being unable to carry another round means the pickup would
    // do literally nothing, so it stays on the floor.
    const into = target()
    collect(ITEMS.grinder, into)
    into.arsenal.ammo.coarse = into.arsenal.ammoMax.coarse
    expect(collect(ITEMS.grinder, into).taken).toBe(false)
  })

  /** Long enough for any switch to finish. */
  const settle = (arsenal: Arsenal) => {
    for (let i = 0; i < 90; i++) tickArsenal(arsenal, 1 / 60)
  }

  // The approved gunplay plan: a weapon you did not own comes up as you pick
  // it up, as in Doom; ammo and duplicates leave your hands alone.
  it('brings up a weapon that was not owned', () => {
    const into = target()
    collect(ITEMS.grinder, into)
    settle(into.arsenal)
    expect(into.arsenal.current).toBe('grinder')
  })

  it('does not switch for a duplicate or for ammo', () => {
    const into = target()
    into.arsenal.owned.add('grinder')
    collect(ITEMS.grinder, into)
    collect(ITEMS.coarse, into)
    settle(into.arsenal)
    expect(into.arsenal.current).toBe('saltshaker')
  })

  it('files a keycard under its colour, not its item id', () => {
    // The HUD pips look up 'red'; the level authors 'redkey'. If the item id
    // leaked through, the pip would never light.
    const into = target()
    expect(collect(ITEMS.redkey, into).taken).toBe(true)
    expect([...into.keys]).toEqual(['red'])
    expect(into.keys.has('redkey')).toBe(false)
  })

  it('takes a keycard regardless of how full anything else is', () => {
    const into = target()
    into.health.hp = into.health.hpMax
    into.arsenal.ammo.coarse = into.arsenal.ammoMax.coarse
    expect(collect(ITEMS.bluekey, into).taken).toBe(true)
  })

  it('names every item it hands over', () => {
    // A message of '' would render as an empty band rather than a notice.
    const into = target()
    for (const def of Object.values(ITEMS)) {
      const result = collect(def, { ...into, health: createHealth(), arsenal: createArsenal() })
      // The choice of perks is what answers a perk item, so it has no line of its own.
      if (result.taken && !result.perk) expect(result.message).not.toBe('')
    }
  })
})

describe('pickupsTouching', () => {
  const item = (x: number, z: number): Pickup => ({ def: ITEMS.health, x, z, taken: false })

  it.each([0.1, PLAYER_RADIUS, 0.75, 1.5])(
    'reaches exactly radius + PICKUP_RADIUS for a body of radius %s',
    (radius) => {
      // Swept across several body radii on purpose. Asserting one boundary
      // against `PLAYER_RADIUS + PICKUP_RADIUS` would be worthless -- both
      // sides come from the same two constants, so an implementation that
      // ignored the radius it was handed and used a fixed distance would agree
      // with the test at every value of them. Varying the radius is what makes
      // the assertion about the SUM rather than about a number.
      const reach = radius + PICKUP_RADIUS
      const items = [item(0, 0)]

      expect(pickupsTouching(items, reach - 1e-3, 0, radius)).toHaveLength(1)
      expect(pickupsTouching(items, reach + 1e-3, 0, radius)).toHaveLength(0)
    },
  )

  it('gives an item a wider footprint than the player, so it is walkable-over', () => {
    // An item you have to stand exactly on top of reads as broken rather than
    // as precise. This is the design decision, not an implementation detail.
    expect(PICKUP_RADIUS).toBeGreaterThan(PLAYER_RADIUS)
  })

  it('leaves an item hovering over a crate alone: it is taken at the crate, not walked over', () => {
    const over: Pickup = { ...item(0, 0), chest: 3 }
    expect(pickupsTouching([over], 0, 0, PLAYER_RADIUS)).toHaveLength(0)
  })

  it('ignores what has already been collected', () => {
    const items = [item(0, 0)]
    items[0].taken = true
    expect(pickupsTouching(items, 0, 0, PLAYER_RADIUS)).toHaveLength(0)
  })

  it('returns everything in a heap, not just the first', () => {
    const items = [item(0, 0), item(0.1, 0.1), item(9, 9)]
    expect(pickupsTouching(items, 0, 0, PLAYER_RADIUS)).toHaveLength(2)
  })
})

describe('createPickups', () => {
  const source = (entities: LevelSource['entities']): LevelSource => ({
    id: 'test',
    name: 'Test',
    music: 'none',
    cellSize: 4,
    wallHeight: 4,
    floorTex: 'damp',
    ceilingTex: 'concrete',
    fog: 0.05,
    legend: { '#': { wall: 'brick' }, '.': { floor: true } },
    grid: ['#####', '#...#', '#####'],
    entities,
    par: 1000,
  })

  it('builds one uncollected item per pickup entity, ignoring everything else', () => {
    const level = parseLevel(
      source([
        { type: 'player', x: 1.5, z: 1.5 },
        { type: 'grub', x: 2.5, z: 1.5 },
        { type: 'pickup', item: 'health', x: 3.5, z: 1.5 },
      ]),
    )
    const pickups = createPickups(level)
    expect(pickups).toHaveLength(1)
    expect(pickups[0].def.id).toBe('health')
    expect(pickups[0].taken).toBe(false)
  })

  it('throws on an item nothing in the catalogue answers to, naming it', () => {
    // Otherwise a typo is an item that silently never appears, which looks
    // exactly like a level design decision.
    const level = parseLevel(
      source([
        { type: 'player', x: 1.5, z: 1.5 },
        { type: 'pickup', item: 'helth', x: 3.5, z: 1.5 },
      ]),
    )
    expect(() => createPickups(level)).toThrow(/unknown pickup item: helth/)
  })

  it('throws on a pickup with no item at all', () => {
    const level = parseLevel(
      source([
        { type: 'player', x: 1.5, z: 1.5 },
        { type: 'pickup', x: 3.5, z: 1.5 },
      ]),
    )
    expect(() => createPickups(level)).toThrow(/unknown pickup item/)
  })
})

describe('resetPickups', () => {
  it('puts everything back on the floor', () => {
    const pickups: Pickup[] = [
      { def: ITEMS.health, x: 1, z: 1, taken: true },
      { def: ITEMS.coarse, x: 2, z: 2, taken: false },
    ]
    resetPickups(pickups)
    expect(pickups.map((p) => p.taken)).toEqual([false, false])
  })
})

// The approved gunplay plan: the Sprinkler arrives with 40 fine, and fine salt
// comes as 20 and as 50.
describe('the Sprinkler and its fine salt', () => {
  const collector = () => ({
    health: createHealth(),
    arsenal: createArsenal(),
    keys: new Set<string>(),
  })

  it('arrives loaded with 40 and goes into the hand', () => {
    const into = collector()
    collect(ITEMS.sprinkler, into)
    expect(into.arsenal.owned.has('sprinkler')).toBe(true)
    expect(into.arsenal.ammo.fine).toBe(40)
    expect(into.arsenal.pending).toBe('sprinkler')
  })

  it.each([
    ['fine', 20],
    ['finebag', 50],
  ])('%s tops fine salt up by %i', (item, amount) => {
    const into = collector()
    collect(ITEMS[item], into)
    expect(into.arsenal.ammo.fine).toBe(amount)
  })
})

// The approved gunplay plan: brine comes as a jug of 60 and a tank of 150, and
// the Ice Melter is found on E1M3.
describe('the Ice Melter and its brine', () => {
  const collector = () => ({
    health: createHealth(),
    arsenal: createArsenal(),
    keys: new Set<string>(),
  })

  it('arrives loaded and goes into the hand', () => {
    const into = collector()
    collect(ITEMS.icemelter, into)
    expect(into.arsenal.owned.has('icemelter')).toBe(true)
    expect(into.arsenal.ammo.brine).toBeGreaterThan(0)
    expect(into.arsenal.pending).toBe('icemelter')
  })

  it.each([
    ['brinejug', 60],
    ['brinetank', 150],
  ])('%s tops brine up by %i', (item, amount) => {
    const into = collector()
    collect(ITEMS[item], into)
    expect(into.arsenal.ammo.brine).toBe(amount)
  })

  it('lies on The Brine Vats', () => {
    expect(e1m3.entities).toContainEqual(expect.objectContaining({ item: 'icemelter' }))
  })
})
