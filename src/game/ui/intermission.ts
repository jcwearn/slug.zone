import * as THREE from 'three'
import { canvasQuad, type CanvasQuad } from './canvas.ts'
import { drawBig, drawText, measureBig, measureText } from './font.ts'
import { FRAME_HEIGHT, FRAME_WIDTH, frameOffset, type FaceSheet } from './face.ts'
import { centred, css, fill, frame, plate, PLATES, sprite } from './paint.ts'
import { isFull, type Tally } from './tally.ts'
import { RAMPS } from '../data/palette.ts'

/**
 * What the click on this screen will do, and therefore what it should say.
 *
 * A discriminated union rather than a nullable level name, because there are
 * three outcomes and two of them have no name: the caption and the click come
 * from one value, so they cannot disagree.
 */
export type Outro = { kind: 'next'; name: string } | { kind: 'finished' } | { kind: 'replay' }

/**
 * The level-complete tally, drawn into the 320x200 target.
 *
 * A canvas rather than DOM: DOM text renders at the display's real resolution
 * -- crisp type over a hard-pixelated world, which reads as two different
 * products stitched together.
 *
 * Repainted only when a displayed integer changes, like the status bar.
 */

const WIDTH = 320
const HEIGHT = 200
const MIDDLE = WIDTH / 2
const LIME = css(RAMPS.lime[5])
const DIM = css(RAMPS.lime[3])
const BONE = '#e8e4d8'
const GOLD = css(RAMPS.lamp[5])

const LABEL_X = 86
export const VALUE_RIGHT = 278
const MARK_X = VALUE_RIGHT + 6
const ROW_PITCH = 17
/** The times sit under the rows: three lines this far apart, from here. */
export const TIMES_Y = 124
export const TIMES_PITCH = 10
/** What happens next, clear of the last time above it. */
export const NEXT_Y = 164
const PROMPT_Y = 178

/** A fourth row starts higher, so the times below keep their place. */
export const rowY = (rows: number, i: number) => (rows > 3 ? 50 : 58) + i * ROW_PITCH

const MARK = ['..#..', '.###.', '#####', '.###.', '..#..']

export class Intermission {
  readonly mesh: THREE.Mesh
  private readonly quad: CanvasQuad
  private signature = ''

  constructor(private readonly faces: FaceSheet) {
    this.quad = canvasQuad(WIDTH, HEIGHT)
    this.mesh = this.quad.mesh
    this.mesh.position.set(0.5, 0.5, 0)
    // Above the status bar and the damage flash: this covers the screen.
    this.mesh.renderOrder = 10
    this.mesh.visible = false
    faces.onReady(() => {
      this.signature = ''
    })
  }

  /**
   * `bucket` is how hurt the portrait looks. The outro joins the signature:
   * without that, finishing two levels in a row with identical row values and
   * the same best time would match the previous signature and leave the old
   * caption on screen.
   */
  show(levelName: string, tally: Tally, outro: Outro, bucket: number): void {
    this.mesh.visible = true
    const signature = [
      levelName,
      ...tally.rows.map((r) => Math.floor(r.value)),
      tally.done,
      tally.best,
      outro.kind,
      outro.kind === 'next' ? outro.name : '',
      bucket,
    ].join('|')
    if (signature === this.signature) return
    this.signature = signature
    this.draw(levelName, tally, outro, bucket)
  }

  hide(): void {
    this.mesh.visible = false
    // Cleared so the next level-complete repaints from scratch rather than
    // matching a stale signature and showing the previous run's numbers.
    this.signature = ''
  }

  private draw(levelName: string, tally: Tally, outro: Outro, bucket: number): void {
    const ctx = this.quad.ctx
    ctx.clearRect(0, 0, WIDTH, HEIGHT)
    // Opaque: the layer blends in linear light, where even one or two percent of
    // the exit behind still shows as a block down the middle of the tally.
    fill(ctx, { x: 0, y: 0, w: WIDTH, h: HEIGHT }, 'rgb(4, 8, 3)')

    const ended = outro.kind === 'finished'
    fill(ctx, { x: 0, y: 6, w: WIDTH, h: 36 }, css(RAMPS.murk[2]))
    const rule = ended ? PLATES.gold.edge : PLATES.green.edge
    fill(ctx, { x: 0, y: 6, w: WIDTH, h: 1 }, rule)
    fill(ctx, { x: 0, y: 41, w: WIDTH, h: 1 }, rule)
    const title = ended ? 'THE CELLAR IS CLEAR' : 'LEVEL COMPLETE'
    centred(ctx, title, MIDDLE, 13, ended ? GOLD : LIME, 2)
    centred(ctx, levelName.toUpperCase(), MIDDLE, 30, DIM)

    this.drawFace(bucket, 30, 60)

    // Rows are laid out on a fixed grid rather than centred as a whole, so the
    // numbers do not shuffle sideways as they climb.
    tally.rows.forEach((row, i) => {
      const y = rowY(tally.rows.length, i)
      fill(ctx, { x: LABEL_X - 6, y: y - 2, w: VALUE_RIGHT - LABEL_X + 20, h: 15 }, '#0a1006')
      drawText(ctx, row.label, LABEL_X, y + 2, DIM)
      const full = isFull(row)
      const text = `${Math.floor(row.value)}${row.suffix}`
      drawBig(ctx, text, VALUE_RIGHT - measureBig(text), y, full ? GOLD : BONE)
      if (full) sprite(ctx, MARK, MARK_X, y + 3, GOLD)
    })

    if (tally.done) {
      const times: [string, string, string][] = [
        ['TIME', tally.time, BONE],
        ['PAR', tally.par, DIM],
      ]
      if (tally.best) {
        times.push([tally.record ? 'RECORD' : 'BEST', tally.best, tally.record ? GOLD : BONE])
      }
      times.forEach(([label, value, colour], i) => {
        const y = TIMES_Y + i * TIMES_PITCH
        drawText(ctx, label, LABEL_X, y, DIM)
        drawText(ctx, value, VALUE_RIGHT - measureText(value), y, colour)
      })

      // Doom's two-line form: what happens next, dim, above what to press.
      // The instruction stays the brightest thing on the screen because it is
      // the only thing on it the player has to act on.
      if (outro.kind === 'next') {
        centred(ctx, `ENTERING ${outro.name.toUpperCase()}`, MIDDLE, NEXT_Y, DIM)
        plate(ctx, 'CLICK TO CONTINUE', MIDDLE, PROMPT_Y, PLATES.green)
      } else if (outro.kind === 'finished') {
        centred(ctx, 'EVERY SLUG IN THE HOUSE ACCOUNTED FOR', MIDDLE, NEXT_Y, DIM)
        plate(ctx, 'CLICK TO GO ROUND AGAIN', MIDDLE, PROMPT_Y, PLATES.gold)
      } else {
        plate(ctx, 'CLICK TO PLAY AGAIN', MIDDLE, PROMPT_Y, PLATES.green)
      }
    }

    this.quad.texture.needsUpdate = true
  }

  private drawFace(bucket: number, x: number, y: number): void {
    const ctx = this.quad.ctx
    frame(ctx, x, y, FRAME_WIDTH, FRAME_HEIGHT)
    const sheet = this.faces.image
    if (!sheet) return
    const from = frameOffset(bucket, 'neutral')
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(sheet, from.x, from.y, FRAME_WIDTH, FRAME_HEIGHT, x, y, FRAME_WIDTH, FRAME_HEIGHT)
  }

  dispose(): void {
    this.quad.dispose()
  }
}
