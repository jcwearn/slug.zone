import type * as THREE from 'three'
import { fittingGeometries, flushGeometries } from './decor.ts'
import { ceilingParts, frameGeometries } from './fittings.ts'
import { LOOKS } from './levels/looks.ts'

/** Each level's boss, who keeps to her nest: the room `nestCells` in `decor.ts` hangs nothing caged in. */
export const NESTED: ReadonlySet<string> = new Set(LOOKS.flatMap((look) => look.boss ?? []))

const bottom = (geometry: THREE.BufferGeometry) => {
  geometry.computeBoundingBox()
  return geometry.boundingBox!.min.y
}

/**
 * The lowest point of anything hung from a ceiling `room` tall over where creature `id` can stand,
 * measured on the geometry the game draws, for the tests that hold creatures under it. Over a
 * boss's nest that is a flush lamp; anywhere else it is the lowest of a caged lamp, every level's
 * ceiling fittings, which hang from y 0, and a doorway's lintel.
 */
export function lowestHung(id: string, room: number, cell: number): number {
  if (NESTED.has(id)) return Math.min(...Object.values(flushGeometries(room)).map(bottom))
  return Math.min(
    ...Object.values(fittingGeometries(room)).map(bottom),
    ...LOOKS.flatMap((look) => ceilingParts(look.id, cell)).map((p) => room + bottom(p.geometry)),
    bottom(frameGeometries(cell, room).head),
  )
}
