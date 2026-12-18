import {
  addAmmo,
  createArsenal,
  givePerk,
  giveWeapon,
  takeUp,
  weaponOf,
  type Arsenal,
} from './weapons/arsenal.ts'
import type { PlayerHealth } from './player/health.ts'
import { WEAPONS } from './weapons/definitions.ts'
import { PERK_BY_ID, PERKS, PLACES } from './weapons/perks.ts'
import { LEVELS } from './world/levels/index.ts'

/**
 * The developer menu: go to any level, take any weapon or perk, take no damage.
 *
 * Pure, as the perk choice is: `ui/devscreen.ts` draws it and the loop feeds it
 * the keys, the wheel, the mouse and the click. The pointer stays locked while
 * it is up, so Enter or a click takes whichever row is lit.
 */

export type DevRow =
  | { kind: 'level'; index: number; name: string }
  | { kind: 'weapon'; id: string; name: string }
  | { kind: 'god'; name: string }
  | { kind: 'perk'; id: string; name: string; weapon: string }

const weaponName = (id: string) => WEAPONS[id].name.replace(/^The /, '')

const LEVEL_ROWS: DevRow[] = LEVELS.map((l, index) => ({ kind: 'level', index, name: l.name }))
const carried = createArsenal().owned
const WEAPON_ROWS: DevRow[] = Object.values(WEAPONS)
  .filter((w) => !carried.has(w.id))
  .sort((a, b) => a.slot - b.slot)
  .map((w) => ({ kind: 'weapon', id: w.id, name: weaponName(w.id) }))
const GOD_ROWS: DevRow[] = [{ kind: 'god', name: 'God mode' }]
const PERK_ROWS: DevRow[] = PERKS.map((p) => ({
  kind: 'perk',
  id: p.id,
  name: p.name,
  weapon: weaponName(p.weapon),
}))

/** The left-hand column, then perks down the right. */
const LEFT_ROWS = [...LEVEL_ROWS, ...WEAPON_ROWS, ...GOD_ROWS]
export const DEV_ROWS: readonly DevRow[] = [...LEFT_ROWS, ...PERK_ROWS]
/** Where the right-hand column starts. */
export const RIGHT_COLUMN = LEFT_ROWS.length

export interface DevMenu {
  /** The row lit, which Enter or a click takes. */
  lit: number
  /** Mouse travel since the light last moved, radians of look. */
  across: number
  down: number
}

/** Radians of look that move the light one row, and one column. */
export const ROW_STEP = 0.05
export const COLUMN_STEP = 0.2

export const createDevMenu = (): DevMenu => ({ lit: 0, across: 0, down: 0 })

export const litRow = (menu: DevMenu): DevRow => DEV_ROWS[menu.lit]

/** Move the light by rows, stopping at the ends. */
export function moveRow(menu: DevMenu, rows: number): void {
  menu.lit = Math.min(DEV_ROWS.length - 1, Math.max(0, menu.lit + rows))
}

/** Move the light to the other column, level with where it was if there is a row there. */
export function moveColumn(menu: DevMenu, direction: number): void {
  const right = menu.lit >= RIGHT_COLUMN
  if (direction > 0 === right) return
  menu.lit = right ? Math.min(RIGHT_COLUMN - 1, menu.lit - RIGHT_COLUMN) : RIGHT_COLUMN + menu.lit
}

/**
 * The mouse moved by this much look: positive yaw turns left, positive pitch
 * turns up. Crossing a column drops the travel down it and the other way
 * about, so a slightly slanted stroke does one thing.
 */
export function steerMenu(menu: DevMenu, yaw: number, pitch: number): void {
  menu.across -= yaw
  menu.down -= pitch
  if (Math.abs(menu.across) >= COLUMN_STEP) {
    moveColumn(menu, Math.sign(menu.across))
    menu.across = 0
    menu.down = 0
    return
  }
  const rows = Math.trunc(menu.down / ROW_STEP)
  if (rows === 0) return
  moveRow(menu, rows)
  menu.down -= rows * ROW_STEP
  menu.across = 0
}

/** Switch god mode. Switching it on also fills the health it will hold. */
export function toggleGod(health: PlayerHealth): void {
  health.god = !health.god
  if (health.god) health.hp = health.hpMax
}

/** Give a weapon with its ammo full, and put it in hand. */
export function grantWeapon(arsenal: Arsenal, id: string): void {
  giveWeapon(arsenal, id)
  const { ammo } = weaponOf(arsenal, id)
  if (ammo) addAmmo(arsenal, ammo, arsenal.ammoMax[ammo])
  if (arsenal.current !== id || arsenal.pending) takeUp(arsenal, id)
}

/**
 * Take a perk, or put it down if it is held. Taking one brings its weapon if
 * that is missing, and puts down any perk it cannot be held with.
 */
export function togglePerk(arsenal: Arsenal, id: string): void {
  if (arsenal.perks.delete(id)) return
  const perk = PERK_BY_ID.get(id)
  if (!perk) throw new Error(`unknown perk: ${id}`)
  if (!arsenal.owned.has(perk.weapon)) grantWeapon(arsenal, perk.weapon)
  for (const other of perk.excludes ?? []) arsenal.perks.delete(other)
  // A weapon has three places, so a fourth perk takes the oldest one's.
  const ofWeapon = [...arsenal.perks].filter((p) => PERK_BY_ID.get(p)?.weapon === perk.weapon)
  if (ofWeapon.length >= PLACES) arsenal.perks.delete(ofWeapon[0])
  givePerk(arsenal, id)
}
