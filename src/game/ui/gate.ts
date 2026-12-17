import * as THREE from 'three'
import { canvasQuad, type CanvasQuad } from './canvas.ts'
import { FRAME_HEIGHT, FRAME_WIDTH, frameOffset, type FaceSheet } from './face.ts'
import { centred, css, frame, plate, PLATES } from './paint.ts'
import { RAMPS } from '../data/palette.ts'
import { causeLine } from '../player/cause.ts'
import { summaryLines, type RunSummary } from '../run.ts'

/**
 * The screens that wait for a click: the title, which is also what shows
 * whenever the mouse is released, and the death and win screens, which end a run.
 *
 * Painted into the 320x200 target like everything else on screen, so their
 * type has the world's pixels.
 */

export type Gate = 'title' | 'death' | 'win' | 'loading'

const WIDTH = 320
const HEIGHT = 200
const MIDDLE = WIDTH / 2

export const TITLE_WORDS = ['SALT', 'SHAKER']
export const TITLE_PROMPT = 'CLICK TO PLAY'
export const TITLE_KEYS = [
  'WASD MOVE · MOUSE LOOK · CLICK FIRE',
  'E / SPACE OPEN DOORS · SHIFT RUN · ESC RELEASE',
  '1 SHAKER · 2 GRINDER · 3 SPRINKLER',
  '4 ICE MELTER · 5 SALT LICK · F SALT SAW',
  'WHEEL SWAP · M MUSIC · [ ] VOLUME',
]
/** Under the keys while developer mode is on, and nowhere while it is off. */
export const DEVELOPER_KEYS = 'DEVELOPER MODE · TAB MENU · P SCREENSHOT'
export const LOADING_WORD = 'LOADING'
export const DEATH_WORDS = ['YOU HAVE BEEN', 'SALTED']
export const DEATH_PROMPT = 'CLICK TO START A NEW RUN'
export const WIN_WORDS = ['EVERY SLUG', 'SALTED']
export const WIN_PROMPT = 'CLICK TO START A NEW RUN'

/** Where the title's keys start, and how far apart they sit. */
export const KEYS_Y = 132
export const KEYS_PITCH = 11

/** Where the run's lines start under the banner, how far apart they sit, and the prompt below them. */
export const SUMMARY_Y = 104
export const SUMMARY_PITCH = 9
export const PROMPT_Y = 184

/** Seconds the title's prompt stays lit, and then dark. */
const BLINK = 0.55

/** One colour to each row of the glyph, light at the top. */
const shade = (top: string, middle: string, bottom: string) => [
  top,
  top,
  middle,
  middle,
  middle,
  bottom,
  bottom,
]
const TITLE_SHADE = shade(css(RAMPS.lime[5]), css(RAMPS.lime[4]), css(RAMPS.lime[3]))
const DEATH_SHADE = shade('#f0764a', '#e04a2a', '#b02c14')
const WIN_SHADE = shade(css(RAMPS.lamp[5]), css(RAMPS.lamp[4]), css(RAMPS.lamp[3]))

export class GateScreen {
  readonly mesh: THREE.Mesh
  private readonly quad: CanvasQuad
  private signature = ''
  private clock = 0
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  constructor(private readonly faces: FaceSheet) {
    this.quad = canvasQuad(WIDTH, HEIGHT)
    this.mesh = this.quad.mesh
    this.mesh.position.set(0.5, 0.5, 0)
    // Over the tally, which a released mouse can leave standing underneath.
    this.mesh.renderOrder = 20
    this.mesh.visible = false
    faces.onReady(() => {
      this.signature = ''
    })
  }

  /** `summary` is what the death and win screens say about the run. */
  show(gate: Gate | null, dt: number, summary: RunSummary | null = null, developer = false): void {
    this.mesh.visible = gate !== null
    if (gate === null) return

    this.clock += dt
    const lit = this.still || this.clock % (BLINK * 2) < BLINK
    const lines = summary ? summaryLines(summary) : []
    const signature =
      gate === 'loading'
        ? 'loading'
        : gate === 'title'
          ? `title|${lit}|${developer}`
          : [gate, summary?.cause ?? '', ...lines].join('|')
    if (signature === this.signature) return
    this.signature = signature

    this.quad.ctx.clearRect(0, 0, WIDTH, HEIGHT)
    if (gate === 'loading') this.drawLoading()
    else if (gate === 'title') this.drawTitle(lit, developer)
    else this.drawEnd(gate, lines, causeLine(summary?.cause ?? null))
    this.quad.texture.needsUpdate = true
  }

  /** Opaque: it is up for the frame before a level builds, which can take most of a second. */
  private drawLoading(): void {
    const ctx = this.quad.ctx
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)
    centred(ctx, LOADING_WORD, MIDDLE, 92, css(RAMPS.lime[4]), 2)
  }

  private drawTitle(lit: boolean, developer: boolean): void {
    const ctx = this.quad.ctx
    // Far more opaque than it looks: the layer blends in linear light.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.93)'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)

    TITLE_WORDS.forEach((word, i) =>
      this.banner(word, 16 + i * 41, TITLE_SHADE, css(RAMPS.lime[1])),
    )
    plate(ctx, TITLE_PROMPT, MIDDLE, 103, PLATES.green, { showText: lit })
    TITLE_KEYS.forEach((line, i) =>
      centred(ctx, line, MIDDLE, KEYS_Y + i * KEYS_PITCH, css(RAMPS.salt[3])),
    )
    if (developer) {
      const y = KEYS_Y + TITLE_KEYS.length * KEYS_PITCH
      centred(ctx, DEVELOPER_KEYS, MIDDLE, y, css(RAMPS.lamp[4]))
    }
  }

  /** The death and win screens: one layout, with the run set out under the banner. */
  private drawEnd(gate: 'death' | 'win', lines: string[], lead: string): void {
    const ctx = this.quad.ctx
    const won = gate === 'win'
    ctx.fillStyle = won ? 'rgba(0, 24, 0, 0.9)' : 'rgba(48, 0, 0, 0.88)'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)

    const x = MIDDLE - FRAME_WIDTH / 2
    const y = 6
    frame(ctx, x, y, FRAME_WIDTH, FRAME_HEIGHT)
    const sheet = this.faces.image
    if (sheet) {
      const face = frameOffset(won ? 0 : 5, 'neutral')
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(
        sheet,
        face.x,
        face.y,
        FRAME_WIDTH,
        FRAME_HEIGHT,
        x,
        y,
        FRAME_WIDTH,
        FRAME_HEIGHT,
      )
    }

    const words = won ? WIN_WORDS : DEATH_WORDS
    const colours = won ? WIN_SHADE : DEATH_SHADE
    centred(ctx, won ? words[0] : lead, MIDDLE, 52, colours, 2)
    this.banner(words[1], 66, colours, won ? '#0a2a04' : '#3a0a04')
    lines.forEach((line, i) =>
      centred(ctx, line, MIDDLE, SUMMARY_Y + i * SUMMARY_PITCH, css(RAMPS.salt[3])),
    )
    plate(ctx, won ? WIN_PROMPT : DEATH_PROMPT, MIDDLE, PROMPT_Y, won ? PLATES.gold : PLATES.red)
  }

  /** Block letters with a drop shadow. */
  private banner(text: string, y: number, colours: string[], shadow: string): void {
    const ctx = this.quad.ctx
    centred(ctx, text, MIDDLE + 2, y + 2, shadow, 5)
    centred(ctx, text, MIDDLE, y, colours, 5)
  }

  dispose(): void {
    this.quad.dispose()
  }
}
