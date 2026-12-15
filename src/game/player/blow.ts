import { addFade, tickFades, type Fade } from '../ui/faint.ts'
import { hitKick, type Feel } from '../weapons/feel.ts'

/**
 * What the player sees and feels when something costs them health: the red
 * fade from the attacker's side, the hurt portrait and the view kick.
 *
 * Pure, and the one place that starts all three, so an attack that is added
 * later cannot be heard without being seen. The sound stays with the caller.
 */

/** Seconds the hurt portrait shows after any hit that costs health. */
export const WINCE_SECONDS = 0.5

/** Where the blow came from, in grid units, and the health it cost. */
export interface Blow {
  amount: number
  x: number
  z: number
}

export interface Hurt {
  fades: Fade[]
  /** Seconds of the hurt portrait left. */
  wince: number
}

export function createHurt(): Hurt {
  return { fades: [], wince: 0 }
}

/** Everything a death, restart, tally or new level has to put away. */
export function clearHurt(hurt: Hurt): void {
  hurt.fades.length = 0
  hurt.wince = 0
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/**
 * World bearing of a point as seen from the player, in the sense of yaw: 0 is
 * the way the player faces at yaw 0 and it grows turning left. A point on the
 * player's own spot has none, and reads as 0.
 */
export function bearingTo(player: { x: number; z: number }, x: number, z: number): number {
  return Math.atan2(-(x - player.x), -(z - player.z))
}

/** A bearing against where the player faces: 0 ahead, positive to the right. */
export function relativeTo(yaw: number, bearing: number): number {
  return wrap(yaw - bearing)
}

/**
 * Show a hit that cost health. `still` is the player's preference for no
 * motion, which turns the kick off and leaves the fade, which does not move.
 */
export function strike(
  hurt: Hurt,
  feel: Feel,
  player: { x: number; z: number; yaw: number },
  blow: Blow,
  still: boolean,
): void {
  const bearing = bearingTo(player, blow.x, blow.z)
  addFade(hurt.fades, bearing, blow.amount)
  hurt.wince = WINCE_SECONDS
  if (!still) hitKick(feel, relativeTo(player.yaw, bearing), blow.amount)
}

export function tickHurt(hurt: Hurt, dt: number): void {
  tickFades(hurt.fades, dt)
  hurt.wince = Math.max(0, hurt.wince - dt)
}
