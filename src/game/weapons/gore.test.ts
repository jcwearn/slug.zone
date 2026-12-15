import { describe, expect, it } from 'vitest'
import { mulberry32 } from '../engine/math.ts'
import { goreCount } from './melee.ts'
import { cutPoint, VIEW_BELOW_EYE } from './gore.ts'
import { parseLevel } from '../world/level.ts'
import e1m1 from '../world/levels/e1m1.ts'
import { ENEMIES } from '../enemies/definitions.ts'
import { PLAYER_RADIUS } from '../engine/collision.ts'
import { EYE_HEIGHT } from '../player/controller.ts'
import { Tracers } from './tracers.ts'

const hall = parseLevel({ ...e1m1, ambushes: [] })
const eyeY = hall.wallHeight * EYE_HEIGHT

/** The colour of each instance the pool is drawing, as red, green and blue in 0..1 (linear). */
function drawn(tracers: Tracers): number[][] {
  tracers.update(0.01)
  const m = tracers.mesh.instanceMatrix.array
  const c = tracers.mesh.instanceColor!.array
  const out: number[][] = []
  for (let i = 0; i < tracers.mesh.count; i++) {
    if (m[i * 16] !== 0) out.push([c[i * 3], c[i * 3 + 1], c[i * 3 + 2]])
  }
  return out
}

describe('gore from the salt saw', () => {
  it('sprays more for a kill than for a bite, and a bite more than plating', () => {
    expect(goreCount(true, false)).toBeGreaterThan(goreCount(false, false))
    expect(goreCount(false, false)).toBeGreaterThan(goreCount(false, true))
    expect(goreCount(false, true)).toBeGreaterThan(0)
  })

  // Standing at the player's feet, looking level, with the creature this many
  // cells from touching.
  for (const [type, def] of Object.entries(ENEMIES)) {
    for (const extra of [0, 0.5]) {
      it(`starts on a ${type} where it shows, ${extra} cells off touching`, () => {
        const player = { x: 10, z: 10 }
        const enemy = { x: 10, z: 10 - (def.radius + PLAYER_RADIUS + extra), def }
        const top = def.height * hall.wallHeight
        const at = cutPoint(player, enemy, hall.cellSize, eyeY, top)
        const horizontal = Math.hypot(
          at.x - player.x * hall.cellSize,
          at.z - player.z * hall.cellSize,
        )
        expect(eyeY - at.y).toBeLessThan(VIEW_BELOW_EYE * horizontal)
        expect(at.y).toBeLessThanOrEqual(top)
      })
    }
  }

  it('throws no piece through the camera, at touching distance or at half a cell', () => {
    for (const gap of [1.1, 1.9, 3]) {
      const tracers = new Tracers()
      // The camera is at z = gap, the spray starts at the origin, towards +z.
      tracers.emitGore(0, 1, 0, 0, 1, mulberry32(5), 20, gap)
      let nearest = Infinity
      for (let t = 0; t < 70; t++) {
        tracers.update(0.01)
        const m = tracers.mesh.instanceMatrix.array
        for (let i = 0; i < tracers.mesh.count; i++) {
          if (m[i * 16] !== 0)
            nearest = Math.min(nearest, Math.hypot(m[i * 16 + 12], m[i * 16 + 14] - gap))
        }
      }
      expect(nearest).toBeGreaterThan(0.1 * gap)
    }
  })

  it('throws red particles, in two shades, and only as many as asked for', () => {
    const tracers = new Tracers()
    tracers.emitGore(0, 1, 0, 0, 1, mulberry32(3), 8, 2)
    const alive = drawn(tracers)
    expect(alive).toHaveLength(8)
    for (const [r, g, b] of alive) {
      expect(r).toBeGreaterThan(g * 4)
      expect(r).toBeGreaterThan(b * 4)
    }
    expect(new Set(alive.map(([r]) => r.toFixed(4))).size).toBe(2)
  })

  it('falls: a particle is lower late in its flight than at its highest', () => {
    const tracers = new Tracers()
    tracers.emitGore(0, 1, 0, 0, 1, mulberry32(3), 1, 2)
    let peak = -Infinity
    for (let i = 0; i < 45; i++) {
      tracers.update(0.01)
      peak = Math.max(peak, tracers.mesh.instanceMatrix.array[13])
    }
    // Launched upward at 1.5 to 5 a second, pulled down at 16: its peak is
    // reached by 0.31 s, and it lives at least 0.49 s.
    expect(tracers.mesh.instanceMatrix.array[13]).toBeLessThan(peak - 0.01)
  })
})
