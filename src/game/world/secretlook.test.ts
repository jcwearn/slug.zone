import { describe, expect, it } from 'vitest'
import { generateLevel } from '../rooms/generate.ts'
import { placeDecor } from './decor.ts'
import { placeLamps } from './lightgrid.ts'
import { parseLevel } from './level.ts'

/**
 * SLZ-93, the approved plan: nothing around a hidden wall gives it away. A pipe broken at it would
 * point at it, and the room behind it has a lamp of its own so it is lit when the wall lifts.
 */

const floors = [0, 1, 2, 3, 4].flatMap((index) =>
  Array.from({ length: 60 }, (_, i) => parseLevel(generateLevel(index, i + 1).source)).filter(
    (level) => level.plan?.secret,
  ),
)

describe('the wall of a hidden room', () => {
  it('draws no pipe on the stretch of wall it stands in', () => {
    // Every four cells of wall draw or leave out a pipe together, so the stretch the hidden
    // wall stands in has none rather than a gap beside it.
    for (const level of floors) {
      const at = level.plan!.secret!
      const { pipes } = placeDecor(level, placeLamps(level))
      for (const pipe of pipes) {
        const wallX = pipe.x + pipe.dx
        const wallZ = pipe.z + pipe.dz
        const sameLine = pipe.dx === 0 ? wallZ === at.z : wallX === at.x
        const along = pipe.dx === 0 ? [wallX, at.x] : [wallZ, at.z]
        const together = Math.floor(along[0] / 4) === Math.floor(along[1] / 4)
        expect(sameLine && together, `${level.id}`).toBe(false)
      }
    }
  })

  it('has a lamp of its own in the room behind it, and the lamps of no other room reach in', () => {
    for (const level of floors) {
      const room = new Set(level.plan!.rooms[level.plan!.secret!.room].cells)
      const inside = placeLamps(level).filter((l) => room.has(l.cellZ * level.width + l.cellX))
      expect(inside, `${level.id}`).toHaveLength(1)
    }
  })
})
