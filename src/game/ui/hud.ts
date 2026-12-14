import * as THREE from 'three'
import { drawText, measureText } from './font.ts'
import { FaceSheet, FRAME_HEIGHT, FRAME_WIDTH, frameOffset, type Expression } from './face.ts'
import { KEY_COLOURS } from '../data/palette.ts'
import { faceBucket, type PlayerHealth } from '../player/health.ts'
import type { Arsenal } from '../weapons/arsenal.ts'
import { definition } from '../weapons/arsenal.ts'

/**
 * The status bar, drawn to a canvas and blitted into the 320x200 target.
 *
 * Into the render target rather than as DOM, for the same reason the crosshair
 * is: a DOM HUD draws at the display's real resolution and puts crisp text
 * under a chunky world. This is redrawn only when something it shows actually
 * changes -- health, ammo, weapon, keys -- because repainting a canvas and
 * re-uploading the texture every frame for a number that changes twice a
 * minute is pure waste.
 */

const WIDTH = 320
// Tall enough for the 32px portrait plus its frame.
export const HUD_HEIGHT = 46

/**
 * The two text rows: small dim captions, big values under them.
 *
 * Named and shared because they were not. The ammo count sat seven pixels
 * higher than the health and armour figures beside it, which nothing showed
 * until a weapon turned up with a name long enough to reach across -- "THE
 * GRINDER" ran straight through the digits. Both columns now sit on the same
 * two baselines by construction, and `hud.test.ts` holds them apart.
 */
export const LABEL_Y = 9
export const VALUE_Y = 22
/** The clutch count sits in the gap between the portrait and the weapon. */
export const CLUTCH_X = 184
const LIME = '#54e508'
const DIM = '#2c7a06'
const RED = '#c8341a'
const BONE = '#e8e4d8'

export class Hud {
  readonly mesh: THREE.Mesh
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly texture: THREE.CanvasTexture
  /** What was last drawn, so an unchanged HUD is not redrawn. */
  private signature = ''
  private readonly faces = new FaceSheet()

  constructor() {
    this.canvas = document.createElement('canvas')
    this.canvas.width = WIDTH
    this.canvas.height = HUD_HEIGHT
    const ctx = this.canvas.getContext('2d')
    if (!ctx) throw new Error('2d context unavailable')
    this.ctx = ctx

    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.magFilter = THREE.NearestFilter
    this.texture.minFilter = THREE.NearestFilter
    this.texture.generateMipmaps = false
    this.texture.colorSpace = THREE.SRGBColorSpace

    // A unit quad; the HUD camera is orthographic over 0..1, so this maps
    // straight onto the bottom strip of the screen.
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false }),
    )
    const barHeight = HUD_HEIGHT / 200
    this.mesh.scale.set(1, barHeight, 1)
    this.mesh.position.set(0.5, barHeight / 2, 0)

    // The sheet decodes after the first frames have already drawn. Clearing
    // the signature forces the next update to repaint with the portrait in.
    this.faces.onReady(() => {
      this.signature = ''
    })
  }

  update(
    health: PlayerHealth,
    arsenal: Arsenal,
    keys: Set<string>,
    expression: Expression = 'neutral',
    clutches: number | null = null,
  ): void {
    const def = definition(arsenal)
    const ammo = def.ammo === null ? -1 : arsenal.ammo[def.ammo]
    const signature = [
      Math.ceil(health.hp),
      Math.ceil(health.armour),
      def.id,
      ammo,
      faceBucket(health),
      expression,
      [...keys].sort().join(''),
      clutches,
    ].join('|')

    if (signature === this.signature) return
    this.signature = signature
    this.draw(health, arsenal, keys, expression, clutches)
  }

  private draw(
    health: PlayerHealth,
    arsenal: Arsenal,
    keys: Set<string>,
    expression: Expression,
    clutches: number | null,
  ): void {
    const ctx = this.ctx
    ctx.clearRect(0, 0, WIDTH, HUD_HEIGHT)

    ctx.fillStyle = 'rgba(6, 10, 4, 0.82)'
    ctx.fillRect(0, 0, WIDTH, HUD_HEIGHT)
    ctx.fillStyle = DIM
    ctx.fillRect(0, 0, WIDTH, 1)

    // Health, left. Turns red under a quarter so the warning is peripheral --
    // you should not have to read a number to know you are in trouble.
    const critical = health.hp / health.hpMax <= 0.25
    drawText(ctx, 'HEALTH', 8, LABEL_Y, DIM, 1)
    drawText(ctx, `${Math.ceil(health.hp)}%`, 8, VALUE_Y, critical ? RED : LIME, 2)

    // Armour, next along, dimmed to nothing when there is none.
    drawText(ctx, 'ARMOUR', 70, LABEL_Y, DIM, 1)
    drawText(ctx, `${Math.ceil(health.armour)}%`, 70, VALUE_Y, health.armour > 0 ? LIME : DIM, 2)

    this.drawFace(faceBucket(health), expression, 142, 4)

    // Keys, as three small pips. Present ones light up.
    //
    // Colours come from the shared table rather than being written out here,
    // so the pip and the card lying on the cellar floor cannot drift apart.
    Object.entries(KEY_COLOURS).forEach(([name, colour], i) => {
      ctx.fillStyle = keys.has(name) ? `#${colour.toString(16).padStart(6, '0')}` : '#1d2a16'
      ctx.fillRect(128, 10 + i * 10, 6, 6)
    })

    // Clutches still to salt, on a level that has them.
    if (clutches !== null) {
      drawText(ctx, 'CLUTCHES', CLUTCH_X, LABEL_Y, DIM, 1)
      drawText(ctx, `${clutches}`, CLUTCH_X, VALUE_Y, clutches > 0 ? BONE : LIME, 2)
    }

    // Weapon and ammo, right-aligned so the numbers do not jump about as they
    // change width.
    const def = definition(arsenal)
    const name = def.name.toUpperCase()
    drawText(ctx, name, WIDTH - 8 - measureText(name, 1), LABEL_Y, DIM, 1)

    const ammoText = def.ammo === null ? '--' : `${arsenal.ammo[def.ammo]}`
    const empty = def.ammo !== null && arsenal.ammo[def.ammo] <= 0
    drawText(ctx, ammoText, WIDTH - 8 - measureText(ammoText, 2), VALUE_Y, empty ? RED : BONE, 2)

    this.texture.needsUpdate = true
  }

  /**
   * Blit one frame of the sheet, with a recessed border around it.
   *
   * Draws the border regardless of whether the sheet has arrived, so the HUD
   * layout does not jump when it does.
   */
  private drawFace(bucket: number, expression: Expression, x: number, y: number): void {
    const ctx = this.ctx
    ctx.fillStyle = '#0d1408'
    ctx.fillRect(x - 2, y - 2, FRAME_WIDTH + 4, FRAME_HEIGHT + 4)
    ctx.fillStyle = DIM
    ctx.fillRect(x - 2, y - 2, FRAME_WIDTH + 4, 1)
    ctx.fillRect(x - 2, y + FRAME_HEIGHT + 1, FRAME_WIDTH + 4, 1)
    ctx.fillRect(x - 2, y - 2, 1, FRAME_HEIGHT + 4)
    ctx.fillRect(x + FRAME_WIDTH + 1, y - 2, 1, FRAME_HEIGHT + 4)

    const sheet = this.faces.image
    if (!sheet) return

    const { x: sx, y: sy } = frameOffset(bucket, expression)
    // Nearest-neighbour: imageSmoothingEnabled off, or the browser resamples
    // and the portrait goes soft against a hard-pixelated world.
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(sheet, sx, sy, FRAME_WIDTH, FRAME_HEIGHT, x, y, FRAME_WIDTH, FRAME_HEIGHT)
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.texture.dispose()
  }
}
