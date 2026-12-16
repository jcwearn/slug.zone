import { NO_MODS, type WeaponDef } from './types.ts'

/**
 * The salt arsenal.
 *
 * Numbers are tuned against the 60Hz fixed step, so a cooldown is always a
 * whole number of ticks give or take a millisecond -- a cooldown that lands
 * mid-tick makes the effective fire rate wobble between two values.
 */
const DEFINED: Record<string, Omit<WeaponDef, 'mods'>> = {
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
    spinUp: 0,
    bloom: null,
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
    grain: {
      size: 0.04,
      count: 18,
      travel: 0.09,
      scatter: 0.022,
      colour: 0xfdfbf0,
      gravity: 4,
      spill: 3,
    },
    knockback: 0,
    crank: false,
    droplet: null,
    noise: 10,
    lob: null,
    melee: null,
  },

  grinder: {
    id: 'grinder',
    name: 'The Grinder',
    slot: 2,
    ammo: 'coarse',
    ammoPerShot: 1,
    cooldown: 0.8,
    spinUp: 0,
    bloom: null,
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
    grain: {
      size: 0.09,
      count: 6,
      travel: 0.14,
      scatter: 0.09,
      colour: 0x9c9890,
      gravity: 14,
      spill: 3,
    },
    // A point-blank volley of about 70 moves a Brute two thirds of a cell and
    // the Matriarch hardly at all.
    knockback: 0.0018,
    crank: true,
    droplet: null,
    noise: 14,
    lob: null,
    melee: null,
  },

  sprinkler: {
    id: 'sprinkler',
    name: 'Sprinkler',
    slot: 3,
    ammo: 'fine',
    ammoPerShot: 1,
    // Six ticks, ten grains a second.
    cooldown: 0.1,
    spinUp: 0.15,
    // Accurate for a tap, a hose when held: distance is answered by letting go.
    bloom: { spread: 0.09, open: 1, close: 0.3 },
    pellets: 1,
    spread: 0.02,
    // Each grain lands as its own hit and rolls pain, which is what pins a
    // Grub. `commitAt` still protects a wind-up that has gone far enough.
    damage: 5,
    range: 24,
    falloff: 0.5,
    automatic: true,
    raiseTime: 0.3,
    // Small and quick: at ten shots a second anything larger piles up into a
    // view that never comes back down.
    recoil: { kick: 0.45, recover: 14, climb: 0.006 },
    // Longer than the gap between shots, so they run into one steady judder.
    shake: { pixels: 1, seconds: 0.11 },
    flash: { size: 0.032, colour: 0xd0ecff },
    grain: {
      size: 0.03,
      count: 5,
      travel: 0.05,
      scatter: 0.008,
      colour: 0xd6efff,
      gravity: 1,
      spill: 0,
    },
    knockback: 0,
    crank: false,
    droplet: null,
    // Ten a second is heard past one Shaker shot, short of the Grinder.
    noise: 12,
    lob: null,
    melee: null,
  },

  icemelter: {
    id: 'icemelter',
    name: 'Ice Melter',
    slot: 4,
    ammo: 'brine',
    ammoPerShot: 1,
    // Three ticks, twenty droplets a second.
    cooldown: 0.05,
    spinUp: 0,
    bloom: null,
    pellets: 1,
    spread: 0.05,
    // What a droplet does on landing. The brine it leaves is the weapon.
    damage: 1,
    // Grid units. A droplet is gone once it has flown this far.
    range: 6,
    falloff: 1,
    automatic: true,
    raiseTime: 0.3,
    recoil: { kick: 0.15, recover: 14, climb: 0 },
    shake: { pixels: 0, seconds: 0 },
    flash: { size: 0.022, colour: 0x8ff0e0 },
    grain: {
      size: 0.03,
      count: 3,
      travel: 0.06,
      scatter: 0.1,
      colour: 0xa8f4ea,
      gravity: 9,
      spill: 0,
    },
    knockback: 0,
    crank: false,
    // Falls about the height of the muzzle over its whole reach, so a level
    // spray lands on the floor at the end of it.
    droplet: { speed: 30, gravity: 6 },
    // A hiss, heard about as far as the spray reaches.
    noise: 6,
    lob: null,
    melee: null,
  },

  saltlick: {
    id: 'saltlick',
    name: 'Salt Lick',
    slot: 5,
    ammo: 'licks',
    ammoPerShot: 1,
    cooldown: 1.2,
    spinUp: 0,
    bloom: null,
    pellets: 1,
    spread: 0,
    // At the blast, falling off over `lob.radius`.
    damage: 110,
    // How far off the crosshair can ask for the block to come down. Aimed
    // farther it flies on and lands where gravity takes it.
    range: 12,
    falloff: 1,
    automatic: false,
    raiseTime: 0.5,
    recoil: { kick: 3.2, recover: 4, climb: 0.09 },
    shake: { pixels: 3, seconds: 0.22 },
    flash: { size: 0.11, colour: 0xffd0a0 },
    // The debris of the explosion rather than anything in flight.
    grain: {
      size: 0.14,
      count: 10,
      travel: 0.2,
      scatter: 0.3,
      colour: 0xf2cdbb,
      gravity: 9,
      spill: 0,
    },
    // A full blast throws a surviving Brute two cells and the Matriarch under one.
    knockback: 0.004,
    crank: false,
    droplet: null,
    lob: { speed: 32, gravity: 4, radius: 2.5 },
    // The boom, heard farther than the Grinder.
    noise: 16,
    melee: null,
  },

  saltsaw: {
    id: 'saltsaw',
    name: 'Salt Saw',
    slot: 6,
    // Cuts with its chain of teeth; nothing to run out of, so it cannot be
    // starved of the one thing it is for.
    ammo: null,
    ammoPerShot: 0,
    // Six ticks: seven damage a bite, seventy a second to one creature.
    cooldown: 0.1,
    // The chain has to come up to speed before it bites.
    spinUp: 0.25,
    bloom: null,
    pellets: 1,
    spread: 0,
    damage: 7,
    // The reach, which `melee` is what reads. Kept equal so range means
    // something on every weapon.
    range: 1,
    falloff: 1,
    automatic: true,
    raiseTime: 0.35,
    recoil: { kick: 0.3, recover: 14, climb: 0 },
    shake: { pixels: 1, seconds: 0.08 },
    // No flash: the bite throws chips off the creature, and ten flashes a
    // second would hold it solid white.
    flash: { size: 0, colour: 0xfff4c0 },
    grain: {
      size: 0.035,
      count: 5,
      travel: 0.1,
      scatter: 0.2,
      colour: 0xfdfbf0,
      gravity: 12,
      spill: 0,
    },
    knockback: 0,
    crank: false,
    droplet: null,
    lob: null,
    // As loud as the Grinder.
    noise: 14,
    melee: { reach: 1, arc: 0.5, sweep: false, through: true },
  },
}

/**
 * The weapons as defined, with no perk. What a player holds is `weaponFor` in
 * `perks.ts`; read this only for a fact no perk changes, such as a slot or a name.
 */
export const WEAPONS: Record<string, WeaponDef> = Object.fromEntries(
  Object.entries(DEFINED).map(([id, def]) => [id, { ...def, mods: NO_MODS }]),
)

/**
 * The digit keys. A melee weapon is left out: it is reached with the melee key,
 * so its `slot` only says where the status bar draws it.
 */
export const BY_SLOT = new Map<number, string>(
  Object.values(WEAPONS)
    .filter((w) => !w.melee)
    .map((w) => [w.slot, w.id]),
)
