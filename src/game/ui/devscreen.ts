import * as THREE from 'three'
import { canvasQuad, type CanvasQuad } from './canvas.ts'
import { drawText, measureText } from './font.ts'
import { centred, css, fill } from './paint.ts'
import { RAMPS } from '../data/palette.ts'
import { DEV_ROWS, RIGHT_COLUMN, type DevMenu, type DevRow } from '../developer.ts'
import type { Arsenal } from '../weapons/arsenal.ts'

/** The developer menu, painted into the 320x200 target like every other screen. */

const WIDTH = 320
const HEIGHT = 200

export const DEV_TITLE = 'DEVELOPER MODE'
export const DEV_HINTS = ['WASD OR ARROWS', 'WHEEL OR MOUSE', 'ENTER OR CLICK TAKES', 'TAB CLOSES']
export const HINT_Y = 163
export const HINT_PITCH = 9

const LIME = css(RAMPS.lime[5])
const DIM = css(RAMPS.lime[3])
const BONE = '#e8e4d8'
const MUTED = css(RAMPS.salt[3])
const BAR = css(RAMPS.murk[3])

/** Nineteen perks run down the right column, so a row is as close as its lettering allows. */
export const ROW_PITCH = 8
const HEADING_Y = 20
const FIRST_ROW_Y = 31
const LEFT = { x: 8, w: 130 }
const RIGHT = { x: 146, w: 166 }
/** From a row's left edge to its text, past the mark that says it is held. */
export const TEXT_INSET = 8

/** The left-hand column's parts, in order, each under its own heading. */
const PARTS = [
  { heading: 'LEVELS', from: 0 },
  { heading: 'WEAPONS', from: DEV_ROWS.findIndex((r) => r.kind === 'weapon') },
  { heading: 'CHEATS', from: DEV_ROWS.findIndex((r) => r.kind === 'god') },
]
/** The blank line and the heading between one part and the next. */
const PART_GAP = ROW_PITCH * 2 + 1
const HEADING_UP = FIRST_ROW_Y - HEADING_Y

/** Where a row is drawn: its text's top, and the column it fills. */
export function rowBox(i: number): { x: number; y: number; w: number } {
  if (i >= RIGHT_COLUMN) return { ...RIGHT, y: FIRST_ROW_Y + (i - RIGHT_COLUMN) * ROW_PITCH }
  const gaps = PARTS.filter((part) => part.from > 0 && i >= part.from).length
  return { ...LEFT, y: FIRST_ROW_Y + i * ROW_PITCH + gaps * PART_GAP }
}

/** A row's lettering: its name, and what stands at the right of it. */
export function rowText(row: DevRow): { name: string; aside: string } {
  const name = row.kind === 'level' ? `${row.index + 1} ${row.name}` : row.name
  return { name: name.toUpperCase(), aside: row.kind === 'perk' ? row.weapon.toUpperCase() : '' }
}

export class DevScreen {
  readonly mesh: THREE.Mesh
  private readonly quad: CanvasQuad
  private signature = ''

  constructor() {
    this.quad = canvasQuad(WIDTH, HEIGHT)
    this.mesh = this.quad.mesh
    this.mesh.position.set(0.5, 0.5, 0)
    // Over the status bar, under the title that a released mouse puts up.
    this.mesh.renderOrder = 15
    this.mesh.visible = false
  }

  /** `level` is the position of the level being played. */
  show(menu: DevMenu | null, arsenal: Arsenal, god: boolean, level: number): void {
    this.mesh.visible = menu !== null
    if (!menu) return
    const held = DEV_ROWS.map((row) => {
      if (row.kind === 'level') return row.index === level
      if (row.kind === 'god') return god
      return (row.kind === 'weapon' ? arsenal.owned : arsenal.perks).has(row.id)
    })
    const signature = `${menu.lit}|${held.join()}`
    if (signature === this.signature) return
    this.signature = signature

    const ctx = this.quad.ctx
    ctx.clearRect(0, 0, WIDTH, HEIGHT)
    // Far more opaque than it looks: the layer blends in linear light.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.93)'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)
    centred(ctx, DEV_TITLE, WIDTH / 2, 6, LIME)
    for (const { heading, from } of PARTS)
      drawText(ctx, heading, LEFT.x, rowBox(from).y - HEADING_UP, DIM)
    drawText(ctx, 'PERKS', RIGHT.x, HEADING_Y, DIM)
    DEV_HINTS.forEach((hint, i) => drawText(ctx, hint, LEFT.x, HINT_Y + i * HINT_PITCH, MUTED))

    DEV_ROWS.forEach((row, i) => {
      const { x, y, w } = rowBox(i)
      const { name, aside } = rowText(row)
      if (i === menu.lit) fill(ctx, { x, y: y - 1, w, h: ROW_PITCH }, BAR)
      if (held[i]) fill(ctx, { x: x + 2, y: y + 2, w: 3, h: 3 }, LIME)
      drawText(ctx, name, x + TEXT_INSET, y, held[i] ? LIME : BONE)
      if (aside) drawText(ctx, aside, x + w - 2 - measureText(aside), y, MUTED)
    })
    this.quad.texture.needsUpdate = true
  }

  dispose(): void {
    this.quad.dispose()
  }
}
