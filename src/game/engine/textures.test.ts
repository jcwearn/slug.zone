import { describe, expect, it } from 'vitest'
import { paint, SECRET, TANK_FRAMES, TEXTURE_KEYS } from './textures.ts'
import { KEY_COLOURS, PALETTE, RAMPS } from '../data/palette.ts'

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

/**
 * SLZ-100, the vats part: a tank of brine bubbles through its frames inside a fixed frame, and a
 * rack of parcels can never be mistaken for a crate.
 */
describe('tanks and racks', () => {
  const SIZE = 64
  const key = (f: number) => `tank${f}`

  it('paints the tank frames alike outside the glass and different inside it', () => {
    const first = paint(key(0))
    for (let f = 1; f < TANK_FRAMES; f++) {
      const frame = paint(key(f))
      let outside = 0
      let inside = 0
      frame.forEach((c, i) => {
        if (c === first[i]) return
        const x = i % SIZE
        const y = Math.floor(i / SIZE)
        if (x < 5 || x > 58 || y < 13 || y > 53) outside++
        else inside++
      })
      // The top rows hold the glass's own surface, which sways with the brine.
      expect(outside, `frame ${f}`).toBeLessThan(40)
      expect(inside, `frame ${f}`).toBeGreaterThan(100)
    }
  })

  it('paints a tank mostly in brine and a rack with no signal colour', () => {
    const lime = new Set<number>(RAMPS.lime)
    const tank = paint(key(0))
    expect(tank.filter((c) => lime.has(c)).length).toBeGreaterThan(tank.length / 2)
    const signals = new Set<number>(Object.values(KEY_COLOURS))
    const lamp = new Set<number>(RAMPS.lamp)
    const rack = paint('racks')
    expect(rack.filter((c) => signals.has(c) || lamp.has(c))).toEqual([])
    // A rack reaches from the floor to the ceiling: parcels on all three shelves, top to bottom.
    const parcel = new Set<number>([...RAMPS.slug, ...RAMPS.rust, ...RAMPS.salt])
    for (const [from, to] of [
      [0, 21],
      [21, 41],
      [41, 64],
    ]) {
      let n = 0
      for (let y = from; y < to; y++)
        for (let x = 0; x < SIZE; x++) if (parcel.has(rack[y * SIZE + x])) n++
      expect(n, `rows ${from} to ${to}`).toBeGreaterThan(200)
    }
  })
})

/**
 * SLZ-100, the places part: a mended, broken or fitted wall must not be mistaken for the hidden
 * leaf, whose clue is courses a few rows out of line. A variant keeps its courses where its plain
 * wall has them, and changes only a patch of it.
 */
describe('the other looks of a masonry wall', () => {
  const SIZE = 64
  const WALLS = ['brick', 'greybrick', 'tile', 'coldbrick', 'nest']

  /** The share of texels that match the plain wall once it is moved `slip` rows down. */
  const agreement = (plain: number[], seen: number[], slip: number) => {
    let same = 0
    for (let y = slip; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) if (seen[y * SIZE + x] === plain[(y - slip) * SIZE + x]) same++
    return same / (SIZE * (SIZE - slip))
  }

  it.each(WALLS.flatMap((key) => [1, 2].map((way) => `${key}~${way}`)))(
    '%s keeps the courses of its plain wall in place and differs from it',
    (key) => {
      const plain = paint(key.split('~')[0])
      const seen = paint(key)
      expect(seen).not.toEqual(plain)
      expect(agreement(plain, seen, 0)).toBeGreaterThan(0.5)
      for (const slip of [1, 2, 3, 4]) {
        expect(agreement(plain, seen, 0), `${key} against a slip of ${slip}`).toBeGreaterThan(
          agreement(plain, seen, slip),
        )
      }
    },
  )
})
