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
    id: 'packed',
    weapon: 'saltshaker',
    name: 'Packed grain',
    text: ['SAVE IT THREE SECONDS', 'AND ONE GRAIN HITS', 'FIVE TIMES AS HARD'],
    mark: 'P',
    over: mods({ packed: 3 }),
  },
  {
    id: 'bounce',
    weapon: 'saltshaker',
    name: 'Bank shot',
    text: ['OFF A WALL IT FINDS', 'A SLUG AND HITS TWICE', 'AS HARD'],
    mark: 'B',
    over: mods({ bounce: true }),
  },
  {
    id: 'tail',
    weapon: 'saltshaker',
    name: 'Salted tail',
    text: ['FROM BEHIND A GRAIN', 'HITS THREE TIMES', 'AS HARD'],
    mark: 'T',
    over: mods({ tail: true }),
  },
  {
    id: 'rocksalt',
    weapon: 'grinder',
    name: 'Rock salt',
    text: ['ONE HEAVY LUMP THAT', 'GOES THROUGH', 'THE WHOLE LINE'],
    mark: 'R',
    over: {
      pellets: 1,
      damage: 40,
      spread: 0.07,
      falloff: 0.8,
      range: 30,
      ...mods({ pierce: true }),
    },
  },
  {
    id: 'wallslam',
    weapon: 'grinder',
    name: 'Wall slam',
    text: ['THROW ONE INTO A WALL', 'OR INTO ANOTHER AND', 'IT HURTS AGAIN'],
    mark: 'W',
    over: { knockback: 0.0036, ...mods({ slam: 18 }) },
  },
  {
    id: 'freecrank',
    weapon: 'grinder',
    name: 'Free crank',
    text: ['KILL WHAT IS BIGGER THAN', 'A GRUB AND THE NEXT SHOT', 'IS READY AND FREE'],
    mark: 'F',
    over: mods({ chain: true }),
  },
  {
    id: 'saltline',
    weapon: 'sprinkler',
    name: 'Salt line',
    text: ['AIM AT THE FLOOR TO', 'POUR A LINE NO SLUG', 'WILL CROSS'],
    mark: 'L',
    over: mods({ line: 6 }),
  },
  {
    id: 'lawn',
    weapon: 'sprinkler',
    name: 'Lawn sprinkler',
    text: ['HOLD IT A SECOND AND', 'IT SPRAYS ALL', 'ROUND YOU'],
    mark: 'S',
    over: mods({ lawn: 0.8 }),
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
    id: 'pickled',
    weapon: 'icemelter',
    name: 'Pickled',
    text: ['BRINED SLUGS TAKE', 'HALF AGAIN FROM', 'ALL ELSE YOU HOLD'],
    mark: 'K',
    over: mods({ pickle: 0.5 }),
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
    text: ['A DYING SLUG', 'PASSES ITS BRINE ON'],
    mark: 'S',
    over: mods({ rot: 2.5 }),
  },
  {
    id: 'saltmine',
    weapon: 'saltlick',
    name: 'Salt mine',
    text: ['A BLOCK ON THE FLOOR', 'WAITS FOR A SLUG', 'TO COME NEAR'],
    mark: 'M',
    over: mods({ mine: 20 }),
  },
  {
    id: 'crumble',
    weapon: 'saltlick',
    name: 'Crumble',
    text: ['THE BLOCK BREAKS INTO', 'FOUR MORE AND THOSE', 'NEVER HURT YOU'],
    mark: 'C',
    over: mods({ crumble: 4 }),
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
    id: 'pullcord',
    weapon: 'saltsaw',
    name: 'Pull cord',
    text: ['THE FIRST PULL DRAGS', 'YOU IN AND STUNS WHAT', 'YOU LAND ON'],
    mark: 'P',
    over: mods({ cord: 5 }),
  },
  {
    id: 'guard',
    weapon: 'saltsaw',
    name: 'Splash guard',
    text: ['HELD RUNNING IT THROWS', 'SPIT BACK WHERE IT', 'CAME FROM'],
    mark: 'G',
    over: mods({ guard: true }),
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
    text: ['WHAT IT CUTS BURNS AND', 'LIGHTS WHAT', 'IT TOUCHES'],
    mark: 'C',
    over: mods({ chilli: 2 }),
  },
]

/**
 * Pairs that do something together neither does alone, and what. A card says
 * so when the player holds the partner, and one card of three is drawn from
 * these when it can be.
 */
export const PAIRS: readonly (readonly [string, string, string])[] = [
  ['packed', 'bounce', 'BANK THE SAVED GRAIN'],
  ['packed', 'tail', 'FOR A BACK'],
  ['bounce', 'tail', 'BANK ONE INTO A BACK'],
  ['rocksalt', 'freecrank', 'ONE LINE NO WAIT'],
  ['rocksalt', 'wallslam', 'THROWS THE WHOLE LINE'],
  ['wallslam', 'freecrank', 'A SLAM LOADS IT TOO'],
  ['saltline', 'lawn', 'POURS A RING ROUND YOU'],
  ['saltline', 'fanspray', 'POURS IT THREE WIDE'],
  ['pickled', 'packed', 'BRINE THEN THE GRAIN'],
  ['pickled', 'rocksalt', 'BRINE A LINE SHOOT IT'],
  ['pickled', 'saltmine', 'BRINED THEN BLOWN UP'],
  ['pickled', 'chilli', 'BRINE IT THEN CUT'],
  ['puddles', 'rot', 'ONE POOL A WHOLE ROOM'],
  ['puddles', 'wallslam', 'THROW THEM IN'],
  ['pickled', 'puddles', 'FIGHT THEM IN THE POOL'],
  ['saltmine', 'saltjump', 'STEP ON ONE TO LEAP'],
  ['saltmine', 'crumble', 'EVERY PIECE WAITS TOO'],
  ['pullcord', 'chilli', 'LEAP IN LIGHT THE PACK'],
  ['pullcord', 'saltjump', 'OUT WITH ONE IN AGAIN'],
  ['saltline', 'saltmine', 'HOLD THEM BY THE MINE'],
]

/** What `id` does with a perk already held, or null. */
export function partnerLine(
  perks: ReadonlySet<string>,
  id: string,
): { id: string; text: string } | null {
  for (const [a, b, text] of PAIRS) {
    if (a === id && perks.has(b)) return { id: b, text }
    if (b === id && perks.has(a)) return { id: a, text }
  }
  return null
}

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
      !(p.excludes ?? []).some((other) => perks.has(other)) &&
      PERKS.filter((q) => q.weapon === p.weapon && perks.has(q.id)).length < PLACES,
  )
}

/** Places for a weapon's marks on the status bar, and so the most one weapon can hold. */
export const PLACES = 3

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
  const draw = (from: Perk[]) => {
    const perk = from[Math.floor(rng() * from.length)]
    pool.splice(pool.indexOf(perk), 1)
    chosen.push(perk)
  }
  // One that works with something held, when there is one; never all three for one weapon
  // when there is another to be had.
  const partners = pool.filter((p) => partnerLine(perks, p.id))
  if (partners.length > 0) draw(partners)
  while (chosen.length < OFFERED && pool.length > 0) {
    const weapons = new Set(chosen.map((p) => p.weapon))
    const other = pool.filter((p) => !weapons.has(p.weapon))
    draw(chosen.length === OFFERED - 1 && weapons.size === 1 && other.length > 0 ? other : pool)
  }
  return chosen
}

/** The perks held, in the order of the arsenal's weapons. */
export function heldPerks(perks: ReadonlySet<string>): Perk[] {
  const slot = (id: string) => WEAPONS[id].slot
  return PERKS.filter((p) => perks.has(p.id)).sort((a, b) => slot(a.weapon) - slot(b.weapon))
}
