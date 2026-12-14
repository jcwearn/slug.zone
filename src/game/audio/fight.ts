/**
 * When a song's fight layer plays.
 *
 * The tune and the bass always sound. The drums and the chord voice join them
 * while something nearby is after the player. Pure: the player in `music.ts`
 * only says where the bar lines fall.
 */

import { isAlive, type EnemyMind } from '../enemies/fsm.ts'

/** Cells. Past every creature's reach, so the drums arrive before the first blow. */
export const FIGHT_RADIUS = 10

/** Whole bars without a threat before the layer leaves. */
export const HOLD_BARS = 4

interface Creature {
  mind: EnemyMind
  x: number
  z: number
}

/**
 * Is anything alive, provoked and near the player?
 *
 * Nearness matters because `provoked` never resets: without it, one creature
 * left behind would hold the fight music for the rest of the level.
 */
export function threatNear(creatures: readonly Creature[], x: number, z: number): boolean {
  return creatures.some(
    (c) => c.mind.provoked && isAlive(c.mind) && Math.hypot(c.x - x, c.z - z) <= FIGHT_RADIUS,
  )
}

export interface Fight {
  /** The latest reading of the game. */
  threatened: boolean
  /** A threat showed since the last bar line, even if it has gone again. */
  seen: boolean
  /** Whether the fight layer is playing. Changes only on a bar line. */
  joined: boolean
  quietBars: number
}

export const createFight = (): Fight => ({
  threatened: false,
  seen: false,
  joined: false,
  quietBars: 0,
})

export function sense(fight: Fight, threatened: boolean): void {
  fight.threatened = threatened
  if (threatened) fight.seen = true
}

/** Decide the layer for the bar that is starting. */
export function barLine(fight: Fight): void {
  if (fight.seen || fight.threatened) {
    fight.joined = true
    fight.quietBars = 0
  } else if (fight.joined) {
    // The bar the last threat showed in was cleared by the branch above, so
    // this counts only bars that were quiet from start to finish.
    fight.quietBars++
    if (fight.quietBars > HOLD_BARS) fight.joined = false
  }
  fight.seen = false
}

/** For a song starting from the top: nothing is left over but the latest reading. */
export function rewind(fight: Fight): void {
  fight.seen = false
  fight.joined = false
  fight.quietBars = 0
}
