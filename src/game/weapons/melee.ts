import { hasLineOfSight } from '../engine/collision.ts'
import { angleDelta } from '../engine/math.ts'
import type { Level } from '../world/level.ts'
import { armourScale, hitEnemy, targetable, type Enemy } from '../enemies/enemy.ts'
import { ignite, isAlive, stun } from '../enemies/fsm.ts'
import { GRAVITY, type Globs } from '../enemies/projectiles.ts'
import { definition, perkFired, type Arsenal } from './arsenal.ts'
import type { Melee, WeaponDef } from './types.ts'

/**
 * What a weapon that cuts does, for the game, the bot and the duels alike.
 *
 * Pure of drawing and sound: it lands the hits through `hitEnemy` and returns
 * what it touched, which the caller turns into chips and noise.
 */

/** Where the player stands and faces, in grid units and radians. */
export interface Cutter {
  x: number
  z: number
  yaw: number
}

export interface Cut {
  enemy: Enemy
  /** Dealt a killing blow with this bite. */
  killed: boolean
  /** Plating the bite could not get through, so a ricochet rather than a cut. */
  turned: boolean
}

/**
 * Plating the saw does NOT ignore. Her shell is what makes the Matriarch a
 * fight: with it ignored a saw kills her in 8.5 seconds, with it kept in 28.
 */
const KEEPS_PLATING = new Set(['matriarch'])

/** Whether this bite goes through whatever plating the creature wears. */
export const cutsThrough = (melee: Melee, enemy: Enemy) =>
  melee.through && !KEEPS_PLATING.has(enemy.def.id)

/** Gap in cells between the player and the edge of a body. */
export const gapTo = (from: { x: number; z: number }, enemy: Enemy) =>
  Math.hypot(enemy.x - from.x, enemy.z - from.z) - enemy.def.radius

/**
 * The creatures a bite reaches, nearest first.
 *
 * The arc is widened by the angle the body itself fills, so a creature the
 * crosshair is on the edge of is still cut, and a clear line is needed so a
 * wall between is not cut through. Height is ignored: a bite is at arm's length
 * and a Grub is knee-high.
 */
export function reached(level: Level, from: Cutter, enemies: Enemy[], melee: Melee): Enemy[] {
  return targetable(enemies)
    .filter((enemy) => {
      const distance = Math.hypot(enemy.x - from.x, enemy.z - from.z)
      if (distance - enemy.def.radius > melee.reach) return false
      const bearing = Math.atan2(-(enemy.x - from.x), -(enemy.z - from.z))
      const off = Math.abs(angleDelta(from.yaw, bearing))
      if (off > melee.arc + Math.atan2(enemy.def.radius, distance)) return false
      return hasLineOfSight(level, from.x, from.z, enemy.x, enemy.z)
    })
    .sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z))
}

/** One bite or swing: every hit lands through `hitEnemy`. */
export function cut(
  def: WeaponDef,
  level: Level,
  from: Cutter,
  enemies: Enemy[],
  rng: () => number,
): Cut[] {
  const melee = def.melee
  if (!melee) return []
  const touched = reached(level, from, enemies, melee)
  return (melee.sweep ? touched : touched.slice(0, 1)).map((enemy) => {
    const through = cutsThrough(melee, enemy)
    const shield = through ? 1 : armourScale(enemy, from.x, from.z)
    hitEnemy(enemy, def.damage * shield, def.knockback, from.x, from.z, rng, {
      through,
      // Chips instead of the white flash: see the saw's `flash` in definitions.ts.
      flash: false,
    })
    // What the saw's chilli oil is on keeps burning after the blade has gone.
    if (def.mods.chilli > 0) ignite(enemy.mind, def.mods.chilli)
    return { enemy, killed: !isAlive(enemy.mind), turned: shield < 1 }
  })
}

/** Gore thrown by one bite: a small spray, a token one through plating, a burst on the kill. */
export function goreCount(killed: boolean, turned: boolean): number {
  if (killed) return 20
  return turned ? 2 : 8
}

/** Seconds between two pulls of the cord, and the half-angle it finds a creature in. */
export const CORD_REST = 4
const CORD_ARC = 0.3
/** Cells short of a body's edge the pull ends, inside the blade's reach. */
const CORD_STOP = 0.45
export const CORD_SECONDS = 0.18
/** Cells round the landing in which creatures are stunned, and for how long. */
const CORD_STUN = 1.4
const STUNNED = 0.9

/**
 * Pull cord: the creature the first pull would drag the player to, with how far
 * and which way, or null. One already in reach needs no dragging to.
 */
export function cordPull(
  def: WeaponDef,
  level: Level,
  from: Cutter,
  enemies: Enemy[],
): { enemy: Enemy; x: number; z: number } | null {
  if (!def.melee || def.mods.cord <= 0) return null
  const [enemy] = reached(level, from, enemies, {
    ...def.melee,
    reach: def.mods.cord,
    arc: CORD_ARC,
  })
  if (!enemy) return null
  const gap = gapTo(from, enemy)
  if (gap <= def.melee.reach * 0.6) return null
  const away = Math.hypot(enemy.x - from.x, enemy.z - from.z)
  const far = gap - CORD_STOP
  return { enemy, x: ((enemy.x - from.x) / away) * far, z: ((enemy.z - from.z) / away) * far }
}

/** The trigger is down this tick: pull the cord if it can be pulled. Returns the throw for the player. */
export function pullCord(
  arsenal: Arsenal,
  level: Level,
  from: Cutter,
  enemies: Enemy[],
): { x: number; z: number; time: number } | null {
  const def = definition(arsenal)
  if (def.mods.cord <= 0 || arsenal.spin > 0 || arsenal.cordRest > 0 || arsenal.phase !== 'ready')
    return null
  const pull = cordPull(def, level, from, enemies)
  if (!pull) return null
  arsenal.cordRest = CORD_REST
  perkFired(arsenal, 'pullcord')
  // Landing on them is what makes going in worth it: the first second is the player's.
  const at = { x: from.x + pull.x, z: from.z + pull.z }
  for (const enemy of targetable(enemies)) {
    if (
      enemy.def.rooted ||
      Math.hypot(enemy.x - at.x, enemy.z - at.z) - enemy.def.radius > CORD_STUN
    )
      continue
    if (hasLineOfSight(level, at.x, at.z, enemy.x, enemy.z)) stun(enemy.mind, enemy.def, STUNNED)
  }
  return { x: pull.x, z: pull.z, time: CORD_SECONDS }
}

/** Cells off and half-angle in which a running saw meets spit, and how it goes back. */
const GUARD_REACH = 1.4
const GUARD_ARC = 1
const RETURN_SPEED = 12
const RETURN_TIMES = 4

/** Splash guard: throw back the spit a running saw meets. Returns how many. */
export function turnSpit(
  arsenal: Arsenal,
  from: Cutter,
  globs: Globs,
  enemies: Enemy[],
  roomHeight: number,
): number {
  const def = definition(arsenal)
  if (!def.mods.guard || !def.melee || arsenal.spin < def.spinUp) return 0
  let turned = 0
  for (const glob of globs.items) {
    if (!glob.active || glob.returned) continue
    const dx = glob.x - from.x
    const dz = glob.z - from.z
    if (Math.hypot(dx, dz) > GUARD_REACH || dx * glob.vx + dz * glob.vz >= 0) continue
    const bearing = Math.atan2(-dx, -dz)
    if (Math.abs(angleDelta(from.yaw, bearing)) > GUARD_ARC) continue
    // Back at whoever is nearest the line it came in on.
    const home = Math.atan2(glob.vx, glob.vz)
    const at = targetable(enemies)
      .map((e) => ({
        e,
        off: Math.abs(angleDelta(home, Math.atan2(-(e.x - from.x), -(e.z - from.z)))),
      }))
      .filter(({ off }) => off < 0.7)
      .sort((a, b) => a.off - b.off)[0]?.e
    const toX = at ? at.x - glob.x : -glob.vx
    const toZ = at ? at.z - glob.z : -glob.vz
    const far = Math.hypot(toX, toZ) || 1
    const time = far / RETURN_SPEED
    glob.vx = (toX / far) * RETURN_SPEED
    glob.vz = (toZ / far) * RETURN_SPEED
    const height = at ? at.def.height * roomHeight * 0.5 : glob.worldY
    glob.vWorldY = (height - glob.worldY) / time + 0.5 * GRAVITY * time
    glob.damage *= RETURN_TIMES
    glob.age = 0
    glob.life = 2
    glob.returned = true
    turned++
  }
  if (turned > 0) perkFired(arsenal, 'guard')
  return turned
}

/** Spit on its way back lands on whatever it meets. */
export function landReturned(globs: Globs, enemies: Enemy[], rng: () => number): Enemy[] {
  const struck: Enemy[] = []
  for (const glob of globs.items) {
    if (!glob.active || !glob.returned) continue
    const enemy = targetable(enemies).find(
      (e) => Math.hypot(e.x - glob.x, e.z - glob.z) <= e.def.radius + glob.radius + 0.1,
    )
    if (!enemy) continue
    glob.active = false
    hitEnemy(
      enemy,
      glob.damage * armourScale(enemy, glob.x, glob.z),
      0.002,
      glob.x - glob.vx,
      glob.z - glob.vz,
      rng,
    )
    struck.push(enemy)
  }
  return struck
}
