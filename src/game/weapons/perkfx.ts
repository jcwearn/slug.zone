import { ignite, isAlive, shrivelled, soak, BRINE } from '../enemies/fsm.ts'
import type { Enemy } from '../enemies/enemy.ts'
import { ITEMS } from '../pickups/definitions.ts'
import type { Pickup } from '../pickups/pickups.ts'
import type { PlayerHealth } from '../player/health.ts'
import { ammoWanted } from '../rooms/rooms.ts'
import { addAmmo, perkFired, type Arsenal } from './arsenal.ts'
import type { WeaponDef } from './types.ts'

/**
 * What a kill does for the perks that care, for the game and the scripted
 * players alike. Pure of drawing and sound: it changes the arsenal and says
 * what it dropped, and the caller shows the rest.
 */

/** Health a creature starts with to count for Free crank: anything bigger than a Grub. */
const BIG = 50

/**
 * A creature `def` just killed: Free crank makes the weapon ready at once and
 * gives the shell back. Not for a Grub, or a pack of them would be the Grinder's and not the
 * Sprinkler's.
 */
export function chainFor(def: WeaponDef, arsenal: Arsenal, dead: Enemy): boolean {
  if (!def.mods.chain || def.ammo === null || dead.def.hp < BIG) return false
  addAmmo(arsenal, def.ammo, def.ammoPerShot)
  if (arsenal.current === def.id) arsenal.cooldown = 0
  perkFired(arsenal, 'freecrank')
  return true
}

/** Cells between two bodies at which a burning one lights the other. */
const CATCH = 0.35

/** Chilli oil: what is burning lights whatever it touches, once for each creature. */
export function spreadFire(seconds: number, enemies: Enemy[]): Enemy[] {
  const caught: Enemy[] = []
  if (seconds <= 0) return caught
  for (const lit of enemies) {
    // A body that died burning keeps its burn, which the char look reads: it lights nothing.
    if (lit.mind.burn <= 0 || !isAlive(lit.mind)) continue
    for (const other of enemies) {
      if (other === lit || !isAlive(other.mind) || other.mind.burn > 0 || other.mind.scorched)
        continue
      if (other.def.rooted) continue
      const gap = Math.hypot(other.x - lit.x, other.z - lit.z) - other.def.radius - lit.def.radius
      if (gap > CATCH) continue
      other.mind.scorched = true
      ignite(other.mind, seconds)
      caught.push(other)
    }
  }
  return caught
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
    soak(other.mind, BRINE.seconds, dying.mind.pickle)
    caught.push(other)
  }
  return caught
}
