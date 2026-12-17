import { READ_TIME } from './tally.ts'

/**
 * How long the death or win screen has been up, and whether a click answers it.
 *
 * The fire button is usually already down when the screen appears (an
 * automatic weapon held, or clicks 0.22 s apart), so a press only counts once
 * `READ_TIME` has passed, and the caller drops the flag on every press it
 * sees, early or not: an early one is never kept for later.
 */
export interface EndWait {
  seconds: number
}

export const createEndWait = (): EndWait => ({ seconds: 0 })

/** One tick of the screen; true when `fireDown` is a press that starts a new run. */
export function tickEndWait(wait: EndWait, dt: number, fireDown: boolean): boolean {
  wait.seconds += dt
  return fireDown && wait.seconds > READ_TIME
}
