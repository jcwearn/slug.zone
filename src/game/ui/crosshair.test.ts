import { describe, expect, it } from 'vitest'
import { CROSSHAIR_SIZE, crosshairPixels } from './crosshair.ts'

/** The task's words: 13 pixels wide, one-pixel ticks, no tick fatter than its twin. */

const px = crosshairPixels()
const at = (x: number, y: number) =>
  Array.from(px.slice((y * CROSSHAIR_SIZE + x) * 4, (y * CROSSHAIR_SIZE + x) * 4 + 4))
const lime = (x: number, y: number) => {
  const [r, g, b, a] = at(x, y)
  return a === 255 && g > r && g > b
}

describe('crosshair pixels', () => {
  it('is 13 pixels across and uses all of them', () => {
    expect(CROSSHAIR_SIZE).toBe(13)
    const columns = new Set<number>()
    for (let y = 0; y < 13; y++) for (let x = 0; x < 13; x++) if (at(x, y)[3] > 0) columns.add(x)
    expect([...columns].sort((a, b) => a - b)).toEqual(Array.from({ length: 13 }, (_, i) => i))
  })

  it('draws four ticks of three lime pixels, each one pixel thick', () => {
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      for (let i = 3; i <= 5; i++) {
        expect(lime(6 + dx * i, 6 + dy * i)).toBe(true)
        // Across the tick, either side, is the outline and never more lime.
        expect(lime(6 + dx * i + dy, 6 + dy * i + dx)).toBe(false)
        expect(lime(6 + dx * i - dy, 6 + dy * i - dx)).toBe(false)
      }
    }
  })

  it('looks the same turned or mirrored, so no tick is fatter than its twin', () => {
    for (let y = 0; y < 13; y++)
      for (let x = 0; x < 13; x++) {
        expect(at(12 - x, y)).toEqual(at(x, y))
        expect(at(x, 12 - y)).toEqual(at(x, y))
        expect(at(y, x)).toEqual(at(x, y))
      }
  })

  it('outlines the ticks in dark so they read on a pale wall', () => {
    const [r, g, b, a] = at(4, 5)
    expect(Math.max(r, g, b)).toBeLessThan(40)
    expect(a).toBeGreaterThan(200)
  })
})
