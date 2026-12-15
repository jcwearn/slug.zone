import { describe, expect, it } from 'vitest'
import { buildLut, lutOffset, lutStep } from './quantize.ts'
import { LIME, PALETTE, SKIN, WEAPON_PALETTE } from '../data/palette.ts'

const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255]

/** SLZ-5, the approved art plan: a locked palette of 125 colours. */
describe('the palette', () => {
  it('holds 125 different colours', () => {
    expect(new Set(PALETTE).size).toBe(125)
    expect(PALETTE).toHaveLength(125)
  })

  it('keeps the site lime the most vivid of them', () => {
    const vividness = (c: number) => Math.max(...rgb(c)) - Math.min(...rgb(c))
    expect(PALETTE).toContain(LIME)
    for (const c of PALETTE) {
      if (c !== LIME) expect(vividness(c), c.toString(16)).toBeLessThan(vividness(LIME))
    }
  })
})

describe('the palette lookup', () => {
  it('maps each palette colour to itself', () => {
    const lut = buildLut()
    const strays = PALETTE.filter((c) => {
      const [r, g, b] = rgb(c)
      const at = lutOffset(lutStep(r), lutStep(g), lutStep(b))
      return rgb(c).some((channel, i) => lut[at + i] !== channel)
    })
    expect(strays.map((c) => c.toString(16))).toEqual([])
  })
})

/**
 * SLZ-48, the approved visuals plan: the held weapon has its own pass, with the
 * hand's skin ramp on top of the world's colours, and the world gains none.
 */
describe('the held weapon palette', () => {
  const cell = (c: number) => {
    const [r, g, b] = rgb(c)
    return lutOffset(lutStep(r), lutStep(g), lutStep(b))
  }
  /** The palette colours `lut` would draw as something else. */
  const strays = (lut: Uint8Array, colours: readonly number[]) =>
    colours
      .filter((c) => rgb(c).some((channel, i) => lut[cell(c) + i] !== channel))
      .map((c) => c.toString(16))

  it('adds eight skin colours, each in a cell no other colour uses', () => {
    expect(SKIN).toHaveLength(8)
    for (const skin of SKIN) {
      const sharing = WEAPON_PALETTE.filter((c) => cell(c) === cell(skin))
      expect(sharing, skin.toString(16)).toEqual([skin])
    }
  })

  it('maps each of its colours to itself', () => {
    expect(strays(buildLut(WEAPON_PALETTE), WEAPON_PALETTE)).toEqual([])
  })

  it('keeps the skin out of the world pass', () => {
    const lut = buildLut()
    expect(strays(lut, SKIN)).toHaveLength(SKIN.length)
    expect(PALETTE).toHaveLength(125)
  })
})
