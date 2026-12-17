import { describe, expect, it } from 'vitest'
import { paint, SECRET, TEXTURE_KEYS } from './textures.ts'
import { PALETTE, RAMPS } from '../data/palette.ts'

/**
 * SLZ-5, the approved art plan: the painters write only palette entries, at
 * 64x64, the same on every machine.
 */
describe('painted textures', () => {
  const inPalette = new Set(PALETTE)

  it.each(TEXTURE_KEYS)('%s is 64x64 of palette colours', (key) => {
    const texels = paint(key)
    expect(texels).toHaveLength(64 * 64)
    expect(texels.filter((c) => !inPalette.has(c))).toEqual([])
  })

  it('paints the same texture every time', () => {
    for (const key of TEXTURE_KEYS) expect(paint(key), key).toEqual(paint(key))
  })
})

/**
 * Bricks are brown. The bug: the shade was added to a packed 0xRRGGBB number,
 * so it carried between channels and painted violet, cyan and lime bricks.
 */
describe('brick texture', () => {
  it('is brown brick in stone mortar with moss, and no other hue', () => {
    const brown = new Set<number>(RAMPS.brick)
    const trim = new Set<number>([...RAMPS.stone, ...RAMPS.moss])
    const texels = paint('brick')

    expect(texels.filter((c) => !brown.has(c) && !trim.has(c))).toEqual([])
    expect(texels.filter((c) => brown.has(c)).length).toBeGreaterThan(texels.length / 2)
  })
})

/**
 * SLZ-93, the approved plan: a hidden wall's bricks sit slightly out of line with the wall beside
 * it, a little less on the tile, whose green band makes the same slip far easier to see.
 */
describe('a hidden wall leaf', () => {
  const SIZE = 64
  /** Columns clear of the dark seams down the edges, and rows clear of the scuffs at knee to shoulder. */
  const columns = Array.from({ length: 40 }, (_, i) => 12 + i)
  const rows = Array.from({ length: 30 }, (_, i) => 10 + i).filter((y) => y < 32)

  /** How many rows down the leaf's texels sit from the wall's, the first slip that matches. */
  function slipOf(key: string): number | null {
    const wall = paint(key)
    const leaf = paint(SECRET + key)
    for (const slip of [0, 1, 2, 3, 4]) {
      if (
        rows.every((y) => columns.every((x) => leaf[y * SIZE + x] === wall[(y - slip) * SIZE + x]))
      )
        return slip
    }
    return null
  }

  it('sits three rows down from a brick wall and two from a tile one', () => {
    expect(slipOf('brick')).toBe(3)
    expect(slipOf('tile')).toBe(2)
  })

  it('has a dark seam down each edge, which the wall beside it does not', () => {
    const murk = new Set<number>(RAMPS.murk)
    for (const key of ['brick', 'tile']) {
      const leaf = paint(SECRET + key)
      const wall = paint(key)
      for (const y of [5, 20, 50]) {
        expect(murk.has(leaf[y * SIZE]), `${key} left at row ${y}`).toBe(true)
        expect(murk.has(leaf[y * SIZE + SIZE - 1]), `${key} right at row ${y}`).toBe(true)
        expect(murk.has(wall[y * SIZE]) && murk.has(wall[y * SIZE + SIZE - 1])).toBe(false)
      }
    }
  })
})
