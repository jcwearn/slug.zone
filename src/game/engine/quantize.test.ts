import { describe, expect, it } from 'vitest'
import { buildLut, lutOffset, lutStep } from './quantize.ts'
import { LIME, PALETTE } from '../data/palette.ts'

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
