import * as THREE from 'three'
import { canvasQuad, type CanvasQuad } from './canvas.ts'
import { drawText, glyphHeight, measureText } from './font.ts'
import { bevel, css, fill } from './paint.ts'
import { RAMPS } from '../data/palette.ts'
import { HUD_HEIGHT } from './hud.ts'
import { sprintFraction, sprintShown, RESUME_FRACTION, type SprintState } from '../player/sprint.ts'

/**
 * The RUN plate: the sprint meter over the status bar, centred, up only while
 * the meter is not full.
 *
 * It sits on the rows an open crate's two lines use, so it is put away while
 * those are up: the lines are what the player is reading there.
 */

export const PLATE_WIDTH = 75
export const PLATE_ROWS = 11
/** Pixels between the plate's foot and the status bar. */
export const PLATE_GAP = 3
export const BAR_WIDTH = 48
const BAR_HEIGHT = 5
/** The label's left margin, and the air between it and the bar. */
const LABEL_X = 5
const LABEL_GAP = 3
/** Where the bar starts: after the label, which leaves 2 pixels to the plate's edge. */
export const BAR_X = LABEL_X + measureText('RUN', 1) + LABEL_GAP
/** Steps the bar is drawn in, so a plate is not repainted for a change nobody can see. */
const STEPS = BAR_WIDTH

const WIDTH = 320
/** The plate's centre as a fraction of the screen's height. */
export const RUN_PLATE_Y = (HUD_HEIGHT + PLATE_GAP + PLATE_ROWS / 2) / 200

/** Whether the plate is drawn: not at a full meter, and not under a crate's lines. */
export const runPlateUp = (sprint: SprintState, crateLinesUp: boolean): boolean =>
  sprintShown(sprint) && !crateLinesUp

/** How many of the bar's pixels are filled. */
export const barFilled = (sprint: SprintState): number =>
  Math.round(Math.min(1, Math.max(0, sprintFraction(sprint))) * STEPS)

export class RunPlate {
  readonly mesh: THREE.Mesh
  private readonly quad: CanvasQuad
  private drawn = ''

  constructor() {
    this.quad = canvasQuad(PLATE_WIDTH, PLATE_ROWS)
    this.mesh = this.quad.mesh
    this.mesh.scale.set(PLATE_WIDTH / WIDTH, PLATE_ROWS / 200, 1)
    this.mesh.position.set(0.5, RUN_PLATE_Y, 0)
    this.mesh.visible = false
  }

  update(sprint: SprintState, crateLinesUp: boolean): void {
    const up = runPlateUp(sprint, crateLinesUp)
    this.mesh.visible = up
    if (!up) return
    const filled = barFilled(sprint)
    const key = `${filled}|${sprint.dry}`
    if (key === this.drawn) return
    this.drawn = key

    const ctx = this.quad.ctx
    const colour = sprint.dry ? RAMPS.lamp : RAMPS.lime
    ctx.clearRect(0, 0, PLATE_WIDTH, PLATE_ROWS)
    fill(ctx, { x: 0, y: 0, w: PLATE_WIDTH, h: PLATE_ROWS }, '#050704')
    bevel(ctx, { x: 0, y: 0, w: PLATE_WIDTH, h: PLATE_ROWS }, css(colour[3]), css(colour[3]))
    const top = Math.floor((PLATE_ROWS - glyphHeight(1)) / 2)
    drawText(ctx, 'RUN', LABEL_X, top, css(colour[5]))

    const x = BAR_X
    const y = Math.floor((PLATE_ROWS - BAR_HEIGHT) / 2)
    fill(ctx, { x, y, w: BAR_WIDTH, h: BAR_HEIGHT }, '#1c2a10')
    fill(ctx, { x, y, w: filled, h: BAR_HEIGHT }, css(colour[5]))
    // Once dry, the half mark is where walking turns back into running.
    if (sprint.dry)
      fill(
        ctx,
        { x: x + Math.round(BAR_WIDTH * RESUME_FRACTION), y: y - 1, w: 1, h: BAR_HEIGHT + 2 },
        '#ffffff',
      )
    this.quad.texture.needsUpdate = true
  }

  dispose(): void {
    this.quad.dispose()
  }
}
