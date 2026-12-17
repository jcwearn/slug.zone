import * as THREE from 'three'
import { canvasQuad, type CanvasQuad } from './canvas.ts'
import { FRAME_HEIGHT, FRAME_WIDTH, frameOffset, type FaceSheet } from './face.ts'
import { centred, css, fill, frame, plate, PLATES, sprite } from './paint.ts'
import { drawText } from './font.ts'
import {
  BACK_PLATE,
  CARRY_ON,
  HINT_Y,
  KEYS_COLUMN_PITCH,
  KEYS_COLUMN_Y,
  KEYS_COLUMNS,
  KEYS_HEAD_Y,
  KEYS_HINT,
  KEYS_LEFT,
  KEYS_RIGHT,
  MIDDLE as PAGE_MIDDLE,
  PAUSE_PLATE_Y,
  PAUSE_WORDS,
  ROW_LEFT,
  ROW_PITCH,
  ROW_RIGHT,
  ROWS,
  ROWS_Y,
  SETTINGS_PLATE,
  SETTINGS_WORDS,
  TITLE_PLAY_Y,
  TITLE_SETTINGS_Y,
  VALUE_LEFT,
  VALUE_MIDDLE,
  plateRect,
  rowReadout,
  type GateMenu,
} from './pausemenu.ts'
import type { Settings } from '../save/settings.ts'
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

export type Gate = 'title' | 'pause' | 'death' | 'win' | 'loading'

/** What the pause screen and the title's settings page read from the game. */
export interface MenuView {
  menu: GateMenu
  settings: Settings
  musicOn: boolean
  /** On, off, or null where the browser has no full screen. */
  fullscreen: boolean | null
  /** Whether a click would be given the mouse yet. */
  ready: boolean
  /** The run and level, for the pause screen. */
  runLine: string
}

const WIDTH = 320
const HEIGHT = 200
const MIDDLE = WIDTH / 2

export const TITLE_WORDS = ['SALT', 'SHAKER']
export const TITLE_PROMPT = 'CLICK TO PLAY'
export const TITLE_KEYS = [
  'WASD MOVE · MOUSE LOOK · CLICK FIRE',
  'E / SPACE OPEN DOORS · SHIFT RUN · ESC PAUSE',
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
export const KEYS_Y = 134
export const KEYS_PITCH = 10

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

const LIME = css(RAMPS.lime[5])
const BONE = '#e8e4d8'
const MUTED = css(RAMPS.salt[3])
const BAR = css(RAMPS.murk[3])
const ARROW_LEFT = ['..#', '.##', '###', '.##', '..#']
const ARROW_RIGHT = ['#..', '##.', '###', '##.', '#..']

/** Everything the settings page paints that can change, for the redraw check. */
function menuSignature(view: MenuView): string {
  const rows = ROWS.map((row) => rowReadout(view.settings, row.id, view))
  return [view.menu.lit, view.ready, view.runLine, ...rows.map((r) => `${r.text}${r.fill}`)].join(
    '|',
  )
}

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
  show(
    gate: Gate | null,
    dt: number,
    summary: RunSummary | null = null,
    developer = false,
    view: MenuView | null = null,
  ): void {
    this.mesh.visible = gate !== null
    if (gate === null) return

    this.clock += dt
    const lit = this.still || this.clock % (BLINK * 2) < BLINK
    const lines = summary ? summaryLines(summary) : []
    const page = view && (gate === 'pause' || view.menu.page === 'settings') ? view : null
    const signature =
      gate === 'loading'
        ? 'loading'
        : gate === 'title' && !page
          ? `title|${lit}|${developer}|${view?.menu.lit ?? 0}`
          : gate === 'title' || gate === 'pause'
            ? `${gate}|${lit}|${page ? menuSignature(page) : ''}`
            : [gate, summary?.cause ?? '', ...lines].join('|')
    if (signature === this.signature) return
    this.signature = signature

    this.quad.ctx.clearRect(0, 0, WIDTH, HEIGHT)
    if (gate === 'loading') this.drawLoading()
    else if (page) this.drawSettings(gate === 'pause' ? 'pause' : 'title', lit, page)
    else if (gate === 'title') this.drawTitle(lit, developer, view?.menu.lit === 1)
    else if (gate === 'pause') return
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

  private drawTitle(lit: boolean, developer: boolean, settingsLit = false): void {
    const ctx = this.quad.ctx
    // Far more opaque than it looks: the layer blends in linear light.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.93)'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)

    TITLE_WORDS.forEach((word, i) =>
      this.banner(word, 16 + i * 41, TITLE_SHADE, css(RAMPS.lime[1])),
    )
    plate(ctx, TITLE_PROMPT, MIDDLE, TITLE_PLAY_Y, PLATES.green, { showText: lit })
    plate(ctx, SETTINGS_PLATE, MIDDLE, TITLE_SETTINGS_Y, settingsLit ? PLATES.gold : PLATES.salt)
    TITLE_KEYS.forEach((line, i) =>
      centred(ctx, line, MIDDLE, KEYS_Y + i * KEYS_PITCH, css(RAMPS.salt[3])),
    )
    if (developer) {
      const y = KEYS_Y + TITLE_KEYS.length * KEYS_PITCH
      centred(ctx, DEVELOPER_KEYS, MIDDLE, y, css(RAMPS.lamp[4]))
    }
  }

  /**
   * The pause screen, and the title's settings page, which differ only in the
   * heading, the run line and what the top plate does.
   */
  private drawSettings(kind: 'pause' | 'title', blinkLit: boolean, view: MenuView): void {
    const ctx = this.quad.ctx
    // Far more opaque than it looks: the layer blends in linear light.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.93)'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)

    const words = kind === 'pause' ? PAUSE_WORDS : SETTINGS_WORDS
    centred(ctx, words, PAGE_MIDDLE + 1, 5, css(RAMPS.lime[1]), 3)
    centred(ctx, words, PAGE_MIDDLE, 4, TITLE_SHADE, 3)
    if (kind === 'pause') centred(ctx, view.runLine, PAGE_MIDDLE, 28, css(RAMPS.salt[3]))

    const top = kind === 'pause' ? CARRY_ON : BACK_PLATE
    // Steady and plain until a click can be given the mouse, so the wait is seen.
    const waiting = kind === 'pause' && !view.ready
    plate(ctx, top, PAGE_MIDDLE, PAUSE_PLATE_Y, waiting ? PLATES.salt : PLATES.green, {
      showText: waiting || blinkLit,
    })
    if (view.menu.lit === 0)
      this.marker(plateRect(top, PAGE_MIDDLE, PAUSE_PLATE_Y).x - 6, PAUSE_PLATE_Y + 4)

    ROWS.forEach((row, i) => {
      const y = ROWS_Y + i * ROW_PITCH
      const lit = view.menu.lit === i + 1
      if (lit) {
        fill(ctx, { x: ROW_LEFT, y: y - 1, w: ROW_RIGHT - ROW_LEFT, h: ROW_PITCH }, BAR)
        this.marker(ROW_LEFT + 1, y)
      }
      drawText(ctx, row.name, ROW_LEFT + 8, y, lit ? LIME : BONE)
      const read = rowReadout(view.settings, row.id, view)
      if (read.fill === null) {
        drawText(ctx, read.text, VALUE_LEFT + 8, y, read.text === 'ON' ? LIME : MUTED)
        return
      }
      sprite(ctx, ARROW_LEFT, VALUE_LEFT, y + 1, MUTED)
      sprite(ctx, ARROW_RIGHT, VALUE_MIDDLE, y + 1, MUTED)
      const bar = { x: VALUE_LEFT + 8, y: y + 2, w: 40, h: 3 }
      fill(ctx, bar, css(RAMPS.murk[3]))
      fill(ctx, { ...bar, w: Math.round(bar.w * read.fill) }, LIME)
      drawText(ctx, read.text, VALUE_MIDDLE + 8, y, BONE)
    })

    drawText(ctx, 'KEYS', KEYS_COLUMNS[0], KEYS_HEAD_Y, css(RAMPS.lime[3]))
    ;[KEYS_LEFT, KEYS_RIGHT].forEach((column, c) =>
      column.forEach((line, i) =>
        drawText(
          ctx,
          line,
          KEYS_COLUMNS[c],
          KEYS_COLUMN_Y + i * KEYS_COLUMN_PITCH,
          css(RAMPS.salt[3]),
        ),
      ),
    )
    centred(ctx, KEYS_HINT, PAGE_MIDDLE, HINT_Y, MUTED)
  }

  /** A small arrow showing where the light is. */
  private marker(x: number, y: number): void {
    sprite(this.quad.ctx, ARROW_RIGHT, x, y + 1, LIME)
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
