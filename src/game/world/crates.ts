import type { Disc } from '../engine/collision.ts'
import type { FloorPlan } from './types.ts'

/**
 * How far a crate reaches from its middle, in world units: to the far corner of the cage round its
 * lamp, which stands out past the box, its grate and its lid opened to either side. One circle
 * round all of it, so a body is kept off the lamp at the front corner and off the lid wherever it
 * lies. `rooms/views.ts` draws the crate and `crates.test.ts` measures that drawing against this.
 */
export const CRATE_SPAN = 1.91

/** The floor each crate of a level takes, in cells. Creatures walk round it; the player does not. */
export function cratesOf(plan: FloorPlan | null, cellSize: number): Disc[] {
  return (plan?.rooms ?? []).flatMap((room) =>
    room.chest
      ? [{ x: room.chest.x + 0.5, z: room.chest.z + 0.5, radius: CRATE_SPAN / cellSize }]
      : [],
  )
}
