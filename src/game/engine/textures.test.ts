import { describe, expect, it } from 'vitest'
import { paint, TEXTURE_KEYS } from './textures.ts'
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
