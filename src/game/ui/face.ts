/**
 * The HUD portrait, sampled from a sprite sheet.
 *
 * Previously this was a hand-drawn character grid. Three attempts at that
 * never got past "generic person with a moustache" -- at 32x32 with a
 * hand-picked ramp there is simply not enough fidelity to look like anyone in
 * particular. The sheet is the artwork itself, downsampled to 36x41 per frame
 * and quantised to a 48-colour palette shared across all frames, so the face
 * cannot shift hue between damage states.
 *
 * Sheet layout, 6 columns by 6 rows of 36x41 frames:
 *
 *   col 0 neutral   col 1 snarl   col 2 hurt
 *   col 3 look left col 4 look right
 *   rows 0-4 are increasing damage; row 5 col 2 is the death frame.
 */

export const FRAME_WIDTH = 36
export const FRAME_HEIGHT = 41
const SHEET_COLS = 6

export type Expression = 'neutral' | 'snarl' | 'hurt' | 'left' | 'right'

const COLUMN: Record<Expression, number> = {
  neutral: 0,
  snarl: 1,
  hurt: 2,
  left: 3,
  right: 4,
}

/** Where the death frame lives; row 5 only has three frames. */
const DEAD = { col: 2, row: 5 }

/** Top-left of a frame within the sheet, in pixels. */
export function frameOffset(bucket: number, expression: Expression): { x: number; y: number } {
  if (bucket >= 5) {
    return { x: DEAD.col * FRAME_WIDTH, y: DEAD.row * FRAME_HEIGHT }
  }
  const row = Math.max(0, Math.min(4, Math.floor(bucket)))
  const col = COLUMN[expression] ?? 0
  return { x: col * FRAME_WIDTH, y: row * FRAME_HEIGHT }
}

export const sheetWidth = SHEET_COLS * FRAME_WIDTH

/** The two open-mouth frames that kept a patch of the source page in the sheet. */
export const PATCHED_FRAMES = [frameOffset(3, 'hurt'), frameOffset(4, 'hurt')]

/**
 * Make one frame's page patch transparent, in place.
 *
 * Flood filled from the lower right corner rather than by clearing every pale
 * pixel: the glasses and teeth are as pale as the page, and do not touch it.
 */
export function clearCornerPatch(rgba: Uint8ClampedArray, width: number, height: number): void {
  const pale = (i: number) => {
    const [r, g, b, a] = [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], rgba[i * 4 + 3]]
    // Low enough to take the muted pixels where the page blends into the jaw.
    return a > 0 && Math.min(r, g, b) >= 90 && Math.max(r, g, b) - Math.min(r, g, b) < 45
  }
  const queue = [width * height - 1]
  while (queue.length > 0) {
    const i = queue.pop()!
    if (!pale(i)) continue
    rgba[i * 4 + 3] = 0
    const x = i % width
    if (x > 0) queue.push(i - 1)
    if (x < width - 1) queue.push(i + 1)
    if (i >= width) queue.push(i - width)
    if (i < width * (height - 1)) queue.push(i + width)
  }
}

/**
 * Single pale pixels on the edge of a head, left where the page blended into its
 * outline, as x and y within their frame.
 *
 * Listed rather than found by colour: strands of hair, the rims of the lenses
 * and the ears are as pale and lie on the same edge.
 */
const STRAY_DOTS: { at: { x: number; y: number }; dots: [number, number][] }[] = [
  {
    at: frameOffset(3, 'hurt'),
    dots: [
      [33, 23],
      [30, 30],
      [30, 31],
      [28, 35],
      [26, 37],
      [25, 38],
    ],
  },
  {
    at: frameOffset(4, 'hurt'),
    dots: [
      [35, 20],
      [33, 23],
      [33, 24],
      [33, 26],
      [32, 27],
      [30, 30],
      [30, 31],
      [30, 32],
      [26, 37],
      [25, 38],
    ],
  },
  { at: frameOffset(1, 'left'), dots: [[2, 3]] },
  { at: frameOffset(2, 'right'), dots: [[31, 30]] },
  { at: frameOffset(4, 'right'), dots: [[34, 3]] },
]

/** Make the stray dots of the whole sheet transparent, in place. */
export function clearStrayDots(rgba: Uint8ClampedArray, width: number): void {
  for (const { at, dots } of STRAY_DOTS) {
    for (const [x, y] of dots) rgba[((at.y + y) * width + at.x + x) * 4 + 3] = 0
  }
}

/**
 * One pale pixel at the left corner of the snarl's mouth in its three least hurt
 * frames, as x and y within their frame: a tooth the downsample left as a single
 * white dot. It is inside the face, so clearing it would punch a hole through to
 * the bar; it takes the colour of the dark mouth to its left instead.
 */
const MOUTH_SPOTS: { at: { x: number; y: number }; x: number; y: number }[] = [
  { at: frameOffset(0, 'snarl'), x: 14, y: 32 },
  { at: frameOffset(1, 'snarl'), x: 14, y: 32 },
  { at: frameOffset(2, 'snarl'), x: 14, y: 30 },
]

/** Paint over the mouth spots of the whole sheet, in place. */
export function fillMouthSpots(rgba: Uint8ClampedArray, width: number): void {
  for (const { at, x, y } of MOUTH_SPOTS) {
    const i = ((at.y + y) * width + at.x + x) * 4
    rgba.copyWithin(i, i - 4, i)
  }
}

/** The decoded sheet, with the page patches and stray dots cleared and the mouth spots filled. */
function masked(img: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = img.width
  canvas.height = img.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d context unavailable')
  ctx.drawImage(img, 0, 0)
  for (const { x, y } of PATCHED_FRAMES) {
    const frame = ctx.getImageData(x, y, FRAME_WIDTH, FRAME_HEIGHT)
    clearCornerPatch(frame.data, FRAME_WIDTH, FRAME_HEIGHT)
    ctx.putImageData(frame, x, y)
  }
  const sheet = ctx.getImageData(0, 0, canvas.width, canvas.height)
  clearStrayDots(sheet.data, canvas.width)
  fillMouthSpots(sheet.data, canvas.width)
  ctx.putImageData(sheet, 0, 0)
  return canvas
}

/**
 * Loads the sheet once and reports when it is ready.
 *
 * The HUD draws on frame one, well before an image can decode, so callers have
 * to cope with `image` being null and redraw when `onReady` fires. Drawing a
 * blank rather than blocking is the right trade: a missing portrait for two
 * frames is invisible, and waiting on the network before the first render is
 * not.
 */
export class FaceSheet {
  image: HTMLCanvasElement | null = null
  private readonly listeners: (() => void)[] = []

  constructor(src = '/faces.png') {
    const img = new Image()
    img.onload = () => {
      this.image = masked(img)
      for (const fn of this.listeners) fn()
    }
    // A portrait that fails to load must not take the HUD with it.
    img.onerror = () => {
      this.image = null
    }
    img.src = src
  }

  onReady(fn: () => void): void {
    if (this.image) fn()
    else this.listeners.push(fn)
  }
}
