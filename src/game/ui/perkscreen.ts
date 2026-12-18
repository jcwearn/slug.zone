import * as THREE from 'three'
import { canvasQuad, type CanvasQuad } from './canvas.ts'
import { drawText, measureText } from './font.ts'
import { drawMark } from './marks.ts'
import { bevel, centred, css, fill, plate, PLATES } from './paint.ts'
import { perksOnOffer, type PerkChoice } from './perkchoice.ts'
import { heldPerks, partnerLine, PERK_BY_ID, PLACES, type Perk } from '../weapons/perks.ts'
import { RAMPS } from '../data/palette.ts'
import { WEAPONS } from '../weapons/definitions.ts'

/**
 * The screen a perk chest puts up: three cards, one lit, over a dark picture.
 * Painted into the 320x200 target like every other screen, so its type has the
 * world's pixels.
 */

const WIDTH = 320
const HEIGHT = 200
const MIDDLE = WIDTH / 2

export const CARD_WIDTH = 96
export const CARD_GAP = 6
export const CARD_TOP = 24
export const CARD_HEIGHT = 138
export const PERK_TITLE = 'CHOOSE A PERK'
export const PERK_PROMPT = 'ENTER OR CLICK TO TAKE'
export const PERK_HINT = '1 2 3 PICK · A D / ARROWS / WHEEL / MOUSE MOVE'

const LIME = css(RAMPS.lime[5])
const DIM = css(RAMPS.lime[3])
const BONE = '#e8e4d8'
const MUTED = css(RAMPS.salt[3])
const CARD = css(RAMPS.murk[1])
const LIT_CARD = css(RAMPS.murk[3])
/** Inside a card, clear of its edge on both sides. */
const TEXT_WIDTH = CARD_WIDTH - 8

/** The left edge of each card when `count` of them are laid in a row. */
export const cardX = (count: number, i: number): number =>
  Math.round(MIDDLE - (count * CARD_WIDTH + (count - 1) * CARD_GAP) / 2) +
  i * (CARD_WIDTH + CARD_GAP)

/** Rows of a perk's description are this far apart. */
export const TEXT_PITCH = 9

/** What a perk does, wrapped to fit inside its card. */
export const body = (perk: Perk): string[] => wrap(perk.text.join(' '), TEXT_WIDTH)

/** Break `text` into lines no wider than `width`, on spaces and after hyphens. */
export function wrap(text: string, width: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.replace(/-/g, '- ').split(' ').filter(Boolean)) {
    const glue = line.endsWith('-') ? '' : ' '
    const next = line ? `${line}${glue}${word}` : word
    if (line && measureText(next) > width) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  return lines
}

/** First row of a card's description, from the card's top. */
export const BODY_Y = 61

/**
 * The amber lines at the foot of a card: WITH and the held partner's name, then what the two do
 * together. `top` is the first row's y; `named` is how many rows hold the name. Null with no partner held.
 */
export function withRows(
  held: ReadonlySet<string>,
  perk: Perk,
): { rows: string[]; named: number; top: number } | null {
  const partner = partnerLine(held, perk.id)
  if (!partner) return null
  const said = wrap(partner.text, TEXT_WIDTH)
  const rows = [
    ...wrap(`WITH ${PERK_BY_ID.get(partner.id)!.name.toUpperCase()}`, TEXT_WIDTH),
    ...said,
  ]
  return {
    rows,
    named: rows.length - said.length,
    top: CARD_TOP + CARD_HEIGHT - 3 - rows.length * TEXT_PITCH,
  }
}

export class PerkScreen {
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

  show(choice: PerkChoice | null, held: ReadonlySet<string> = new Set()): void {
    this.mesh.visible = choice !== null
    if (!choice) return
    const signature = `${choice.ids.join(',')}|${choice.lit}|${[...held].join(',')}`
    if (signature === this.signature) return
    this.signature = signature

    const ctx = this.quad.ctx
    ctx.clearRect(0, 0, WIDTH, HEIGHT)
    // Far more opaque than it looks: the layer blends in linear light.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.93)'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)
    centred(ctx, PERK_TITLE, MIDDLE, 5, [LIME, LIME, LIME, DIM, DIM, DIM, DIM], 2)

    const perks = perksOnOffer(choice)
    perks.forEach((perk, i) => {
      const x = cardX(perks.length, i)
      const box = { x, y: CARD_TOP, w: CARD_WIDTH, h: CARD_HEIGHT }
      const lit = i === choice.lit
      fill(ctx, box, lit ? LIT_CARD : CARD)
      bevel(ctx, box, lit ? LIME : DIM, lit ? LIME : DIM)
      if (lit)
        bevel(ctx, { x: x + 1, y: CARD_TOP + 1, w: CARD_WIDTH - 2, h: CARD_HEIGHT - 2 }, DIM, DIM)

      const middle = x + CARD_WIDTH / 2
      drawText(ctx, `${i + 1}`, x + 5, CARD_TOP + 5, lit ? BONE : MUTED)
      drawMark(ctx, perk.id, middle - 15, CARD_TOP + 6, lit ? LIME : css(RAMPS.lime[4]), 3)
      // The weapon's places on the status bar, with what is held in them already.
      const has = heldPerks(held).filter((p) => p.weapon === perk.weapon)
      for (let k = 0; k < PLACES; k++) {
        const slot = { x: x + CARD_WIDTH - 15, y: CARD_TOP + 4 + k * 11, w: 12, h: 10 }
        fill(ctx, slot, css(RAMPS.murk[0]))
        bevel(ctx, slot, DIM, DIM)
        if (has[k]) drawMark(ctx, has[k].id, slot.x + 1, slot.y + 1, BONE)
      }
      centred(
        ctx,
        WEAPONS[perk.weapon].name.replace(/^THE /i, '').toUpperCase(),
        middle - 4,
        CARD_TOP + 36,
        DIM,
      )
      centred(ctx, perk.name.toUpperCase(), middle, CARD_TOP + 48, lit ? LIME : BONE)
      const lines = body(perk)
      lines.forEach((line, k) =>
        centred(ctx, line, middle, CARD_TOP + BODY_Y + k * TEXT_PITCH, MUTED),
      )
      const partner = withRows(held, perk)
      if (partner) {
        partner.rows.forEach((line, k) =>
          centred(
            ctx,
            line,
            middle,
            partner.top + k * TEXT_PITCH,
            css(RAMPS.lamp[k < partner.named ? 5 : 4]),
          ),
        )
      }
    })

    plate(ctx, PERK_PROMPT, MIDDLE, 167, PLATES.green)
    centred(ctx, PERK_HINT, MIDDLE, 186, MUTED)
    this.quad.texture.needsUpdate = true
  }

  dispose(): void {
    this.quad.dispose()
  }
}
