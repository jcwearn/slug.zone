import * as THREE from 'three'
import { isExplored, type Explored } from '../world/explored.ts'
import type { Level } from '../world/level.ts'

/**
 * The automap in the corner, drawn only where the player has been.
 *
 * Deliberately not a radar. Creatures and items are never plotted: knowing the
 * shape of a room you have walked through is a memory aid, but knowing what is
 * standing in the next one is a different game. An egg clutch is the exception,
 * marked once its cell has been seen, because the way out waits for it and it
 * never moves.
 *
 * Secret walls are drawn as the wall they are pretending to be, for the same
 * reason the use prompt says nothing about them.
 */

const SCREEN_WIDTH = 320
const SCREEN_HEIGHT = 200
/** Largest the map may grow in either axis, in screen pixels. */
export const MAX_SPAN = 66
const MARGIN = 4
/** Clear of the message plate along the top. */
const TOP = 18
/** Clear canvas round the map, for the outline of its outermost cells. */
export const FRAME = 3

const UNSEEN = 'rgba(0, 0, 0, 0)'
const WALL = '#2c7a06'
const FLOOR = '#0e2405'
/** A cleared room's floor, lifted from the rest so what is done reads at a glance. */
const CLEARED = '#1f6a3c'
const EXIT = '#54e508'
const DOOR = '#a8783c'
/** Gold for what stands between the player and the way out. */
const OBJECTIVE = '#d0b23a'
const PLAYER = '#e8e4d8'
const OUTLINE = '#050804'

export interface MinimapLayout {
  /** Whole screen pixels per grid cell. */
  scale: number
  /** Canvas size, in screen pixels. */
  width: number
  height: number
}

/**
 * How big the map is for a level of this many cells.
 *
 * Pure, and exported, so `level.test.ts` can assert per level that the automap
 * actually fits on a 320x200 screen. `scale` has a floor of 2 -- at one pixel
 * a wall and the corridor beside it are the same line -- and that floor beats
 * MAX_SPAN, so any level wider or taller than 33 cells produces a canvas that
 * overhangs the screen. E1M1 is 20x17 and never came close, so nothing caught
 * it; the first genuinely large level would have, silently and in the corner.
 */
export function minimapLayout(cells: { width: number; height: number }): MinimapLayout {
  // Whole pixels per cell, or the grid shimmers as it scales.
  const scale = Math.max(2, Math.min(5, Math.floor(MAX_SPAN / Math.max(cells.width, cells.height))))
  return { scale, width: cells.width * scale, height: cells.height * scale }
}

export class Minimap {
  readonly mesh: THREE.Mesh
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private texture: THREE.CanvasTexture
  private scale: number
  private signature = ''

  constructor(level: Level) {
    const { scale, width, height } = minimapLayout(level)
    this.scale = scale

    this.canvas = document.createElement('canvas')
    this.canvas.width = width + FRAME * 2
    this.canvas.height = height + FRAME * 2
    const ctx = this.canvas.getContext('2d')
    if (!ctx) throw new Error('2d context unavailable')
    this.ctx = ctx

    this.texture = this.makeTexture()

    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false }),
    )
    this.place(width, height)
  }

  /**
   * Re-fit for a different level.
   *
   * The canvas, the scale and the quad are all sized from the level, so a
   * Minimap reused across levels of different dimensions fails silently rather
   * than loudly: a bigger level draws off the edge of its own canvas and the
   * far corner of the map is simply never charted, a smaller one leaves an
   * oversized quad parked in the corner.
   *
   * Rebuilding the whole `ScreenLayer` per level would also work and is worse:
   * `ui/face.ts` loads its portrait sheet through a fresh `new Image()` per
   * instance, so the HUD face would blank on every level change until the
   * decode landed.
   */
  resize(level: Level): void {
    const { scale, width, height } = minimapLayout(level)
    this.scale = scale
    this.canvas.width = width + FRAME * 2
    this.canvas.height = height + FRAME * 2

    // A NEW texture, not the same one pointed at a resized canvas.
    //
    // three.js allocates a texture's GPU storage once, with `texStorage2D`,
    // and that allocation is immutable -- every later upload is a
    // `texSubImage2D` into it. So a texture first uploaded at E1M1's 60x51
    // could never show E1M5's 64x40: the upload is wider than the allocation,
    // the call fails, and the map freezes on whatever was in it. E1M2, E1M3
    // and E1M4 all happen to fit INSIDE 60x51, which is why the nest was the
    // only level anyone saw it on, and why "the automap fits on the screen"
    // passed for all five.
    const material = this.mesh.material as THREE.MeshBasicMaterial
    this.texture.dispose()
    this.texture = this.makeTexture()
    material.map = this.texture
    material.needsUpdate = true

    this.place(width, height)
    // The signature encodes positions in map pixels, which have just changed
    // meaning. Clearing it forces the first paint on the new level.
    this.signature = ''
  }

  private makeTexture(): THREE.CanvasTexture {
    const texture = new THREE.CanvasTexture(this.canvas)
    texture.magFilter = THREE.NearestFilter
    texture.minFilter = THREE.NearestFilter
    texture.generateMipmaps = false
    texture.colorSpace = THREE.SRGBColorSpace
    return texture
  }

  /** Top right, in the ortho 0..1 screen space the layer uses. */
  private place(width: number, height: number): void {
    const w = (width + FRAME * 2) / SCREEN_WIDTH
    const h = (height + FRAME * 2) / SCREEN_HEIGHT
    this.mesh.scale.set(w, h, 1)
    this.mesh.position.set(
      1 - (MARGIN - FRAME) / SCREEN_WIDTH - w / 2,
      1 - (TOP - FRAME) / SCREEN_HEIGHT - h / 2,
      0,
    )
  }

  /**
   * Repaint if anything visible has changed.
   *
   * The signature carries the player's position in MAP pixels rather than in
   * grid cells: at this scale a cell is a few pixels across, and keying off the
   * cell would make the arrow jump a whole room's width at a time while the
   * player walked smoothly.
   */
  update(
    level: Level,
    explored: Explored,
    x: number,
    z: number,
    yaw: number,
    charted: number,
    clutches: readonly { x: number; z: number }[] = [],
    cleared: ReadonlySet<number> | null = null,
  ) {
    // The hidden wall is drawn as wall until it opens, which can happen while the player stands still.
    const wall = level.plan?.secret
    const opened = wall ? Boolean(level.cells[wall.z * level.width + wall.x].open) : false
    const signature = [
      charted,
      opened,
      cleared?.size ?? 0,
      Math.round(x * this.scale),
      Math.round(z * this.scale),
      // Sixteen headings is finer than the arrow can actually draw.
      Math.round((yaw / (Math.PI * 2)) * 16),
      clutches.length,
    ].join('|')
    if (signature === this.signature) return
    this.signature = signature
    this.draw(level, explored, x, z, yaw, clutches, cleared)
  }

  /** Forget what was painted, so a restart repaints an empty map. */
  invalidate(): void {
    this.signature = ''
  }

  private draw(
    level: Level,
    explored: Explored,
    x: number,
    z: number,
    yaw: number,
    clutches: readonly { x: number; z: number }[],
    cleared: ReadonlySet<number> | null,
  ): void {
    const ctx = this.ctx
    const s = this.scale
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    ctx.save()
    ctx.translate(FRAME, FRAME)
    // No panel: a one-pixel dark outline round whatever is charted is what lets it read over any wall.
    // Opaque, because the screen layer blends in linear light and a see-through outline lets a bright wall show as a block.
    ctx.fillStyle = OUTLINE
    for (const cell of level.cells) {
      if (cell.void || !isExplored(explored, cell.x, cell.z)) continue
      ctx.fillRect(cell.x * s - 1, cell.z * s - 1, s + 2, s + 2)
    }

    for (const cell of level.cells) {
      if (cell.void) continue
      if (!isExplored(explored, cell.x, cell.z)) continue

      let colour = UNSEEN
      if (cell.exit) colour = EXIT
      else if (cell.door?.seal && !cell.open) colour = OBJECTIVE
      else if (cell.door?.secret && !cell.open) colour = WALL
      else if (cell.door) colour = DOOR
      else if (cell.wall) colour = WALL
      else colour = cleared?.has(cell.z * level.width + cell.x) ? CLEARED : FLOOR

      ctx.fillStyle = colour
      ctx.fillRect(cell.x * s, cell.z * s, s, s)
    }

    for (const clutch of clutches) {
      if (!isExplored(explored, Math.floor(clutch.x), Math.floor(clutch.z))) continue
      ctx.fillStyle = OUTLINE
      ctx.fillRect(Math.round(clutch.x * s) - 3, Math.round(clutch.z * s) - 3, 6, 6)
      ctx.fillStyle = OBJECTIVE
      ctx.fillRect(Math.round(clutch.x * s) - 2, Math.round(clutch.z * s) - 2, 4, 4)
    }

    this.drawPlayer(x * s, z * s, yaw)
    ctx.restore()
    this.texture.needsUpdate = true
  }

  /**
   * A small arrow at the player, pointing where they are looking.
   *
   * Forward is (-sin yaw, -cos yaw) -- the one convention in this codebase
   * that must never be re-derived. On the map, +z is down, which is what the
   * world grid already means, so no axis is flipped here.
   */
  private drawPlayer(px: number, pz: number, yaw: number): void {
    const ctx = this.ctx
    const fx = -Math.sin(yaw)
    const fz = -Math.cos(yaw)
    const nose = Math.max(3, this.scale * 1.4)
    const tail = nose * 0.55

    ctx.beginPath()
    ctx.moveTo(px + fx * nose, pz + fz * nose)
    // The two back corners, taken as the forward vector turned a right angle
    // each way, so the arrow stays a triangle at every heading.
    ctx.lineTo(px - fx * tail - fz * tail, pz - fz * tail + fx * tail)
    ctx.lineTo(px - fx * tail + fz * tail, pz - fz * tail - fx * tail)
    ctx.closePath()
    ctx.lineJoin = 'round'
    ctx.lineWidth = 2
    ctx.strokeStyle = OUTLINE
    ctx.stroke()
    ctx.fillStyle = PLAYER
    ctx.fill()
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    const material = this.mesh.material as THREE.Material
    material.dispose()
    this.texture.dispose()
  }
}
