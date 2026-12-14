import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { disposeTextures, texture } from './textures.ts'

/**
 * Stands in for a 2D canvas, which node does not have: it composites the
 * painters' `fillRect` calls into real texels so a test can read them back.
 * It throws on a fill style it cannot read, so no paint goes uncounted.
 */
function softwareCanvas() {
  const texels: [number, number, number][] = []

  const parse = (style: string) => {
    const solid = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(style)
    if (solid) return { rgb: solid.slice(1).map((h) => parseInt(h, 16)), alpha: 1 }
    const rgba = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(style)
    if (rgba) return { rgb: rgba.slice(1, 4).map(Number), alpha: Number(rgba[4]) }
    throw new Error(`unreadable fill style ${style}`)
  }

  const canvas = {
    width: 0,
    height: 0,
    texels,
    getContext: () => ({
      fillStyle: '',
      fillRect(x: number, y: number, w: number, h: number) {
        const { rgb, alpha } = parse(this.fillStyle)
        for (let ty = Math.max(0, y); ty < Math.min(canvas.height, y + h); ty++) {
          for (let tx = Math.max(0, x); tx < Math.min(canvas.width, x + w); tx++) {
            const i = ty * canvas.width + tx
            const under = texels[i] ?? [0, 0, 0]
            texels[i] = under.map((c, k) => Math.round(c * (1 - alpha) + rgb[k] * alpha)) as [
              number,
              number,
              number,
            ]
          }
        }
      },
    }),
  }
  return canvas
}

beforeAll(() => vi.stubGlobal('document', { createElement: softwareCanvas }))
afterAll(() => {
  disposeTextures()
  vi.unstubAllGlobals()
})

/**
 * Bricks are brown. The bug: the shade was added to a packed 0xRRGGBB number,
 * so it carried between channels and painted violet, cyan and lime bricks.
 */
describe('brick texture', () => {
  it('has no texel outside the brown band', () => {
    const canvas = texture('brick').image as ReturnType<typeof softwareCanvas>
    expect(canvas.texels.length).toBe(64 * 64)

    const strays = canvas.texels.filter(([r, g, b]) => {
      // Brown: red over green over blue.
      const ordered = r >= g && g >= b
      // The top is the 0x5a4a3a brick plus its jitter of 8. The bottom allows
      // for mortar darkened by several grains of speckle.
      const inRange = r >= 25 && r <= 98 && g >= 20 && g <= 82 && b >= 15 && b <= 66
      return !ordered || !inRange
    })
    expect(strays).toEqual([])
  })
})
