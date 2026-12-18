import type { RoomEvent } from '../rooms/rooms.ts'
import { GATE_TIME } from '../world/doors.ts'

/**
 * Which sounds a room's events ask for, and when. Pure, so the order of
 * sounds can be tested without an audio context; `main.ts` plays them.
 *
 * `after` is seconds from now, on the audio clock.
 */
export type RoomSound =
  /** The bars falling, landing at GATE_TIME. */
  | { kind: 'drop' }
  /** The bars rising, seating at OPEN_TIME. */
  | { kind: 'lift' }
  /** The door grinding up. */
  | { kind: 'grind'; after: number }
  /** The fanfare, after the last creature's cry. */
  | { kind: 'tune'; after: number }
  /** The secret's arpeggio, which finding the way out has always had. */
  | { kind: 'secret' }

/** The tune waits this long so it misses the last creature's death cry. */
export const TUNE_AFTER = 0.4

/** The music is dipped for the tune: from 0.35 s to 1.35 s after the clear, returning over 0.5 s. */
export const DIP = { share: 0.3, after: 0.35, hold: 1, back: 0.5 } as const

export interface RoomMoment {
  /** The player has just opened a door by using it. */
  pressed?: boolean
  /** The way out unsealed in this same tick. */
  wayOut?: boolean
}

/**
 * Stepping into a room: the bars drop and the grind begins when the door
 * moves, GATE_TIME later. A door that locks nothing grinds at once.
 * A clear: the bars lift and the tune plays, with no grind, because the door
 * of a cleared room stays up. When the way out opens in the same tick the
 * bars are left out: the tune and the seal's grind are the whole of it.
 */
export function roomSounds(events: readonly RoomEvent[], moment: RoomMoment = {}): RoomSound[] {
  const out: RoomSound[] = []
  const locked = events.some((e) => e.kind === 'lock')
  const cleared = events.some((e) => e.kind === 'clear')
  if (locked) out.push({ kind: 'drop' })
  if (moment.pressed) out.push({ kind: 'grind', after: locked ? GATE_TIME : 0 })
  if (cleared) {
    if (!moment.wayOut) out.push({ kind: 'lift' })
    out.push({ kind: 'tune', after: TUNE_AFTER })
  }
  if (moment.wayOut) {
    out.push({ kind: 'grind', after: 0 })
    if (!cleared) out.push({ kind: 'secret' })
  }
  return out
}
