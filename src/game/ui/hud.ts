import * as THREE from 'three'
import { canvasQuad, type CanvasQuad } from './canvas.ts'
import { drawBig, drawText, measureBig, measureText, bigHeight } from './font.ts'
import { FaceSheet, FRAME_HEIGHT, FRAME_WIDTH, frameOffset, type Expression } from './face.ts'
import { bevel, centred, css, fill, frame, rivet, sprite, type Rect } from './paint.ts'
import { drawMark } from './marks.ts'
import { RAMPS } from '../data/palette.ts'
import { faceBucket, type PlayerHealth } from '../player/health.ts'
import { definition, type Arsenal, packedReady } from '../weapons/arsenal.ts'
import { WEAPONS } from '../weapons/definitions.ts'
import { heldPerks } from '../weapons/perks.ts'
import type { AmmoKind } from '../weapons/types.ts'

/**
 * The status bar, drawn to a canvas and blitted into the 320x200 target.
 *
 * Into the render target rather than as DOM, for the same reason the crosshair
 * is: a DOM HUD draws at the display's real resolution and puts crisp text
 * under a chunky world. This is redrawn only when something it shows actually
 * changes -- health, ammo, weapon, perks -- because repainting a canvas and
 * re-uploading the texture every frame for a number that changes twice a
 * minute is pure waste.
 */

const WIDTH = 320
export const HUD_HEIGHT = 46

/** Every segment's caption row, and the recess below it. */
export const LABEL_Y = 4
export const WELL_Y = 14
export const WELL_HEIGHT = 28

/** The steel segments, left to right. Together they cover the whole bar. */
export const SEGMENTS = {
  health: { x: 0, w: 62 },
  armour: { x: 62, w: 62 },
  perks: { x: 124, w: 16 },
  face: { x: 140, w: 40 },
  arms: { x: 180, w: 62 },
  ammo: { x: 242, w: 78 },
} as const

export const well = ({ x, w }: { x: number; w: number }): Rect => ({
  x: x + 3,
  y: WELL_Y,
  w: w - 6,
  h: WELL_HEIGHT,
})

export const FACE_X = SEGMENTS.face.x + 2
export const FACE_Y = 3

/** Offsets inside a well. */
export const ICON_X = 3
export const FIGURE_RIGHT = 3
const FIGURE_Y = WELL_Y + 8

export const SLOT_WIDTH = 8
export const SLOT_PITCH = 9
export const SLOTS = 6
export const CLUTCH_GAP = 3
/** What the count under the arms counts: clutches on a hand-built level, creatures left on a generated one. */
export type CountLabel = 'CLUTCHES' | 'LEFT'
const CLUTCH_Y = WELL_Y + 17

const LIT = css(RAMPS.lime[5])
const DIM = css(RAMPS.lime[2])
const RED = '#e04a2a'
const BONE = '#e8e4d8'
const LABEL = css(RAMPS.salt[4])

const CROSS = ['..###..', '..###..', '#######', '#######', '#######', '..###..', '..###..']
const SHIELD = ['#######', '#######', '#######', '#######', '.#####.', '..###..', '...#...']
const AMMO_ICONS: Record<AmmoKind | 'none' | 'saw', { rows: string[]; colour: number }> = {
  // The Salt Shaker itself, which spends nothing.
  none: {
    rows: ['.#.#.#.', '.#####.', '.......', '.#####.', '.#####.', '.#####.', '.#####.'],
    colour: RAMPS.salt[5],
  },
  // A saw seen from the side: handle and body, with a toothed bar sticking out.
  saw: {
    rows: ['.###...', '#...#..', '#.#####', '#######', '#.#.#.#', '.......', '.......'],
    colour: RAMPS.salt[5],
  },
  fine: {
    rows: ['#.....#', '...#...', '.#...#.', '...#...', '#..#..#', '.......', '..#.#..'],
    colour: RAMPS.salt[6],
  },
  coarse: {
    rows: ['.##....', '.##....', '....##.', '....##.', '.......', '..##...', '..##...'],
    colour: RAMPS.salt[4],
  },
  brine: {
    rows: ['...#...', '...#...', '..###..', '.#####.', '.#####.', '.#####.', '..###..'],
    colour: RAMPS.ice[6],
  },
  licks: {
    rows: ['.......', '.#####.', '#######', '#######', '#######', '#######', '.......'],
    colour: RAMPS.flesh[7],
  },
}

/**
 * The one-letter marks of the perks on the weapon in hand, for the three small
 * places on the bar. A weapon has at most three perks, one to a place.
 */
export function perkMarks(arsenal: Arsenal): string[] {
  return heldPerks(arsenal.perks)
    .filter((p) => p.weapon === arsenal.current)
    .map((p) => p.id)
}

/** Seconds a mark stays lit after its perk does something. */
const MARK_LIT = 0.6

export class Hud {
  readonly mesh: THREE.Mesh
  private readonly quad: CanvasQuad
  /** What was last drawn, so an unchanged HUD is not redrawn. */
  private signature = ''
  /** Marks lit now, by perk, with the seconds each has left. */
  private readonly lit = new Map<string, number>()

  constructor(private readonly faces: FaceSheet) {
    this.quad = canvasQuad(WIDTH, HUD_HEIGHT)
    this.mesh = this.quad.mesh
    const barHeight = HUD_HEIGHT / 200
    this.mesh.scale.set(1, barHeight, 1)
    this.mesh.position.set(0.5, barHeight / 2, 0)

    // The sheet decodes after the first frames have already drawn. Clearing
    // the signature forces the next update to repaint with the portrait in.
    faces.onReady(() => {
      this.signature = ''
    })
  }

  /** A perk has just done something. */
  lightMark(id: string): void {
    this.lit.set(id, MARK_LIT)
  }

  tickMarks(dt: number): void {
    for (const [id, left] of this.lit) {
      if (left <= dt) this.lit.delete(id)
      else this.lit.set(id, left - dt)
    }
  }

  /** Whether a mark is bright: its perk has just worked, or is ready and waiting. */
  private bright(arsenal: Arsenal, id: string): boolean {
    return this.lit.has(id) || (id === 'packed' && packedReady(arsenal))
  }

  update(
    health: PlayerHealth,
    arsenal: Arsenal,
    expression: Expression = 'neutral',
    clutches: number | null = null,
    label: CountLabel = 'CLUTCHES',
  ): void {
    const def = definition(arsenal)
    const ammo = def.ammo === null ? -1 : arsenal.ammo[def.ammo]
    const signature = [
      Math.ceil(health.hp),
      Math.ceil(health.armour),
      def.id,
      ammo,
      [...arsenal.owned].sort().join(''),
      faceBucket(health),
      expression,
      perkMarks(arsenal)
        .map((id) => `${id}${this.bright(arsenal, id)}`)
        .join(''),
      clutches,
      label,
    ].join('|')

    if (signature === this.signature) return
    this.signature = signature
    this.draw(health, arsenal, expression, clutches, label)
  }

  private draw(
    health: PlayerHealth,
    arsenal: Arsenal,
    expression: Expression,
    clutches: number | null,
    label: CountLabel,
  ): void {
    this.drawSteel()

    // Health turns red under a quarter so the warning is peripheral -- you
    // should not have to read a number to know you are in trouble.
    const critical = health.hp / health.hpMax <= 0.25
    this.drawGauge(SEGMENTS.health, 'HEALTH', CROSS, RED, health.hp, critical ? RED : LIT)
    const armoured = health.armour > 0
    this.drawGauge(
      SEGMENTS.armour,
      'ARMOUR',
      SHIELD,
      css(armoured ? RAMPS.ice[6] : RAMPS.steel[4]),
      health.armour,
      armoured ? LIT : DIM,
    )

    this.drawMarks(perkMarks(arsenal), (id) => this.bright(arsenal, id))
    this.drawFace(faceBucket(health), expression)
    this.drawArms(arsenal, clutches, label)
    this.drawAmmo(arsenal)

    this.quad.texture.needsUpdate = true
  }

  /** The bar itself: an opaque riveted plate to each segment. */
  private drawSteel(): void {
    const ctx = this.quad.ctx
    for (const { x, w } of Object.values(SEGMENTS)) {
      const plate = { x, y: 0, w, h: HUD_HEIGHT }
      fill(ctx, plate, css(RAMPS.steel[3]))
      // Fixed speckle, so the steel is not a flat fill.
      for (let y = 2; y < HUD_HEIGHT - 1; y++) {
        for (let dx = 1; dx < w - 1; dx++) {
          const n = ((x + dx) * 7 + y * 13 + (x + dx) * y) % 23
          if (n === 0) fill(ctx, { x: x + dx, y, w: 1, h: 1 }, css(RAMPS.steel[4]))
          else if (n === 11) fill(ctx, { x: x + dx, y, w: 1, h: 1 }, css(RAMPS.steel[2]))
        }
      }
      bevel(ctx, plate, css(RAMPS.steel[6]), css(RAMPS.steel[1]))
      if (w > SEGMENTS.face.w) {
        for (const rx of [x + 2, x + w - 4]) {
          rivet(ctx, rx, 2)
          rivet(ctx, rx, HUD_HEIGHT - 4)
        }
      }
    }
    fill(ctx, { x: 0, y: 0, w: WIDTH, h: 1 }, css(RAMPS.steel[7]))
  }

  private drawCaption(segment: { x: number; w: number }, text: string): void {
    centred(this.quad.ctx, text, segment.x + segment.w / 2, LABEL_Y, LABEL)
  }

  private drawWell(segment: { x: number; w: number }): Rect {
    const rect = well(segment)
    fill(this.quad.ctx, rect, css(RAMPS.murk[1]))
    bevel(this.quad.ctx, rect, css(RAMPS.steel[0]), css(RAMPS.steel[5]))
    return rect
  }

  private drawGauge(
    segment: { x: number; w: number },
    caption: string,
    icon: string[],
    iconColour: string,
    value: number,
    colour: string,
  ): void {
    const ctx = this.quad.ctx
    this.drawCaption(segment, caption)
    const rect = this.drawWell(segment)
    sprite(ctx, icon, rect.x + ICON_X, FIGURE_Y + (bigHeight - icon.length) / 2, iconColour)
    const text = `${Math.ceil(value)}%`
    drawBig(ctx, text, rect.x + rect.w - FIGURE_RIGHT - measureBig(text), FIGURE_Y, colour)
  }

  /** Three slots, each showing a perk mark of the weapon in hand. */
  private drawMarks(marks: string[], bright: (id: string) => boolean): void {
    const ctx = this.quad.ctx
    for (let i = 0; i < 3; i++) {
      const slot = { x: SEGMENTS.perks.x + 2, y: 5 + i * 13, w: 12, h: 10 }
      fill(ctx, slot, css(RAMPS.murk[1]))
      bevel(ctx, slot, css(RAMPS.steel[0]), css(RAMPS.steel[5]))
      const mark = marks[i]
      if (!mark) continue
      const on = bright(mark)
      fill(
        ctx,
        { x: slot.x + 1, y: slot.y + 1, w: 10, h: 8 },
        on ? css(RAMPS.lime[5]) : css(RAMPS.murk[1]),
      )
      drawMark(ctx, mark, slot.x + 1, slot.y + 1, on ? css(RAMPS.murk[1]) : css(RAMPS.lime[4]))
    }
  }

  private drawArms(arsenal: Arsenal, clutches: number | null, label: CountLabel): void {
    const ctx = this.quad.ctx
    this.drawCaption(SEGMENTS.arms, 'ARMS')
    const rect = this.drawWell(SEGMENTS.arms)

    const left = rect.x + Math.floor((rect.w - (SLOTS * SLOT_PITCH - 1)) / 2)
    const held = definition(arsenal).slot
    const owned = new Set([...arsenal.owned].map((id) => WEAPONS[id].slot))
    for (let slot = 1; slot <= SLOTS; slot++) {
      const box = { x: left + (slot - 1) * SLOT_PITCH, y: WELL_Y + 3, w: SLOT_WIDTH, h: 11 }
      if (slot === held) fill(ctx, box, LIT)
      const colour = slot === held ? css(RAMPS.murk[1]) : owned.has(slot) ? LIT : css(RAMPS.murk[6])
      const melee = Object.values(WEAPONS).some((w) => w.slot === slot && w.melee)
      drawText(ctx, melee ? 'F' : `${slot}`, box.x + 2, box.y + 2, colour)
    }

    // Clutches still to salt, on a level that has them.
    if (clutches !== null) {
      const word = measureText(label)
      const width = word + CLUTCH_GAP + measureText(`${clutches}`)
      const x = rect.x + Math.floor((rect.w - width) / 2)
      drawText(ctx, label, x, CLUTCH_Y, DIM)
      drawText(ctx, `${clutches}`, x + word + CLUTCH_GAP, CLUTCH_Y, clutches > 0 ? BONE : LIT)
    }
  }

  private drawAmmo(arsenal: Arsenal): void {
    const ctx = this.quad.ctx
    const def = definition(arsenal)
    this.drawCaption(SEGMENTS.ammo, def.name.toUpperCase())
    const rect = this.drawWell(SEGMENTS.ammo)

    const icon = AMMO_ICONS[def.ammo ?? (def.melee ? 'saw' : 'none')]
    sprite(ctx, icon.rows, rect.x + ICON_X, WELL_Y + 7, css(icon.colour))

    const count = def.ammo === null ? null : arsenal.ammo[def.ammo]
    const text = count === null ? '--' : `${count}`
    const x = rect.x + rect.w - FIGURE_RIGHT - measureBig(text)
    drawBig(ctx, text, x, WELL_Y + 5, count === 0 ? RED : BONE)

    if (def.ammo === null || count === null) return
    const bar = { x: rect.x + 3, y: WELL_Y + 20, w: rect.w - 6, h: 4 }
    fill(ctx, bar, css(RAMPS.murk[4]))
    const filled = Math.ceil((bar.w * count) / arsenal.ammoMax[def.ammo])
    fill(ctx, { ...bar, w: filled }, LIT)
  }

  /**
   * Blit one frame of the sheet into a bevelled frame.
   *
   * Draws the frame regardless of whether the sheet has arrived, so the HUD
   * layout does not jump when it does.
   */
  private drawFace(bucket: number, expression: Expression): void {
    const ctx = this.quad.ctx
    frame(ctx, FACE_X, FACE_Y, FRAME_WIDTH, FRAME_HEIGHT)

    const sheet = this.faces.image
    if (!sheet) return

    const { x: sx, y: sy } = frameOffset(bucket, expression)
    // Nearest-neighbour: imageSmoothingEnabled off, or the browser resamples
    // and the portrait goes soft against a hard-pixelated world.
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(
      sheet,
      sx,
      sy,
      FRAME_WIDTH,
      FRAME_HEIGHT,
      FACE_X,
      FACE_Y,
      FRAME_WIDTH,
      FRAME_HEIGHT,
    )
  }

  dispose(): void {
    this.quad.dispose()
  }
}
