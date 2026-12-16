import { WEAPONS } from './definitions.ts'
import type { Mods, WeaponDef } from './types.ts'

/**
 * Perks: a weapon changed until the player dies.
 *
 * A perk is a partial weapon definition, and `weaponFor` is the one place that
 * lays it over the weapon. Everything that reads what a weapon does -- the
 * game, the held model, the bar, the bot and the duels -- asks for it there, so
 * none can see a weapon the others do not. This is what `activeDef` is to a
 * creature's second phase.
 *
 * Pure: no three.js, no audio, no DOM.
 */

/**
 * A change to a weapon. An object field is merged into the weapon's own rather
 * than replacing it, so a perk for the saw's reach does not have to restate its
 * arc; `null` fields are replaced.
 */
export type Over = {
  [K in keyof WeaponDef]?: WeaponDef[K] extends object | null
    ? K extends 'bloom' | 'droplet' | 'lob' | 'melee'
      ? Partial<NonNullable<WeaponDef[K]>> | null
      : Partial<WeaponDef[K]>
    : WeaponDef[K]
}

export interface Perk {
  id: string
  /** The weapon it changes, which the player must hold to be offered it. */
  weapon: string
  name: string
  /** What it does, in a few short lines for the choice screen. */
  text: string[]
  /** One letter for the status bar's small place, unique among its weapon's perks. */
  mark: string
  over: Over
  /** Perks of the same weapon that cannot be held with it. */
  excludes?: string[]
}

const mods = (m: Partial<Mods>): Over => ({ mods: m as Mods })

export const PERKS: Perk[] = [
  {
    id: 'threehole',
    weapon: 'saltshaker',
    name: 'Three-hole lid',
    text: ['THREE GRAINS A SHOT', 'FIRED SLOWER'],
    mark: 'T',
    over: { pellets: 3, damage: 9, spread: 0.06, cooldown: 0.4833 },
    excludes: ['looselid'],
  },
  {
    id: 'looselid',
    weapon: 'saltshaker',
    name: 'Loose lid',
    text: ['HOLD TO POUR', 'WEAKER GRAINS FAST'],
    mark: 'L',
    over: { automatic: true, cooldown: 0.2, damage: 8, spread: 0.03 },
    excludes: ['threehole'],
  },
  {
    id: 'bounce',
    weapon: 'saltshaker',
    name: 'Bouncing grain',
    text: ['A MISS BOUNCES', 'ONCE OFF A WALL'],
    mark: 'B',
    over: mods({ bounce: true }),
  },

  {
    id: 'oiledcrank',
    weapon: 'grinder',
    name: 'Oiled crank',
    text: ['FIRES HALF AGAIN AS FAST', 'WITH FIVE GRAINS IN A', 'WIDER SPRAY'],
    mark: 'O',
    // Before Rock salt, which is laid over it: held together they are one slug fired half again as fast.
    over: { cooldown: 0.5333, pellets: 5, spread: 0.2 },
  },
  {
    id: 'rocksalt',
    weapon: 'grinder',
    name: 'Rock salt',
    text: ['ONE HEAVY SLUG', 'CARRIES ACROSS A ROOM'],
    mark: 'R',
    over: { pellets: 1, damage: 40, spread: 0.07, falloff: 0.8, range: 30 },
  },
  {
    id: 'wallslam',
    weapon: 'grinder',
    name: 'Wall slam',
    text: ['THROWN INTO A WALL', 'IS HURT AGAIN'],
    mark: 'W',
    // Knockback is doubled with it, or a creature has to be at arm's length to reach a wall.
    over: { knockback: 0.0036, ...mods({ slam: 25 }) },
  },

  {
    id: 'finenozzle',
    weapon: 'sprinkler',
    name: 'Fine nozzle',
    text: ['NO SPIN-UP', 'THE STREAM STAYS NARROW', 'EACH GRAIN HITS LIGHTER'],
    mark: 'F',
    over: { bloom: null, spinUp: 0, damage: 4 },
  },
  {
    id: 'topup',
    weapon: 'sprinkler',
    name: 'Top-up',
    text: ['EACH KILL GIVES', 'FINE SALT BACK'],
    mark: 'U',
    over: mods({ refund: 6 }),
  },
  {
    id: 'fanspray',
    weapon: 'sprinkler',
    name: 'Fan spray',
    text: ['THREE FLAT STREAMS', 'INSTEAD OF ONE'],
    mark: 'A',
    over: { pellets: 3, ammoPerShot: 3, damage: 3, ...mods({ fan: 0.1 }) },
  },

  {
    id: 'longhose',
    weapon: 'icemelter',
    name: 'Long hose',
    text: ['NINE CELLS', 'INSTEAD OF SIX'],
    mark: 'H',
    over: { range: 9, droplet: { speed: 42, gravity: 5 } },
  },
  {
    id: 'puddles',
    weapon: 'icemelter',
    name: 'Puddles',
    text: ['BRINE STAYS ON THE', 'FLOOR AND BURNS'],
    mark: 'P',
    over: mods({ puddle: 4 }),
  },
  {
    id: 'rot',
    weapon: 'icemelter',
    name: 'Spreading rot',
    text: ['A DYING CREATURE', 'PASSES ITS BRINE ON'],
    mark: 'S',
    over: mods({ rot: 2.5 }),
  },

  {
    id: 'wideblock',
    weapon: 'saltlick',
    name: 'Wide block',
    text: ['THE BLAST', 'REACHES FURTHER'],
    mark: 'W',
    over: { lob: { radius: 3.5 } },
  },
  {
    id: 'crumble',
    weapon: 'saltlick',
    name: 'Crumble',
    text: ['THE BLOCK BREAKS', 'INTO THREE SMALL ONES'],
    mark: 'C',
    over: { damage: 80, ...mods({ crumble: 3 }) },
  },
  {
    id: 'saltjump',
    weapon: 'saltlick',
    name: 'Salt jump',
    text: ['YOUR OWN BLAST', 'THROWS YOU UNHURT'],
    mark: 'J',
    over: mods({ jump: true }),
  },

  {
    id: 'longbar',
    weapon: 'saltsaw',
    name: 'Long bar',
    text: ['REACHES NEARLY', 'HALF A CELL MORE'],
    mark: 'L',
    over: { range: 1.4, melee: { reach: 1.4 } },
  },
  {
    id: 'spill',
    weapon: 'saltsaw',
    name: 'Salt spill',
    text: ['A KILL DROPS AMMO', 'FOR A GUN YOU HOLD'],
    mark: 'S',
    over: mods({ spill: true }),
  },
  {
    id: 'chilli',
    weapon: 'saltsaw',
    name: 'Chilli oil',
    text: ['WHAT IT CUTS BURNS', 'TWO MORE SECONDS'],
    mark: 'C',
    over: mods({ chilli: 2 }),
  },
]

export const PERK_BY_ID: ReadonlyMap<string, Perk> = new Map(PERKS.map((p) => [p.id, p]))

/** Every perk a weapon can be given. */
export const perksOf = (weapon: string): Perk[] => PERKS.filter((p) => p.weapon === weapon)

/** Lay one change over a weapon: object fields merge, everything else replaces. */
function lay(base: WeaponDef, over: Over): WeaponDef {
  const out: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(over)) {
    const was = (base as unknown as Record<string, unknown>)[key]
    out[key] =
      value !== null && typeof value === 'object' && was !== null && typeof was === 'object'
        ? { ...was, ...value }
        : value
  }
  return out as unknown as WeaponDef
}

const cache = new Map<string, WeaponDef>()

/**
 * The weapon `id` as a player holding these perks has it.
 *
 * The same object comes back for the same perks, so a caller may compare or
 * keep it. Perks of other weapons are ignored.
 */
export function weaponFor(perks: ReadonlySet<string>, id: string): WeaponDef {
  const base = WEAPONS[id]
  if (!base) throw new Error(`unknown weapon: ${id}`)
  const held = PERKS.filter((p) => p.weapon === id && perks.has(p.id))
  if (held.length === 0) return base
  const key = `${id}|${held.map((p) => p.id).join(',')}`
  let def = cache.get(key)
  if (!def) {
    def = held.reduce((acc, perk) => lay(acc, perk.over), base)
    cache.set(key, def)
  }
  return def
}

/** Perks not yet held, for a weapon the player holds, that do not clash with one they do. */
export function available(owned: ReadonlySet<string>, perks: ReadonlySet<string>): Perk[] {
  return PERKS.filter(
    (p) =>
      owned.has(p.weapon) &&
      !perks.has(p.id) &&
      !(p.excludes ?? []).some((other) => perks.has(other)),
  )
}

/** How many a chest offers to choose from. */
export const OFFERED = 3

/**
 * Up to three different perks to choose between, drawn without repeats. Fewer
 * when fewer are left; none when the player holds every one on offer.
 */
export function offer(
  owned: ReadonlySet<string>,
  perks: ReadonlySet<string>,
  rng: () => number,
): Perk[] {
  const pool = available(owned, perks)
  const chosen: Perk[] = []
  while (chosen.length < OFFERED && pool.length > 0) {
    chosen.push(pool.splice(Math.floor(rng() * pool.length), 1)[0])
  }
  return chosen
}

/** The perks held, in the order of the arsenal's weapons. */
export function heldPerks(perks: ReadonlySet<string>): Perk[] {
  const slot = (id: string) => WEAPONS[id].slot
  return PERKS.filter((p) => perks.has(p.id)).sort((a, b) => slot(a.weapon) - slot(b.weapon))
}
