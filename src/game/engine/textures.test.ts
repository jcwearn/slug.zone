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
 * SLZ-48, the approved plan: a secret wall gives itself away up close, painted
 * from its own wall kind with dark seams at both edges and courses out of line.
 */
describe('secret leaf', () => {
  /** Every wall a shipped secret hides in: each level's theme over brick. */
  const walls = ['brick', 'greybrick', 'tile', 'coldbrick', 'nest']
  const inPalette = new Set(PALETTE)
  const column = (texels: number[], x: number) => texels.filter((_, i) => i % 64 === x)

  it.each(walls)('over %s is palette colours with a dark seam down each edge', (wall) => {
    const leaf = paint(SECRET + wall)

    expect(leaf.filter((c) => !inPalette.has(c))).toEqual([])
    for (const x of [0, 63]) expect(new Set(column(leaf, x))).toEqual(new Set([RAMPS.murk[0]]))
    // Still that wall, and not one flat panel.
    const own = new Set(paint(wall))
    expect(leaf.filter((c) => own.has(c)).length).toBeGreaterThan(leaf.length * 0.8)
  })

  it('lays no mortar course level with the brick wall beside it', () => {
    const mortar = new Set<number>(RAMPS.stone)
    const courses = (texels: number[]) =>
      Array.from({ length: 64 }, (_, y) => y).filter(
        (y) => texels.slice(y * 64, (y + 1) * 64).filter((c) => mortar.has(c)).length > 40,
      )
    const beside = courses(paint('brick'))
    const leaf = courses(paint(`${SECRET}brick`))

    expect(leaf.length).toBeGreaterThan(5)
    expect(leaf.filter((y) => beside.includes(y))).toEqual([])
  })
})
