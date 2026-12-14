import { KEY_COLOURS } from '../data/palette.ts'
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
  health: {
    id: 'health',
    name: 'MEDIKIT',
    effect: { kind: 'health', amount: 25 },
    color: 0xd8e4dc,
    height: 0.16,
    shape: 'cross',
  },

  medkit: {
    id: 'medkit',
    name: 'FIRST AID CRATE',
    effect: { kind: 'health', amount: 50 },
    color: 0xe8e4d8,
    height: 0.22,
    shape: 'cross',
  },

  armourshard: {
    id: 'armourshard',
    name: 'SALT PLATE',
    effect: { kind: 'armour', amount: 15 },
    color: 0x7fc8a8,
    height: 0.16,
    shape: 'shield',
  },

  armour: {
    id: 'armour',
    name: 'SALT VEST',
    effect: { kind: 'armour', amount: 50 },
    color: 0x4fb488,
    height: 0.24,
    shape: 'shield',
  },

  coarse: {
    id: 'coarse',
    name: 'COARSE ROUNDS',
    effect: { kind: 'ammo', ammo: 'coarse', amount: 8 },
    color: 0xb0a68c,
    height: 0.12,
    shape: 'box',
  },

  coarsebox: {
    id: 'coarsebox',
    name: 'BOX OF COARSE',
    effect: { kind: 'ammo', ammo: 'coarse', amount: 20 },
    color: 0x8c8470,
    height: 0.18,
    shape: 'box',
  },

  grinder: {
    id: 'grinder',
    // Arrives loaded, so picking it up is immediately worth something even if
    // you never find another box of coarse.
    name: 'THE GRINDER',
    effect: { kind: 'weapon', weapon: 'grinder', ammo: 'coarse', amount: 8 },
    color: 0x9aa0a8,
    height: 0.2,
    shape: 'gun',
  },

  fine: {
    id: 'fine',
    name: 'FINE SALT',
    effect: { kind: 'ammo', ammo: 'fine', amount: 20 },
    color: 0xdcecf4,
    height: 0.12,
    shape: 'box',
  },

  finebag: {
    id: 'finebag',
    name: 'BAG OF FINE',
    effect: { kind: 'ammo', ammo: 'fine', amount: 50 },
    color: 0xb4d4ea,
    height: 0.18,
    shape: 'box',
  },

  sprinkler: {
    id: 'sprinkler',
    name: 'THE SPRINKLER',
    effect: { kind: 'weapon', weapon: 'sprinkler', ammo: 'fine', amount: 40 },
    color: 0x6fb8d8,
    height: 0.2,
    shape: 'gun',
  },

  brinejug: {
    id: 'brinejug',
    name: 'BRINE JUG',
    effect: { kind: 'ammo', ammo: 'brine', amount: 60 },
    color: 0x8fe0d4,
    height: 0.14,
    shape: 'box',
  },

  brinetank: {
    id: 'brinetank',
    name: 'BRINE TANK',
    effect: { kind: 'ammo', ammo: 'brine', amount: 150 },
    color: 0x4fb8b0,
    height: 0.2,
    shape: 'box',
  },

  icemelter: {
    id: 'icemelter',
    name: 'THE ICE MELTER',
    // Twenty a second, so this is five seconds of spray.
    effect: { kind: 'weapon', weapon: 'icemelter', ammo: 'brine', amount: 100 },
    color: 0x3fd0c0,
    height: 0.2,
    shape: 'gun',
  },

  lick: {
    id: 'lick',
    name: 'SALT LICK',
    effect: { kind: 'ammo', ammo: 'licks', amount: 1 },
    color: 0xf0c4b4,
    height: 0.16,
    shape: 'box',
  },

  saltlick: {
    id: 'saltlick',
    // Two of the three it can hold.
    name: 'THE LICK LOBBER',
    effect: { kind: 'weapon', weapon: 'saltlick', ammo: 'licks', amount: 2 },
    color: 0xd8907c,
    height: 0.22,
    shape: 'gun',
  },

  redkey: {
    id: 'redkey',
    name: 'RED KEYCARD',
    effect: { kind: 'key', key: 'red' },
    color: KEY_COLOURS.red,
    height: 0.14,
    shape: 'card',
  },

  bluekey: {
    id: 'bluekey',
    name: 'BLUE KEYCARD',
    effect: { kind: 'key', key: 'blue' },
    color: KEY_COLOURS.blue,
    height: 0.14,
    shape: 'card',
  },

  yellowkey: {
    id: 'yellowkey',
    name: 'YELLOW KEYCARD',
    effect: { kind: 'key', key: 'yellow' },
    color: KEY_COLOURS.yellow,
    height: 0.14,
    shape: 'card',
  },
}
