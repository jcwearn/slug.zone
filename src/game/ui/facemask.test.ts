/// <reference types="node" />
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import {
  clearCornerPatch,
  clearStrayDots,
  fillMouthSpots,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  PATCHED_FRAMES,
} from './face.ts'

/**
 * The two wounded open-mouth portraits kept a patch of the white page in their
 * lower right corner. The sheet is left as drawn; the patch is cleared as it
 * loads.
 *
 * The reader below is the one `facesheet.test.ts` has, which stays as it is.
 */
function sheet(): { width: number; data: Uint8ClampedArray } {
  const buf = readFileSync('public/faces.png')
  const width = buf.readUInt32BE(16)
  const height = buf.readUInt32BE(20)
  const idat: Buffer[] = []
  for (let off = 8; off < buf.length; off += 12 + buf.readUInt32BE(off)) {
    if (buf.toString('ascii', off + 4, off + 8) === 'IDAT') {
      idat.push(buf.subarray(off + 8, off + 8 + buf.readUInt32BE(off)))
    }
  }
  const stride = width * 4
  const raw = inflateSync(Buffer.concat(idat))
  const data = new Uint8ClampedArray(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? data[y * stride + i - 4] : 0
      const b = y > 0 ? data[(y - 1) * stride + i] : 0
      const c = y > 0 && i >= 4 ? data[(y - 1) * stride + i - 4] : 0
      const p = a + b - c
      const paeth =
        Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
          ? a
          : Math.abs(p - b) <= Math.abs(p - c)
            ? b
            : c
      const add = [0, a, b, (a + b) >> 1, paeth][filter]
      data[y * stride + i] = (raw[y * (stride + 1) + 1 + i] + add) & 0xff
    }
  }
  return { width, data }
}

function frameAt({ x, y }: { x: number; y: number }): Uint8ClampedArray {
  const { width, data } = sheet()
  const out = new Uint8ClampedArray(FRAME_WIDTH * FRAME_HEIGHT * 4)
  for (let row = 0; row < FRAME_HEIGHT; row++) {
    const from = ((y + row) * width + x) * 4
    out.set(data.subarray(from, from + FRAME_WIDTH * 4), row * FRAME_WIDTH * 4)
  }
  return out
}

/** Opaque, near-white and colourless: the page, not the portrait. */
function pageLeft(rgba: Uint8ClampedArray): number {
  let n = 0
  for (let y = 20; y < FRAME_HEIGHT; y++) {
    for (let x = 22; x < FRAME_WIDTH; x++) {
      const [r, g, b, a] = rgba.subarray((y * FRAME_WIDTH + x) * 4)
      if (a > 0 && Math.min(r, g, b) >= 140 && Math.max(r, g, b) - Math.min(r, g, b) < 40) n++
    }
  }
  return n
}

describe('the patched portraits', () => {
  it.each(PATCHED_FRAMES)('clears the page patch at $x,$y and nothing else', (at) => {
    const before = frameAt(at)
    expect(pageLeft(before)).toBeGreaterThan(100)

    const after = before.slice()
    clearCornerPatch(after, FRAME_WIDTH, FRAME_HEIGHT)
    expect(pageLeft(after)).toBe(0)
    // No pale rim either, where the page blended into the edge of the jaw.
    const gone = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= FRAME_WIDTH || y >= FRAME_HEIGHT) return false
      const a = (y * FRAME_WIDTH + x) * 4 + 3
      return before[a] > 0 && after[a] === 0
    }
    for (let y = 0; y < FRAME_HEIGHT; y++) {
      for (let x = 0; x < FRAME_WIDTH; x++) {
        const [r, g, b, a] = after.subarray((y * FRAME_WIDTH + x) * 4)
        const bordering = gone(x - 1, y) || gone(x + 1, y) || gone(x, y - 1) || gone(x, y + 1)
        if (a > 0 && bordering) expect(Math.min(r, g, b), `rim at ${x},${y}`).toBeLessThan(90)
      }
    }

    for (let i = 0; i < after.length; i += 4) {
      const x = (i / 4) % FRAME_WIDTH
      const y = Math.floor(i / 4 / FRAME_WIDTH)
      expect([...after.subarray(i, i + 3)]).toEqual([...before.subarray(i, i + 3)])
      // The patch hugs the lower right; the glasses and teeth are elsewhere.
      if (after[i + 3] !== before[i + 3]) {
        expect(x >= 22 || y >= 37, `cleared ${x},${y}`).toBe(true)
        expect(y).toBeGreaterThanOrEqual(20)
      }
    }
  })
})

/**
 * Every pixel of the sheet that differs, as `col,row at x,y: ...`: columns and rows
 * count frames from the top left, x,y is within the frame and `say` words the rest.
 */
function changes(
  before: Uint8ClampedArray,
  after: Uint8ClampedArray,
  width: number,
  say: (was: Uint8ClampedArray, now: Uint8ClampedArray) => string,
): string[] {
  const changed: string[] = []
  for (let i = 0; i < after.length; i += 4) {
    const was = before.subarray(i, i + 4)
    const now = after.subarray(i, i + 4)
    if (was.every((v, k) => v === now[k])) continue
    const x = (i / 4) % width
    const y = Math.floor(i / 4 / width)
    const frame = `${Math.floor(x / FRAME_WIDTH)},${Math.floor(y / FRAME_HEIGHT)}`
    changed.push(`${frame} at ${x % FRAME_WIDTH},${y % FRAME_HEIGHT}: ${say(was, now)}`)
  }
  return changed
}

/**
 * Each of these dots was approved for removal from the enlarged art, with nothing
 * else in the drawing to change. Columns and rows count frames from the top left
 * of the sheet; a dot is x,y within its frame.
 */
const APPROVED = [
  { col: 2, row: 3, dots: ['33,23', '30,30', '30,31', '28,35', '26,37', '25,38'] },
  {
    col: 2,
    row: 4,
    dots: [
      '35,20',
      '33,23',
      '33,24',
      '33,26',
      '32,27',
      '30,30',
      '30,31',
      '30,32',
      '26,37',
      '25,38',
    ],
  },
  { col: 3, row: 1, dots: ['2,3'] },
  { col: 4, row: 2, dots: ['31,30'] },
  { col: 4, row: 4, dots: ['34,3'] },
]

describe('the stray dots', () => {
  it('clears the nineteen approved dots and no other pixel of the sheet', () => {
    const { width, data: before } = sheet()
    const after = before.slice()
    clearStrayDots(after, width)
    const changed = changes(before, after, width, (was, now) => `alpha ${was[3]} to ${now[3]}`)

    const wanted = APPROVED.flatMap(({ col, row, dots }) =>
      dots.map((dot) => `${col},${row} at ${dot}: alpha 255 to 0`),
    )
    expect(changed.sort()).toEqual(wanted.sort())
  })
})

/**
 * The white spot at the corner of the snarl's mouth, seen in the bar while firing at
 * full health: a tooth left as one pale pixel in the three least hurt snarls. Each
 * takes the colour of the dark mouth to its left, read from the sheet, and nothing
 * else in the drawing changes.
 */
const MOUTH_SPOTS = [
  { col: 1, row: 0, at: '14,32', was: 'f8f6f5ff', now: '614d48ff' },
  { col: 1, row: 1, at: '14,32', was: 'cec8c7ff', now: '634139ff' },
  { col: 1, row: 2, at: '14,30', was: 'cfb7b1ff', now: '64585bff' },
]

describe('the snarl mouth spots', () => {
  it('fills the three spots from the mouth beside them and no other pixel of the sheet', () => {
    const { width, data: before } = sheet()
    const after = before.slice()
    fillMouthSpots(after, width)
    const hex = (p: Uint8ClampedArray) =>
      [...p].map((v) => v.toString(16).padStart(2, '0')).join('')
    const changed = changes(before, after, width, (was, now) => `${hex(was)} to ${hex(now)}`)

    const wanted = MOUTH_SPOTS.map(
      ({ col, row, at, was, now }) => `${col},${row} at ${at}: ${was} to ${now}`,
    )
    expect(changed.sort()).toEqual(wanted.sort())
  })
})
