import * as THREE from 'three'
import { canvasQuad, type CanvasQuad } from './canvas.ts'
import { measureText } from './font.ts'
import { bevel, centred, css, fill, plate, PLATES } from './paint.ts'
import { perksOnOffer, type PerkChoice } from './perkchoice.ts'
import type { Perk } from '../weapons/perks.ts'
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
export const CARD_TOP = 40
export const CARD_HEIGHT = 108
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

  show(choice: PerkChoice | null): void {
    this.mesh.visible = choice !== null
    if (!choice) return
    const signature = `${choice.ids.join(',')}|${choice.lit}`
    if (signature === this.signature) return
    this.signature = signature

    const ctx = this.quad.ctx
    ctx.clearRect(0, 0, WIDTH, HEIGHT)
    // Far more opaque than it looks: the layer blends in linear light.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.93)'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)
    centred(ctx, PERK_TITLE, MIDDLE, 16, [LIME, LIME, LIME, DIM, DIM, DIM, DIM], 2)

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
      centred(ctx, `${i + 1}`, middle, CARD_TOP + 6, lit ? BONE : MUTED, 2)
      centred(
        ctx,
        WEAPONS[perk.weapon].name.replace(/^THE /i, '').toUpperCase(),
        middle,
        CARD_TOP + 26,
        DIM,
      )
      const name = wrap(perk.name.toUpperCase(), TEXT_WIDTH)
      name.forEach((line, k) =>
        centred(ctx, line, middle, CARD_TOP + 40 + k * 10, lit ? LIME : BONE),
      )
      const top = CARD_TOP + 40 + name.length * 10 + 8
      body(perk).forEach((line, k) => centred(ctx, line, middle, top + k * TEXT_PITCH, MUTED))
    })

    plate(ctx, PERK_PROMPT, MIDDLE, 160, PLATES.green)
    centred(ctx, PERK_HINT, MIDDLE, 180, MUTED)
    this.quad.texture.needsUpdate = true
  }

  dispose(): void {
    this.quad.dispose()
  }
}
