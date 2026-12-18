import { WEAPONS, BY_SLOT } from './definitions.ts'
import { available, PERK_BY_ID, weaponFor } from './perks.ts'
import type { AmmoKind, WeaponDef } from './types.ts'

/**
 * Which weapons the player has, how much ammo, and what the weapon is doing
 * right now.
 *
 * Pure state plus pure transitions: no three.js, no audio, no DOM. Firing
 * returns a description of what happened and the caller turns that into
 * raycasts, sounds and muzzle flashes. That split is what makes fire-rate
 * gating, ammo accounting and the switch sequence unit-testable, which matters
 * because all three are the kind of thing that only misbehaves under fast
 * input.
 */

export type WeaponPhase = 'ready' | 'firing' | 'lowering' | 'raising'

export interface Arsenal {
  owned: Set<string>
  /** Perks held until death; `weaponFor` lays them over the weapons. */
  perks: Set<string>
  ammo: Record<AmmoKind, number>
  ammoMax: Record<AmmoKind, number>
  current: string
  /** The gun in hand before the melee key was pressed; what it switches back to. */
  lastGun: string
  /** Set while a switch is in flight; becomes `current` after lowering. */
  pending: string | null
  phase: WeaponPhase
  /** Seconds remaining in the current phase. */
  timer: number
  /** Seconds until the weapon can fire again. */
  cooldown: number
  /** Set by `fire` when the trigger is held on a weapon able to shoot. */
  pulled: boolean
  /** Seconds the trigger has been held without a break. */
  spin: number
  /** How far the cone has opened, 0 to 1. */
  bloom: number
  /** Seconds since a grain was last spent by a weapon that can save one. */
  saved: number
  /** Seconds until the saw's cord can drag the player again. */
  cordRest: number
  /** Perks that have just done something, for the caller to show and empty. */
  fired: string[]
}

/** Say that a perk has just done something. */
export function perkFired(arsenal: Arsenal, id: string): void {
  if (arsenal.perks.has(id) && !arsenal.fired.includes(id)) arsenal.fired.push(id)
}

export const LOWER_TIME = 0.14

export function createArsenal(): Arsenal {
  return {
    // The saw needs no ammo, so it is carried from the first tick of every run.
    owned: new Set(['saltshaker', 'saltsaw']),
    perks: new Set<string>(),
    ammo: { fine: 0, coarse: 0, brine: 0, licks: 0 },
    ammoMax: { fine: 200, coarse: 60, brine: 300, licks: 3 },
    current: 'saltshaker',
    lastGun: 'saltshaker',
    pending: null,
    phase: 'ready',
    timer: 0,
    cooldown: 0,
    pulled: false,
    spin: 0,
    bloom: 0,
    saved: 0,
    cordRest: 0,
    fired: [],
  }
}

/** The weapon in hand, with the player's perks on it. */
export const definition = (arsenal: Arsenal): WeaponDef => weaponOf(arsenal, arsenal.current)

/** Any weapon as this player has it. */
export const weaponOf = (arsenal: Arsenal, id: string): WeaponDef => weaponFor(arsenal.perks, id)

export function hasAmmoFor(arsenal: Arsenal, def: WeaponDef): boolean {
  if (def.ammo === null) return true
  return arsenal.ammo[def.ammo] >= def.ammoPerShot
}

/** Whether the Salt Shaker has a saved grain in it. */
export function packedReady(arsenal: Arsenal): boolean {
  const { packed } = weaponOf(arsenal, 'saltshaker').mods
  return packed > 0 && arsenal.saved >= packed - EPSILON
}

/** Returns how much was actually taken, which is less than asked at the cap. */
export function addAmmo(arsenal: Arsenal, kind: AmmoKind, amount: number): number {
  const before = arsenal.ammo[kind]
  arsenal.ammo[kind] = Math.min(arsenal.ammoMax[kind], before + amount)
  return arsenal.ammo[kind] - before
}

export function giveWeapon(arsenal: Arsenal, id: string): boolean {
  if (!WEAPONS[id]) throw new Error(`unknown weapon: ${id}`)
  const isNew = !arsenal.owned.has(id)
  arsenal.owned.add(id)
  return isNew
}

/**
 * Take a perk, which lasts until the run ends. False and nothing taken when it
 * is not on offer: unknown, already held, for a weapon not held, or for a
 * weapon whose `PLACES` are all taken.
 */
export function givePerk(arsenal: Arsenal, id: string): boolean {
  const perk = PERK_BY_ID.get(id)
  if (!perk || !available(arsenal.owned, arsenal.perks).includes(perk)) return false
  arsenal.perks.add(id)
  return true
}

/**
 * Begin switching. Returns false if the switch is refused.
 *
 * Refused rather than queued: queueing means mashing 1-2-1-2 builds a backlog
 * the player then has to watch play out, which feels broken. Dropping the
 * input keeps the weapon responsive to whatever key was pressed last that the
 * game could actually honour.
 */
export function selectWeapon(arsenal: Arsenal, id: string): boolean {
  if (!arsenal.owned.has(id)) return false
  if (id === arsenal.current && arsenal.pending === null) return false
  if (arsenal.phase === 'lowering' || arsenal.phase === 'raising') return false

  arsenal.pending = id
  arsenal.phase = 'lowering'
  arsenal.timer = LOWER_TIME
  return true
}

/**
 * Bring up a weapon that has just been picked up.
 *
 * Unlike `selectWeapon` it is never refused: a switch already in flight is
 * redirected, because a find that stays put away is one the player may not
 * know they have.
 */
export function takeUp(arsenal: Arsenal, id: string): void {
  if (!arsenal.owned.has(id)) return
  arsenal.pending = id
  if (arsenal.phase === 'lowering') return
  arsenal.phase = 'lowering'
  arsenal.timer = LOWER_TIME
}

export function selectSlot(arsenal: Arsenal, slot: number): boolean {
  const id = BY_SLOT.get(slot)
  return id ? selectWeapon(arsenal, id) : false
}

/**
 * The melee key: from a gun to the melee weapon, and from it back to the gun
 * that was in hand. Pressing it again while a switch is in flight is refused,
 * as any switch is.
 */
export function toggleMelee(arsenal: Arsenal): boolean {
  const target = WEAPONS[arsenal.current]
  if (target.melee) return selectWeapon(arsenal, arsenal.lastGun)
  const melee = Object.values(WEAPONS).find((w) => w.melee)
  return melee ? selectWeapon(arsenal, melee.id) : false
}

/**
 * Next owned gun by slot order, wrapping. For the mouse wheel, which never
 * lands on a melee weapon; from one it moves on from the gun it replaced.
 */
export function cycleWeapon(arsenal: Arsenal, direction: 1 | -1): boolean {
  const owned = Object.values(WEAPONS)
    .filter((w) => !w.melee && arsenal.owned.has(w.id))
    .sort((a, b) => a.slot - b.slot)
  const from = WEAPONS[arsenal.current].melee ? arsenal.lastGun : arsenal.current
  const index = owned.findIndex((w) => w.id === from)
  const next = owned[(index + direction + owned.length) % owned.length]
  return selectWeapon(arsenal, next.id)
}

/** Float error in a sum of fixed steps, which would otherwise cost a tick. */
const EPSILON = 1e-9
/** Arms of a lawn sprinkler, and the radians a second they turn. */
export const ARMS = 4
const ARM_RATE = 7

const spunUp = (arsenal: Arsenal, def: WeaponDef) => arsenal.spin >= def.spinUp - EPSILON

/** The spread cone's half-angle right now, radians. */
export function spreadNow(arsenal: Arsenal): number {
  const def = definition(arsenal)
  if (!def.bloom) return def.spread
  return def.spread + (def.bloom.spread - def.spread) * arsenal.bloom
}

/**
 * Wind the spin-up and the bloom on by one tick.
 *
 * The bloom opens only once the weapon is spun up, so the first grain leaves at
 * the tight end of the cone. Letting go loses the spin at once and closes the
 * cone over `close` seconds.
 */
function tickTrigger(arsenal: Arsenal, dt: number): void {
  const def = definition(arsenal)
  if (def.bloom) {
    if (!arsenal.pulled) arsenal.bloom = Math.max(0, arsenal.bloom - dt / def.bloom.close)
    else if (spunUp(arsenal, def)) arsenal.bloom = Math.min(1, arsenal.bloom + dt / def.bloom.open)
  }
  arsenal.spin = arsenal.pulled ? arsenal.spin + dt : 0
  arsenal.pulled = false
}

export function tickArsenal(arsenal: Arsenal, dt: number): void {
  tickTrigger(arsenal, dt)
  arsenal.cooldown = Math.max(0, arsenal.cooldown - dt)
  arsenal.saved += dt
  arsenal.cordRest = Math.max(0, arsenal.cordRest - dt)

  if (arsenal.phase === 'ready') return

  arsenal.timer -= dt
  if (arsenal.timer > 0) return

  if (arsenal.phase === 'lowering') {
    // The swap happens at the bottom of the animation, which is what makes a
    // switch read as a swap rather than a teleport.
    if (arsenal.pending) arsenal.current = arsenal.pending
    if (!WEAPONS[arsenal.current].melee) arsenal.lastGun = arsenal.current
    arsenal.pending = null
    // The cone belongs to the weapon put away.
    arsenal.bloom = 0
    arsenal.phase = 'raising'
    arsenal.timer = definition(arsenal).raiseTime
    return
  }

  // 'raising' and 'firing' both settle back to ready. Carry the overshoot so a
  // long frame does not silently lengthen the animation.
  const overshoot = -arsenal.timer
  arsenal.phase = 'ready'
  arsenal.timer = 0
  arsenal.cooldown = Math.max(0, arsenal.cooldown - overshoot)
}

export type FireRefusal = 'cooldown' | 'switching' | 'no-ammo' | 'spinning'

export interface FireResult {
  fired: boolean
  reason?: FireRefusal
  def?: WeaponDef
  /** Spread angles in radians, one per pellet, offset from the aim direction. */
  angles?: number[]
  /** A grain that was saved, which hits harder. */
  packed?: boolean
  /** Headings off the aim that the arms of a lawn sprinkler throw along on this shot. */
  round?: number[]
  ammoLeft?: number
}

/**
 * Attempt to fire. Call it on every tick the trigger is held: that is how a
 * spin-up and a bloom know it has not been let go.
 *
 * `rng` is passed in rather than reached for, so a shot is reproducible: the
 * same arsenal state and the same seed produce the same pellet pattern. That
 * is what lets the spread be asserted rather than merely sampled.
 */
export function fire(arsenal: Arsenal, rng: () => number): FireResult {
  if (arsenal.phase === 'lowering' || arsenal.phase === 'raising') {
    return { fired: false, reason: 'switching' }
  }
  const def = definition(arsenal)
  const loaded = hasAmmoFor(arsenal, def)
  // Ahead of the cooldown, so a tick spent waiting on it still counts as held.
  if (loaded) arsenal.pulled = true
  // Past float error: three steps off 0.05 leave a sliver, which would cost the
  // Ice Melter a fourth tick on every droplet.
  if (arsenal.cooldown > EPSILON) return { fired: false, reason: 'cooldown' }
  if (!loaded) return { fired: false, reason: 'no-ammo' }
  if (!spunUp(arsenal, def)) return { fired: false, reason: 'spinning' }

  if (def.ammo !== null) arsenal.ammo[def.ammo] -= def.ammoPerShot
  arsenal.cooldown = def.cooldown
  arsenal.phase = 'firing'
  arsenal.timer = Math.min(def.cooldown, 0.08)

  const spread = spreadNow(arsenal)
  const angles: number[] = []
  for (let i = 0; i < def.pellets; i++) {
    // A fan lays its streams side by side, each with the cone's own wander.
    if (def.mods.fan > 0)
      angles.push((i - (def.pellets - 1) / 2) * def.mods.fan + (rng() * 2 - 1) * spread)
    // Single-pellet weapons still get a little wander, but a shotgun's first
    // pellet is dead centre so point-blank aim is honest.
    else if (def.pellets > 1 && i === 0) angles.push(0)
    else angles.push((rng() * 2 - 1) * spread)
  }

  if (def.mods.fan > 0) perkFired(arsenal, 'fanspray')
  const packed = def.mods.packed > 0 && arsenal.saved >= def.mods.packed - EPSILON
  if (def.mods.packed > 0) arsenal.saved = 0
  if (packed) perkFired(arsenal, 'packed')

  // The arms go round steadily, so which way each throws is the time held and no roll.
  let round: number[] | undefined
  if (def.mods.lawn > 0 && arsenal.spin >= def.mods.lawn) {
    const turn = arsenal.spin * ARM_RATE
    round = Array.from({ length: ARMS }, (_, i) => turn + (i / ARMS) * Math.PI * 2)
    if (def.ammo) arsenal.ammo[def.ammo] = Math.max(0, arsenal.ammo[def.ammo] - 1)
    perkFired(arsenal, 'lawn')
  }

  return {
    fired: true,
    def,
    packed,
    round,
    angles,
    ammoLeft: def.ammo === null ? Infinity : arsenal.ammo[def.ammo],
  }
}

/** Linear falloff from full damage at the muzzle to `def.falloff` at max range. */
export function damageAtRange(def: WeaponDef, distance: number): number {
  if (distance >= def.range) return 0
  const t = distance / def.range
  return def.damage * (1 - t * (1 - def.falloff))
}
