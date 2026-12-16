import { describe, expect, it } from 'vitest'
import { PIECES, PLACE_H, PLACE_W } from './pieces.ts'

/**
 * The generator's board is built from these, so a drawing of the wrong size
 * would shear every floor it appears on, and one cut in two would strand floor
 * on every floor it appears on. The captain asked for a build of at least
 * thirty hand-drawn pieces.
 */
const sizes: Record<string, [number, number]> = {
  '1x1': [PLACE_W, PLACE_H],
  '2x1': [PLACE_W * 2 + 1, PLACE_H],
  '1x2': [PLACE_W, PLACE_H * 2 + 1],
  '2x2': [PLACE_W * 2 + 1, PLACE_H * 2 + 1],
}

const all = Object.entries(PIECES).flatMap(([kind, list]) => list.map((piece) => ({ kind, piece })))

describe('room pieces', () => {
  it('there are at least thirty', () => {
    expect(all.length).toBeGreaterThanOrEqual(30)
  })

  it('names are unique', () => {
    const names = all.map(({ kind, piece }) => `${kind}:${piece.name}`)
    expect(new Set(names).size).toBe(names.length)
  })

  it.each(all.map((a) => [`${a.kind} ${a.piece.name}`, a] as const))(
    '%s is drawn to size',
    (_, a) => {
      const [w, h] = sizes[a.kind]
      expect(a.piece.rows).toHaveLength(h)
      for (const row of a.piece.rows) {
        expect(row).toHaveLength(w)
        expect(row).toMatch(/^[.#%]+$/)
      }
    },
  )

  it.each(all.map((a) => [`${a.kind} ${a.piece.name}`, a] as const))(
    '%s is one piece of floor with a doorable edge',
    (_, a) => {
      const rows = a.piece.rows
      const h = rows.length
      const w = rows[0].length
      const floor = (x: number, z: number) => rows[z]?.[x] === '.'
      let start = -1
      let total = 0
      for (let z = 0; z < h; z++)
        for (let x = 0; x < w; x++)
          if (floor(x, z)) {
            total++
            if (start < 0) start = z * w + x
          }
      const seen = new Set([start])
      const queue = [start]
      for (let head = 0; head < queue.length; head++) {
        const x = queue[head] % w
        const z = Math.floor(queue[head] / w)
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const n = (z + dz) * w + x + dx
          if (floor(x + dx, z + dz) && !seen.has(n)) {
            seen.add(n)
            queue.push(n)
          }
        }
      }
      expect(seen.size).toBe(total)
      // Doors are cut where a floor cell lies against the outer wall on each side.
      for (const edge of [
        rows[0],
        rows[h - 1],
        rows.map((r) => r[0]).join(''),
        rows.map((r) => r[w - 1]).join(''),
      ]) {
        expect(edge).toContain('.')
      }
    },
  )
})
