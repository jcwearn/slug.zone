import * as THREE from 'three'
import { canvasQuad, type CanvasQuad } from './canvas.ts'
import { fill, plate, plateWidth, PLATES, PLATE_HEIGHT, type PlateStyle } from './paint.ts'

/**
 * A single centred message on its own dark plate and quad.
 *
 * Two of these exist: the notice at the top of the screen -- what you just
 * picked up, why a door would not open -- and the prompt just under the
 * crosshair telling you what the key in your hand will do.
 *
 * Its own quad rather than a slot in the status bar, for two reasons. There is
 * no room left in the bar, and text that changes every second would force the
 * bar to repaint its portrait and its numbers along with it.
 */

const WIDTH = 320
// A pixel of air above and below the plate, so it clears the screen edge.
const HEIGHT = PLATE_HEIGHT + 2

/**
 * What a message is, which decides its colour. `use` is something the E key
 * does right now and carries its key cap.
 */
export type NoticeKind = 'use' | 'good' | 'locked' | 'secret' | 'pickup'

export const NOTICE_STYLES: Record<NoticeKind, PlateStyle> = {
  use: PLATES.green,
  good: PLATES.green,
  locked: PLATES.red,
  secret: PLATES.gold,
  pickup: PLATES.salt,
}

export interface Notice {
  text: string
  kind: NoticeKind
  /** How full a bar along the plate's foot is, 0 to 1. Absent draws none. */
  progress?: number
  /** The letter on a `use` plate's key cap. Absent is E. */
  key?: string
}

/** Steps a bar is drawn in, so a plate is not repainted for a change nobody can see. */
const BAR_STEPS = 24

export const NO_NOTICE: Notice = { text: '', kind: 'pickup' }

/**
 * Where a line sits, as a fraction of screen height for its CENTRE.
 *
 * The prompt sits below the crosshair rather than above it: above is where the
 * notice already is, and a prompt that appears in the same place as "GOT
 * MEDIKIT" reads as the same kind of message when it is the opposite -- one
 * reports what happened, the other offers something to do.
 */
export const NOTICE_Y = 1

/** How far from the middle of the screen, as a fraction of its width, a plate centred on `column` sits. */
export const plateShift = (column: number): number => Math.round(column - WIDTH / 2) / WIDTH
export const PROMPT_Y = 0.5 - 0.09

export class MessageLine {
  readonly mesh: THREE.Mesh
  private readonly quad: CanvasQuad
  /** What was last painted, so an unchanged line is not repainted. */
  private drawn = ' '

  /**
   * Put the plate's middle at a column of the 320-wide picture. The shift is rounded to a whole
   * column: a plate drawn between two columns is resampled, and its pixel letters come out cut.
   */
  setX(column: number): void {
    this.mesh.position.x = 0.5 + plateShift(column)
  }

  /** `centreY` is a fraction of screen height; 1 pins the band to the top. */
  constructor(centreY: number = NOTICE_Y) {
    this.quad = canvasQuad(WIDTH, HEIGHT)
    this.mesh = this.quad.mesh

    const bandHeight = HEIGHT / 200
    this.mesh.scale.set(1, bandHeight, 1)
    // Clamped so a band asked for the very top or bottom sits fully on screen
    // rather than half off it.
    const y = Math.min(Math.max(centreY, bandHeight / 2), 1 - bandHeight / 2)
    this.mesh.position.set(0.5, y, 0)
  }

  /** Empty text hides the line rather than drawing an empty plate. */
  update({ text, kind, progress, key }: Notice): void {
    const filled =
      progress === undefined ? -1 : Math.round(Math.min(1, Math.max(0, progress)) * BAR_STEPS)
    const drawn = `${text}|${kind}|${filled}|${key ?? ''}`
    if (drawn === this.drawn) return
    this.drawn = drawn

    this.mesh.visible = text.length > 0
    if (text.length === 0) return

    const ctx = this.quad.ctx
    ctx.clearRect(0, 0, WIDTH, HEIGHT)
    plate(ctx, text, WIDTH / 2, 1, NOTICE_STYLES[kind], { keyCap: kind === 'use', key })
    if (filled >= 0) {
      // Along the plate's foot, inside its edge.
      const w = plateWidth(text, kind === 'use') - 4
      const x = Math.round(WIDTH / 2 - w / 2)
      fill(ctx, { x, y: PLATE_HEIGHT - 2, w, h: 1 }, '#1c2a10')
      fill(
        ctx,
        { x, y: PLATE_HEIGHT - 2, w: Math.round((w * filled) / BAR_STEPS), h: 1 },
        NOTICE_STYLES.use.text,
      )
    }
    this.quad.texture.needsUpdate = true
  }

  dispose(): void {
    this.quad.dispose()
  }
}
