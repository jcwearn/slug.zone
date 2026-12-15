import { describe, expect, it } from 'vitest'
import { mulberry32 } from '../engine/math.ts'
import { cutHeight, goreCount } from './melee.ts'
import { parseLevel } from '../world/level.ts'
import e1m1 from '../world/levels/e1m1.ts'
import { ENEMIES } from '../enemies/definitions.ts'
import { PLAYER_RADIUS } from '../engine/collision.ts'
import { EYE_HEIGHT } from '../player/controller.ts'
import { HUD_HEIGHT } from '../ui/hud.ts'
import { RT_HEIGHT } from '../engine/renderer.ts'
import { Tracers } from './tracers.ts'

const hall = parseLevel({ ...e1m1, ambushes: [] })

/** Gore thrown when the salt saw cuts a creature. */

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

  it('starts where a level view sees it with a Grub at touching distance', () => {
    // The camera's vertical field is 75 degrees over the 200 picture rows, and
    // the status bar covers the bottom HUD_HEIGHT of them.
    const visibleBelowEye =
      Math.tan((75 / 2) * (Math.PI / 180)) * (1 - HUD_HEIGHT / (RT_HEIGHT / 2))
    const eye = hall.wallHeight * EYE_HEIGHT
    const touching = (ENEMIES.grub.radius + PLAYER_RADIUS) * hall.cellSize
    expect(eye - cutHeight(eye)).toBeLessThan(visibleBelowEye * touching)
  })

  it('throws red particles, in two shades, and only as many as asked for', () => {
    const tracers = new Tracers()
    tracers.emitGore(0, 1, 0, 0, 1, mulberry32(3), 8)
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
    tracers.emitGore(0, 1, 0, 0, 1, mulberry32(3), 1)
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
