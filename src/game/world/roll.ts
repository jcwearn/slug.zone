import { mulberry32 } from '../engine/math.ts'
import type { Level } from './level.ts'
import type { EntitySpec, Spot } from './types.ts'

/** Two creatures this near would be standing inside each other. */
const TAKEN = 0.6

/**
 * Where everything stands this attempt: each creature with more than one post
 * takes one of them, by the seed. The same seed gives the same layout.
 */
export function rollEntities(level: Level, seed: number): EntitySpec[] {
  const rng = mulberry32(seed)
  const taken: Spot[] = []
  return level.entities.map((entity) => {
    if (entity.type === 'pickup') return entity
    const { or, ...rest } = entity
    const spots: NonNullable<EntitySpec['or']> = [rest, ...(or ?? [])]
    const open = spots.filter((s) => taken.every((t) => Math.hypot(s.x - t.x, s.z - t.z) > TAKEN))
    const from = open.length > 0 ? open : spots
    const spot = from[Math.floor(rng() * from.length)]
    taken.push(spot)
    return { ...rest, x: spot.x, z: spot.z, angle: spot.angle }
  })
}
