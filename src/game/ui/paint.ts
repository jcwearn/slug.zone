import { drawText, glyphHeight, measureText } from './font.ts'
import { RAMPS } from '../data/palette.ts'

/** The shapes the status bar and the screens are built from. */

export const css = (colour: number) => `#${colour.toString(16).padStart(6, '0')}`

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export function fill(ctx: CanvasRenderingContext2D, rect: Rect, colour: string): void {
  ctx.fillStyle = colour
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h)
}

/** A one-pixel edge: `top` along the top and left, `bottom` along the other two. */
export function bevel(
  ctx: CanvasRenderingContext2D,
  { x, y, w, h }: Rect,
  top: string,
  bottom: string,
): void {
  fill(ctx, { x, y, w, h: 1 }, top)
  fill(ctx, { x, y, w: 1, h }, top)
  fill(ctx, { x, y: y + h - 1, w, h: 1 }, bottom)
  fill(ctx, { x: x + w - 1, y, w: 1, h }, bottom)
}

export function rivet(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  fill(ctx, { x, y, w: 2, h: 2 }, css(RAMPS.steel[1]))
  fill(ctx, { x, y, w: 1, h: 1 }, css(RAMPS.steel[7]))
}

/** A picture drawn as rows of `#`, one character to the pixel. */
export function sprite(
  ctx: CanvasRenderingContext2D,
  rows: readonly string[],
  x: number,
  y: number,
  colour: string,
): void {
  ctx.fillStyle = colour
  rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      if (row[dx] === '#') ctx.fillRect(x + dx, y + dy, 1, 1)
    }
  })
}

export function centred(
  ctx: CanvasRenderingContext2D,
  text: string,
  middle: number,
  y: number,
  colour: string | readonly string[],
  scale = 1,
): void {
  drawText(ctx, text, Math.round(middle - measureText(text, scale) / 2), y, colour, scale)
}

export interface PlateStyle {
  text: string
  edge: string
}

export const PLATES = {
  green: { text: css(RAMPS.lime[5]), edge: css(RAMPS.lime[3]) },
  red: { text: '#f0603c', edge: '#c8341a' },
  gold: { text: css(RAMPS.lamp[5]), edge: css(RAMPS.lamp[3]) },
  salt: { text: css(RAMPS.salt[6]), edge: css(RAMPS.salt[3]) },
} satisfies Record<string, PlateStyle>

const PLATE_BACK = '#050704'
export const PLATE_HEIGHT = 13
const PAD = 5
const KEY_CAP = 11
const KEY_GAP = 3

export function plateWidth(text: string, keyCap = false): number {
  return measureText(text, 1) + PAD * 2 + (keyCap ? KEY_CAP + KEY_GAP : 0)
}

/** Text on a dark plate centred on `middle`, after a key cap (E unless `key` says) if asked. */
export function plate(
  ctx: CanvasRenderingContext2D,
  text: string,
  middle: number,
  y: number,
  style: PlateStyle,
  { keyCap = false, showText = true, key = 'E' } = {},
): void {
  const w = plateWidth(text, keyCap)
  const x = Math.round(middle - w / 2)
  fill(ctx, { x, y, w, h: PLATE_HEIGHT }, PLATE_BACK)
  bevel(ctx, { x, y, w, h: PLATE_HEIGHT }, style.edge, style.edge)

  let left = x + PAD
  const top = y + (PLATE_HEIGHT - glyphHeight(1)) / 2
  if (keyCap) {
    // Nearer the left edge than the text would sit, so the cap has the same
    // margin beside it as above and below.
    const cap = { x: x + 2, y: y + 1, w: KEY_CAP, h: KEY_CAP }
    fill(ctx, cap, css(RAMPS.salt[6]))
    bevel(ctx, cap, css(RAMPS.salt[7]), css(RAMPS.salt[2]))
    drawText(ctx, key, cap.x + 3, cap.y + 2, PLATE_BACK)
    left = cap.x + KEY_CAP + KEY_GAP + 1
  }
  if (showText) drawText(ctx, text, left, top, style.text)
}

/** A portrait frame: steel bevel around a dark opening `w` by `h`. */
export function frame(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const outer = { x: x - 2, y: y - 2, w: w + 4, h: h + 4 }
  fill(ctx, outer, '#080a08')
  bevel(ctx, outer, css(RAMPS.steel[7]), css(RAMPS.steel[1]))
  bevel(ctx, { x: x - 1, y: y - 1, w: w + 2, h: h + 2 }, css(RAMPS.steel[1]), css(RAMPS.steel[5]))
}
