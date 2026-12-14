/**
 * When a song's fight layer plays.
 *
 * The tune and the bass always sound. The drums and the chord voice join them
 * while something nearby is after the player, and the chord voice also fills
 * any bar the tune rests in: without it the intros are a bass on its own. Pure:
 * the player in `music.ts` only says where the bar lines fall.
 */

import { isAlive, isUnaware, type EnemyMind } from '../enemies/fsm.ts'
import { STEPS_PER_BAR } from './notation.ts'
import type { Song } from './song.ts'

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
 * Is anything alive, hunting the player and near?
 *
 * One that has only heard a shot, or lost the player and gone looking, is not.
 * Nearness matters because a hunter follows the last sighting from any
 * distance: without it, one left far behind would hold the fight music.
 */
export function threatNear(creatures: readonly Creature[], x: number, z: number): boolean {
  return creatures.some(
    (c) => isAlive(c.mind) && !isUnaware(c.mind) && Math.hypot(c.x - x, c.z - z) <= FIGHT_RADIUS,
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
    if (fight.quietBars >= HOLD_BARS) fight.joined = false
  }
  fight.seen = false
}

/** For a song starting from the top: nothing is left over but the latest reading. */
export function rewind(fight: Fight): void {
  fight.seen = false
  fight.joined = false
  fight.quietBars = 0
}

/** The bars of a song, counted from zero, in which no melody note starts. */
export function restingBars(song: Pick<Song, 'bars' | 'lead'>): Set<number> {
  const resting = new Set(Array.from({ length: song.bars }, (_, bar) => bar))
  // A written note cannot cross a bar line, so where it starts is where it is.
  for (const note of song.lead) resting.delete(Math.floor(note.step / STEPS_PER_BAR))
  return resting
}

/** Which of the fight layer's voices play in a bar. */
export const layerVoices = (fight: Fight, resting: boolean) => ({
  drums: fight.joined,
  chords: fight.joined || resting,
})
