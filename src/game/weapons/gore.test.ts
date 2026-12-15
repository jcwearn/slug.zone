import { describe, expect, it } from 'vitest'
import { mulberry32 } from '../engine/math.ts'
import { goreCount } from './melee.ts'
import { Tracers } from './tracers.ts'

/**
 * Captain's ask: "add some type of gore effect when you are hitting enemies
 * with it" (the salt saw).
 */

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
  it('sprays more for a kill than for a bite, and little through plating', () => {
    expect(goreCount(false, false)).toBe(8)
    expect(goreCount(false, true)).toBe(2)
    expect(goreCount(true, false)).toBe(32)
    expect(goreCount(true, true)).toBe(32)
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

  it('throws nothing when asked for none', () => {
    const tracers = new Tracers()
    tracers.emitGore(0, 1, 0, 0, 1, mulberry32(3), 0)
    expect(drawn(tracers)).toEqual([])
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
