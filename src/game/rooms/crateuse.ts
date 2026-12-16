import { TAP_SECONDS, TRADE_SECONDS } from './rooms.ts'

/**
 * One press of E at an open crate: a tap takes what is in it, a longer hold
 * fills a bar and gives it up for health, and letting go in between does
 * nothing. The game reads the key every frame and asks this what it came to.
 */

export interface UseHold {
  /** Whether the key was down on the last frame. */
  down: boolean
  /** The press began at an open crate in reach, so it belongs to the crate. */
  live: boolean
  /** Seconds the live press has been held. */
  held: number
}

export const newHold = (): UseHold => ({ down: false, live: false, held: 0 })

export type Use = 'none' | 'take' | 'trade'

/**
 * Advance a press by one frame. `near` is whether an open crate that holds
 * something is in reach and in view; `trade` whether giving it up would pay.
 *
 * A press belongs to the crate only if it began there: a key already down on
 * arrival, or the very press that lifted the lid, is neither a tap nor a hold.
 */
export function stepHold(
  hold: UseHold,
  dt: number,
  down: boolean,
  near: boolean,
  trade: boolean,
): Use {
  let out: Use = 'none'
  if (down && !hold.down) {
    hold.live = near
    hold.held = 0
  }
  if (hold.live && !near) hold.live = false
  if (down && hold.live) {
    hold.held += dt
    if (trade && hold.held >= TRADE_SECONDS) {
      out = 'trade'
      hold.live = false
    }
  } else if (!down && hold.down && hold.live) {
    if (hold.held < TAP_SECONDS) out = 'take'
    hold.live = false
  }
  hold.down = down
  return out
}

/** How full the bar is: nothing until the press is past a tap, then up to the moment it pays. */
export function barFill(hold: UseHold): number {
  if (!hold.live || hold.held < TAP_SECONDS) return 0
  return Math.min(1, (hold.held - TAP_SECONDS) / (TRADE_SECONDS - TAP_SECONDS))
}
