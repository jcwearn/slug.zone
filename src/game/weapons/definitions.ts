import type { WeaponDef } from './types.ts'

/**
 * The salt arsenal. Only the first two are implemented; the rest land in G6.
 *
 * Numbers are tuned against the 60Hz fixed step, so a cooldown is always a
 * whole number of ticks give or take a millisecond -- a cooldown that lands
 * mid-tick makes the effective fire rate wobble between two values.
 */
export const WEAPONS: Record<string, WeaponDef> = {
  saltshaker: {
    id: 'saltshaker',
    name: 'Salt Shaker',
    slot: 1,
    // The one weapon with no ammo pool. A player who burns everything else
    // still has a way to kill a Grub, so a level is never unwinnable.
    ammo: null,
    ammoPerShot: 0,
    // 23 ticks, about 31 damage a second. Much faster and it does everything
    // the rest of the arsenal can, with no ammo to run out of.
    cooldown: 0.3833,
    pellets: 1,
    spread: 0.012,
    damage: 12,
    range: 40,
    falloff: 0.55,
    automatic: false,
    raiseTime: 0.25,
    recoil: { kick: 0.6, recover: 12, climb: 0.008 },
    shake: { pixels: 0, seconds: 0 },
    flash: { size: 0.045, colour: 0xfff4c0 },
    grain: { size: 0.04, count: 18, travel: 0.09, scatter: 0.022, colour: 0xfdfbf0, gravity: 4 },
    knockback: 0,
    crank: false,
  },

  grinder: {
    id: 'grinder',
    name: 'The Grinder',
    slot: 2,
    ammo: 'coarse',
    ammoPerShot: 1,
    cooldown: 0.8,
    pellets: 8,
    spread: 0.14,
    // Per pellet. All eight landing is 72, which two-shots a Slimebloat and
    // is meant to feel worth the ammo at knife range.
    damage: 9,
    range: 18,
    falloff: 0.3,
    automatic: false,
    raiseTime: 0.4,
    recoil: { kick: 2.2, recover: 5, climb: 0.05 },
    shake: { pixels: 2, seconds: 0.12 },
    flash: { size: 0.08, colour: 0xffc860 },
    grain: { size: 0.09, count: 6, travel: 0.14, scatter: 0.09, colour: 0x9c9890, gravity: 14 },
    // A point-blank volley of about 70 moves a Brute two thirds of a cell and
    // the Matriarch hardly at all.
    knockback: 0.0018,
    crank: true,
  },
}

export const BY_SLOT = new Map<number, string>(Object.values(WEAPONS).map((w) => [w.slot, w.id]))
