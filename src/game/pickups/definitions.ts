import type { ItemDef } from './types.ts'

/**
 * Everything you can pick up off the floor.
 *
 * The catalogue is deliberately limited to what the arsenal can actually use:
 * an item that tops up a pool nothing spends is a pickup that silently refuses
 * itself, which reads as a broken pickup.
 *
 * Nothing restores a bar in one go. A single item that fills you to the cap
 * removes the reason to look in the next room, which is the whole job the
 * pickups are here to do.
 */
export const ITEMS: Record<string, ItemDef> = {
  perk: {
    id: 'perk',
    name: 'PERK',
    effect: { kind: 'perk' },
    // Larger than the rest of what a chest holds: it is the reason to open one.
    height: 0.3,
  },

  health: {
    id: 'health',
    name: 'MEDIKIT',
    effect: { kind: 'health', amount: 25 },
    height: 0.16,
  },

  medkit: {
    id: 'medkit',
    name: 'FIRST AID CRATE',
    effect: { kind: 'health', amount: 50 },
    height: 0.22,
  },

  armourshard: {
    id: 'armourshard',
    name: 'SALT PLATE',
    effect: { kind: 'armour', amount: 15 },
    height: 0.16,
  },

  armour: {
    id: 'armour',
    name: 'SALT VEST',
    effect: { kind: 'armour', amount: 50 },
    height: 0.24,
  },

  coarse: {
    id: 'coarse',
    name: 'COARSE ROUNDS',
    effect: { kind: 'ammo', ammo: 'coarse', amount: 8 },
    height: 0.12,
  },

  coarsebox: {
    id: 'coarsebox',
    name: 'BOX OF COARSE',
    effect: { kind: 'ammo', ammo: 'coarse', amount: 20 },
    height: 0.18,
  },

  grinder: {
    id: 'grinder',
    // Arrives loaded, so picking it up is immediately worth something even if
    // you never find another box of coarse.
    name: 'THE GRINDER',
    effect: { kind: 'weapon', weapon: 'grinder', ammo: 'coarse', amount: 8 },
    height: 0.2,
  },

  fine: {
    id: 'fine',
    name: 'FINE SALT',
    effect: { kind: 'ammo', ammo: 'fine', amount: 20 },
    height: 0.12,
  },

  finebag: {
    id: 'finebag',
    name: 'BAG OF FINE',
    effect: { kind: 'ammo', ammo: 'fine', amount: 50 },
    height: 0.18,
  },

  sprinkler: {
    id: 'sprinkler',
    name: 'THE SPRINKLER',
    effect: { kind: 'weapon', weapon: 'sprinkler', ammo: 'fine', amount: 40 },
    height: 0.2,
  },

  brinejug: {
    id: 'brinejug',
    name: 'BRINE JUG',
    effect: { kind: 'ammo', ammo: 'brine', amount: 60 },
    height: 0.14,
  },

  brinetank: {
    id: 'brinetank',
    name: 'BRINE TANK',
    effect: { kind: 'ammo', ammo: 'brine', amount: 150 },
    height: 0.2,
  },

  icemelter: {
    id: 'icemelter',
    name: 'THE ICE MELTER',
    // Twenty a second, so this is five seconds of spray.
    effect: { kind: 'weapon', weapon: 'icemelter', ammo: 'brine', amount: 100 },
    height: 0.2,
  },

  lick: {
    id: 'lick',
    name: 'SALT LICK',
    effect: { kind: 'ammo', ammo: 'licks', amount: 1 },
    height: 0.16,
  },

  saltlick: {
    id: 'saltlick',
    // Two of the three it can hold.
    name: 'THE LICK LOBBER',
    effect: { kind: 'weapon', weapon: 'saltlick', ammo: 'licks', amount: 2 },
    height: 0.22,
  },

  saltsaw: {
    id: 'saltsaw',
    name: 'THE SALT SAW',
    // Nothing to load: the chain is salt-toothed and needs no supply.
    effect: { kind: 'weapon', weapon: 'saltsaw', ammo: null, amount: 0 },
    height: 0.2,
  },

  redkey: {
    id: 'redkey',
    name: 'RED KEYCARD',
    effect: { kind: 'key', key: 'red' },
    height: 0.14,
  },

  bluekey: {
    id: 'bluekey',
    name: 'BLUE KEYCARD',
    effect: { kind: 'key', key: 'blue' },
    height: 0.14,
  },

  yellowkey: {
    id: 'yellowkey',
    name: 'YELLOW KEYCARD',
    effect: { kind: 'key', key: 'yellow' },
    height: 0.14,
  },
}
