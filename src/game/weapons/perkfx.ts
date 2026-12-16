import { isAlive, shrivelled, soak, BRINE } from '../enemies/fsm.ts'
import type { Enemy } from '../enemies/enemy.ts'
import { ITEMS } from '../pickups/definitions.ts'
import type { Pickup } from '../pickups/pickups.ts'
import type { PlayerHealth } from '../player/health.ts'
import { ammoWanted } from '../rooms/rooms.ts'
import { addAmmo, type Arsenal } from './arsenal.ts'
import type { WeaponDef } from './types.ts'

/**
 * What a kill does for the perks that care, for the game and the scripted
 * players alike. Pure of drawing and sound: it changes the arsenal and says
 * what it dropped, and the caller shows the rest.
 */

/**
 * A creature `def` just killed: Top-up gives its own ammo back. Returns what
 * was given back, which is less than asked at the cap.
 */
export function refundFor(def: WeaponDef, arsenal: Arsenal): number {
  if (def.mods.refund <= 0 || def.ammo === null) return 0
  return addAmmo(arsenal, def.ammo, def.mods.refund)
}

/**
 * A creature `def` just killed at (x, z): Salt spill drops ammo for the gun the
 * player is shortest of. Null when nothing is wanted, so a full pack drops none.
 */
export function spillFor(
  def: WeaponDef,
  arsenal: Arsenal,
  health: PlayerHealth,
  x: number,
  z: number,
): Pickup | null {
  if (!def.mods.spill) return null
  const wanted = ammoWanted(health, arsenal)
  if (!wanted) return null
  return { def: ITEMS[wanted[0]], x, z, taken: false, spill: true }
}

/**
 * A brined creature has just died: everything within `reach` cells of it that
 * is alive is brined too. Called for each death, so it runs on to the next in
 * line, which is what makes it spread.
 */
export function spreadRot(reach: number, dying: Enemy, enemies: Iterable<Enemy>): Enemy[] {
  if (reach <= 0 || !shrivelled(dying.mind)) return []
  const caught: Enemy[] = []
  for (const other of enemies) {
    if (other === dying || !isAlive(other.mind) || other.def.rooted) continue
    const gap = Math.hypot(other.x - dying.x, other.z - dying.z) - other.def.radius
    if (gap > reach) continue
    soak(other.mind, BRINE.seconds)
    caught.push(other)
  }
  return caught
}
