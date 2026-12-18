import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { generateLevel } from '../rooms/generate.ts'
import { createRooms } from '../rooms/rooms.ts'
import { ChestViews, LID_SECONDS } from '../rooms/views.ts'
import { CRATE_SPAN } from './crates.ts'
import { parseLevel } from './level.ts'
import type { Spot } from './types.ts'

// Asked for: creatures walked through crates instead of bumping into them or going round. What
// they bump into is the crate as it is drawn, so the floor it takes is measured from the drawing.

/** The farthest any drawn point of any crate of `level` lies from its middle, across the floor, in world units. */
function reach(level: ReturnType<typeof parseLevel>, side: Spot | null): number {
  const rooms = createRooms(level)!
  const chests = new ChestViews(level)
  for (const room of level.plan!.rooms) {
    if (!room.chest) continue
    rooms.state[room.id] = 'cleared'
    if (side) chests.open(room.id, side, 0)
  }
  // The lid all the way back.
  chests.sync(rooms, LID_SECONDS)
  let farthest = 0
  const point = new THREE.Vector3()
  for (const room of level.plan!.rooms) {
    if (!room.chest) continue
    const crate = chests.groupOf(room.id)!
    crate.updateMatrixWorld(true)
    crate.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !o.visible) return
      const at = o.geometry.getAttribute('position')
      for (let i = 0; i < at.count; i++) {
        point.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld)
        const across = Math.hypot(point.x - crate.position.x, point.z - crate.position.z)
        farthest = Math.max(farthest, across)
      }
    })
  }
  chests.dispose()
  return farthest
}

describe('the floor a crate takes', () => {
  const level = parseLevel(generateLevel(0, 7).source)
  // Opened from each of four sides, which is its front and its back whichever way it stands.
  const sides: (Spot | null)[] = [
    null,
    { x: 1, z: 0 },
    { x: -1, z: 0 },
    { x: 0, z: 1 },
    { x: 0, z: -1 },
  ]

  it('holds everything drawn of the crate, shut or opened from any side', () => {
    for (const side of sides)
      expect(
        reach(level, side),
        side ? `opened from ${side.x},${side.z}` : 'shut',
      ).toBeLessThanOrEqual(CRATE_SPAN)
  })

  it('is no wider than the crate, so a creature stops at it rather than short of it', () => {
    const widest = Math.max(...sides.map((side) => reach(level, side)))
    expect(CRATE_SPAN - widest).toBeLessThan(0.02)
  })
})
