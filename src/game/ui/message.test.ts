import { describe, expect, it } from 'vitest'
import { NOTICE_STYLES, plateShift } from './message.ts'
import { plate, PLATE_HEIGHT, plateWidth } from './paint.ts'
import { ITEMS } from '../pickups/definitions.ts'

/** Records every filled rectangle with the colour it was filled in. */
function recorder() {
  const rects: { x: number; y: number; w: number; h: number; colour: string }[] = []
  const ctx = {
    fillStyle: '',
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ x, y, w, h, colour: this.fillStyle })
    },
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, rects }
}

/** WCAG relative luminance of `#rrggbb`. */
function luminance(colour: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(colour.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contrast = (a: string, b: string) =>
  (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05)

// The reported fault: the lime prompt over the lime exit panel could not be
// read. Whatever is behind it, a message now sits on its own dark plate.
describe('a message plate', () => {
  it.each(Object.entries(NOTICE_STYLES))(
    'backs every letter of a %s message with a colour it stands out from',
    (_kind, style) => {
      const { ctx, rects } = recorder()
      plate(ctx, 'FINISH THE LEVEL', 160, 1, style, { keyCap: true })

      const [backing] = rects
      expect(backing).toMatchObject({ y: 1, h: PLATE_HEIGHT })
      expect(backing.w).toBe(plateWidth('FINISH THE LEVEL', true))

      const letters = rects.filter((r) => r.colour === style.text)
      expect(letters.length).toBeGreaterThan(0)
      for (const r of letters) {
        expect(r.x).toBeGreaterThanOrEqual(backing.x)
        expect(r.x + r.w).toBeLessThanOrEqual(backing.x + backing.w)
        expect(r.y).toBeGreaterThanOrEqual(backing.y)
        expect(r.y + r.h).toBeLessThanOrEqual(backing.y + backing.h)
      }
      expect(contrast(style.text, backing.colour)).toBeGreaterThanOrEqual(4.5)
    },
  )

  it('is no wider than the picture for the longest line the game says', () => {
    const lines = [
      'SOMETHING STILL GUARDS THE WAY',
      'YOU NEED THE YELLOW KEYCARD',
      ...Object.values(ITEMS).map((item) => `GOT ${item.name}`),
    ]
    for (const line of lines) expect(plateWidth(line), line).toBeLessThanOrEqual(320)
  })
})

// The reported fault: with the take and trade lines side by side, letters of the second came out
// cut. The picture is sampled without smoothing, so a plate shifted by a part of a column loses columns.
describe('a plate placed beside another', () => {
  it.each([95.5, 96.25, 214.4, 160])(
    'lands on a whole column of the picture when centred on %s',
    (column) => {
      const columns = plateShift(column) * 320
      expect(columns).toBe(Math.round(columns))
      expect(Math.abs(columns - (column - 160))).toBeLessThanOrEqual(0.5)
    },
  )
})
