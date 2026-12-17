import * as THREE from 'three'
import type { Enemy } from '../enemies/enemy.ts'
import { isAlive } from '../enemies/fsm.ts'
import type { Level } from './level.ts'
import { SLIME_SECONDS, slimeUniforms } from './slimefilm.ts'

/**
 * Slime trails, picture only: nothing here is read by a rule, a creature or a
 * scripted player, and nothing draws from the game's random streams.
 *
 * The map holds, for each texel of the floor, the clock time at which that point
 * is dry. A creature marks it as it moves; the floor shader (`slimefilm.ts`) turns
 * the time left into how much film is there. Every position here is in grid
 * cells, like a creature's own.
 */

/** Texels along a cell. */
export const SLIME_TEXELS = 32
/** Half a trail's width as a share of the body's radius. The edge wavers out to 0.73. */
export const SLIME_WIDTH = 0.6
/** Cells a creature moves before the next stretch is laid. */
const STRIDE = 0.06
/** The edge of the film takes this share of the time the middle does. */
const EDGE_SHARE = 0.45
/** The edge's reach as a share of the nominal half width: 0.78 to 1.22. */
const EDGE_WAVER = [0.78, 0.44] as const
/** Texels between the lumps that make an edge waver. */
const LUMP = 7

const hash = (a: number, b: number) => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35)
  h ^= h >>> 13
  h = Math.imul(h, 0x27d4eb2f)
  h ^= h >>> 15
  return (h >>> 0) / 4294967296
}

/** Smooth value noise in 0..1, a function of the texel alone so a crossing sees one edge. */
export function lump(x: number, z: number): number {
  const fx = x / LUMP
  const fz = z / LUMP
  const ix = Math.floor(fx)
  const iz = Math.floor(fz)
  const tx = fx - ix
  const tz = fz - iz
  const a = hash(ix, iz) + (hash(ix + 1, iz) - hash(ix, iz)) * tx
  const b = hash(ix, iz + 1) + (hash(ix + 1, iz + 1) - hash(ix, iz + 1)) * tx
  return a + (b - a) * tz
}

interface Rect {
  x0: number
  z0: number
  x1: number
  z1: number
}

export class SlimeTrails {
  readonly width: number
  readonly height: number
  /** The clock time each texel is dry; 0 for never wet. */
  readonly dryAt: Float32Array<ArrayBuffer>
  /** Seconds of game time since the level began. */
  clock = 0
  readonly texture: THREE.DataTexture
  /**
   * Shares the map's data and is never uploaded itself. three.js can send part
   * of a one-channel float texture only by copying from another texture, and a
   * source that has been uploaded would be read back from the GPU instead.
   */
  private readonly staging: THREE.DataTexture
  private readonly last = new WeakMap<Enemy, { x: number; z: number }>()
  private dirty: Rect[] = []

  constructor(level: Level) {
    this.width = level.width * SLIME_TEXELS
    this.height = level.height * SLIME_TEXELS
    this.dryAt = new Float32Array(this.width * this.height)
    this.staging = new THREE.DataTexture(
      this.dryAt,
      this.width,
      this.height,
      THREE.RedFormat,
      THREE.FloatType,
    )
    this.texture = new THREE.DataTexture(
      this.dryAt,
      this.width,
      this.height,
      THREE.RedFormat,
      THREE.FloatType,
    )
    this.texture.needsUpdate = true
    slimeUniforms.slimeMap.value = this.texture
  }

  /** Seconds of wet left at a point, 0 when dry. */
  secondsLeft(x: number, z: number): number {
    const tx = Math.floor(x * SLIME_TEXELS)
    const tz = Math.floor(z * SLIME_TEXELS)
    if (tx < 0 || tz < 0 || tx >= this.width || tz >= this.height) return 0
    return Math.max(0, this.dryAt[tz * this.width + tx] - this.clock)
  }

  /** Wet the floor along a stretch, `half` cells to each side of it. */
  lay(ax: number, az: number, bx: number, bz: number, half: number): void {
    const n = SLIME_TEXELS
    const pad = half * (EDGE_WAVER[0] + EDGE_WAVER[1])
    const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - pad) * n))
    const x1 = Math.min(this.width - 1, Math.ceil((Math.max(ax, bx) + pad) * n))
    const z0 = Math.max(0, Math.floor((Math.min(az, bz) - pad) * n))
    const z1 = Math.min(this.height - 1, Math.ceil((Math.max(az, bz) + pad) * n))
    const dx = bx - ax
    const dz = bz - az
    const len2 = dx * dx + dz * dz
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const px = (x + 0.5) / n
        const pz = (z + 0.5) / n
        const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0
        const d = Math.hypot(px - ax - dx * t, pz - az - dz * t)
        const edge = half * (EDGE_WAVER[0] + EDGE_WAVER[1] * lump(x, z))
        if (d >= edge) continue
        // Quadratic, so the middle stays wet for nearly all of it and the rim goes early.
        const until = this.clock + SLIME_SECONDS * (1 - (1 - EDGE_SHARE) * (d / edge) ** 2)
        // Where trails cross, the later time wins: they never add up.
        if (until > this.dryAt[z * this.width + x]) this.dryAt[z * this.width + x] = until
      }
    }
    this.dirty.push({ x0, z0, x1: x1 + 1, z1: z1 + 1 })
  }

  /**
   * Advance the clock and lay what the creatures have moved since last time.
   * A hop leaves a gap: it lands clear of the trail it left. The dead and the
   * rooted lay nothing, and a creature's own trail stops where it fell.
   */
  step(dt: number, enemies: readonly Enemy[]): void {
    this.clock += dt
    for (const enemy of enemies) {
      if (enemy.def.rooted || !isAlive(enemy.mind)) continue
      const was = this.last.get(enemy)
      if (!was) {
        this.last.set(enemy, { x: enemy.x, z: enemy.z })
        continue
      }
      if (!enemy.hop && Math.hypot(enemy.x - was.x, enemy.z - was.z) < STRIDE) continue
      if (!enemy.hop) this.lay(was.x, was.z, enemy.x, enemy.z, enemy.def.radius * SLIME_WIDTH)
      was.x = enemy.x
      was.z = enemy.z
    }
  }

  /** Send what changed since the last frame to the GPU, and tell the floor the time. */
  sync(renderer: THREE.WebGLRenderer): void {
    slimeUniforms.slimeNow.value = this.clock
    for (const r of this.dirty) {
      renderer.copyTextureToTexture(
        this.staging,
        this.texture,
        new THREE.Box2(new THREE.Vector2(r.x0, r.z0), new THREE.Vector2(r.x1, r.z1)),
        new THREE.Vector2(r.x0, r.z0),
      )
    }
    this.dirty.length = 0
  }

  dispose(): void {
    this.texture.dispose()
    this.staging.dispose()
  }
}
