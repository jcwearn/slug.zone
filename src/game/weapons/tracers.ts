import * as THREE from 'three'
import { WEAPONS } from './definitions.ts'
import type { Grain as GrainStyle } from './types.ts'

/**
 * Salt grains in flight and the puffs they leave on impact.
 *
 * A fixed pool, reused. The Grinder emits eight per shot and a held Ice
 * Melter splashes twenty times a second, so allocating a mesh per grain would produce hundreds of
 * short-lived objects a second -- and the resulting GC pauses land as visible
 * hitches in a game running a fixed timestep.
 *
 * All grains share one geometry and one material, and the whole pool is a
 * single InstancedMesh, so the cost is one draw call regardless of how many
 * are alive.
 */

const MAX_GRAINS = 512
const PUFF_LIFETIME = 0.3

/** Spray that no weapon threw, such as a burst or a spent glob, is plain salt. */
const SALT = WEAPONS.saltshaker.grain
/** Rises rather than falls, which is what tells it from the spray. */
const SIZZLE: GrainStyle = { ...SALT, size: 0.035, colour: 0xd8fff8, gravity: -1.5 }

/** Two reds, so a spray of gore is not one flat colour. Heavy: it drops rather than drifts. */
const GORE: GrainStyle[] = [
  { ...SALT, size: 0.07, colour: 0xe01c1c, gravity: 16 },
  { ...SALT, size: 0.055, colour: 0x9a1010, gravity: 16 },
]
const GORE_LIFETIME = 0.7

interface Grain {
  gravity: number
  alive: boolean
  age: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  scale: number
}

export class Tracers {
  readonly mesh: THREE.InstancedMesh
  private readonly grains: Grain[] = []
  private readonly dummy = new THREE.Object3D()
  private readonly tint = new THREE.Color()
  private next = 0

  constructor() {
    const geo = new THREE.BoxGeometry(1, 1, 1)
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false })
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_GRAINS)
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.mesh.count = MAX_GRAINS

    for (let i = 0; i < MAX_GRAINS; i++) {
      // The instance colour attribute has to exist before the first draw, or
      // the material compiles without it.
      this.mesh.setColorAt(i, this.tint.setHex(SALT.colour))
      this.grains.push({
        gravity: 0,
        alive: false,
        age: 0,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale: 0,
      })
    }
    // Park every instance at zero scale so nothing shows before first use.
    this.sync()
  }

  /**
   * Spray grains from the muzzle toward the impact point.
   *
   * The shot itself is hitscan -- damage already happened -- but grains that
   * simply appear along the line read as a flicker, not as salt leaving a
   * shaker. So each grain is launched from the muzzle with a velocity that
   * carries it most of the way there within its lifetime, with lateral jitter
   * and a little gravity. The eye reads travel, which is the whole point.
   *
   * Sizes are in WORLD units, where a cell is `cellSize` across. The first
   * version used 0.035, which is well under a pixel at any real distance --
   * technically drawn, entirely invisible.
   */
  emitShot(
    fromX: number,
    fromY: number,
    fromZ: number,
    toX: number,
    toY: number,
    toZ: number,
    style: GrainStyle,
    rng: () => number,
  ): void {
    const dx = toX - fromX
    const dy = toY - fromY
    const dz = toZ - fromZ
    const distance = Math.hypot(dx, dy, dz)
    if (distance < 1e-6) return

    const ux = dx / distance
    const uy = dy / distance
    const uz = dz / distance

    // Perpendicular basis for the jitter, so scatter is across the shot rather
    // than along it.
    const px = -uz
    const pz = ux

    for (let i = 0; i < style.count; i++) {
      // Grains fall short by varying amounts, which gives the spray a tail
      // instead of a solid bar.
      const reach = 0.45 + rng() * 0.55
      const life = style.travel * (0.55 + rng() * 0.45)
      const speed = (distance * reach) / style.travel

      const spreadSide = (rng() - 0.5) * style.scatter
      const spreadUp = (rng() - 0.5) * style.scatter

      this.spawn(
        fromX + ux * 0.05,
        fromY + uy * 0.05,
        fromZ + uz * 0.05,
        (ux + px * spreadSide) * speed,
        (uy + spreadUp) * speed,
        (uz + pz * spreadSide) * speed,
        style.size * (1 + rng() * 1.3),
        life,
        style,
      )
    }

    // A few grains that spill out and drop, rather than being fired. Cheap, and
    // it sells the object as a condiment.
    for (let i = 0; i < style.spill; i++) {
      this.spawn(
        fromX,
        fromY,
        fromZ,
        ux * (0.4 + rng()) + (rng() - 0.5) * 0.8,
        0.4 + rng() * 0.6,
        uz * (0.4 + rng()) + (rng() - 0.5) * 0.8,
        // Smaller than the grains in flight: these fall right past the eye,
        // where the Grinder's full size would be a slab across the screen.
        Math.min(style.size, SALT.size) * (1 + rng()),
        0.45,
        style,
      )
    }
  }

  /** Grains scattering off a surface. */
  emitImpact(
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    rng: () => number,
    style: GrainStyle = SALT,
    count = 10,
  ): void {
    for (let i = 0; i < count; i++) {
      this.spawn(
        x,
        y,
        z,
        nx * (0.8 + rng() * 2.2) + (rng() - 0.5) * 1.6,
        1.4 + rng() * 2.2,
        nz * (0.8 + rng() * 2.2) + (rng() - 0.5) * 1.6,
        style.size * (1 + rng()),
        PUFF_LIFETIME,
        style,
      )
    }
  }

  /**
   * Gore thrown off a creature being cut: mostly up and sideways, and falling
   * hard, so it reads as flesh and not as salt. Its speed towards the player is
   * held under what the `gap` to the eye allows, or it passes through the
   * camera and fills the view.
   */
  emitGore(
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    rng: () => number,
    count: number,
    gap: number,
    rise: number,
  ): void {
    const towards = Math.min(2, gap * 0.5)
    const aside = Math.min(1.2, gap * 0.4)
    for (let i = 0; i < count; i++) {
      this.spawn(
        x + (rng() - 0.5) * 0.15,
        y + (rng() - 0.5) * 0.2,
        z + (rng() - 0.5) * 0.15,
        nx * towards * rng() + (rng() - 0.5) * 2 * aside,
        // The fastest reach the eye, where the spray clears the hands and the saw.
        Math.sqrt(2 * GORE[0].gravity * rise) * (0.5 + rng() * 0.5) + rng() * 1.5,
        nz * towards * rng() + (rng() - 0.5) * 2 * aside,
        GORE[i % GORE.length].size * (1 + rng() * 1.4),
        GORE_LIFETIME * (0.7 + rng() * 0.5),
        GORE[i % GORE.length],
      )
    }
  }

  /** One wisp rising off something the brine is eating. */
  emitSizzle(x: number, y: number, z: number, rng: () => number): void {
    this.spawn(
      x,
      y,
      z,
      (rng() - 0.5) * 0.4,
      0.6 + rng() * 0.8,
      (rng() - 0.5) * 0.4,
      SIZZLE.size * (1 + rng()),
      0.25 + rng() * 0.2,
      SIZZLE,
    )
  }

  /** One grain with its own flight, for effects that are not a spray. */
  spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    scale: number,
    lifetime: number,
    style: GrainStyle,
  ): void {
    // Round-robin. When the pool is exhausted the oldest grain is overwritten,
    // which is the right failure mode: a dropped particle nobody notices,
    // rather than a growing array nobody bounded.
    const grain = this.grains[this.next]
    this.mesh.setColorAt(this.next, this.tint.setHex(style.colour))
    this.mesh.instanceColor!.needsUpdate = true
    grain.gravity = style.gravity
    this.next = (this.next + 1) % MAX_GRAINS
    grain.alive = true
    grain.age = lifetime
    grain.x = x
    grain.y = y
    grain.z = z
    grain.vx = vx
    grain.vy = vy
    grain.vz = vz
    grain.scale = scale
  }

  update(dt: number): void {
    for (const grain of this.grains) {
      if (!grain.alive) continue
      grain.age -= dt
      if (grain.age <= 0) {
        grain.alive = false
        continue
      }
      grain.vy -= grain.gravity * dt
      grain.x += grain.vx * dt
      grain.y += grain.vy * dt
      grain.z += grain.vz * dt
    }
    this.sync()
  }

  private sync(): void {
    for (let i = 0; i < MAX_GRAINS; i++) {
      const grain = this.grains[i]
      if (grain.alive) {
        this.dummy.position.set(grain.x, grain.y, grain.z)
        this.dummy.scale.setScalar(grain.scale)
      } else {
        // Zero scale rather than moving it away: a degenerate instance is
        // cheaper to reject than one that still has to be transformed and
        // clipped.
        this.dummy.scale.setScalar(0)
        this.dummy.position.set(0, 0, 0)
      }
      this.dummy.updateMatrix()
      this.mesh.setMatrixAt(i, this.dummy.matrix)
    }
    this.mesh.instanceMatrix.needsUpdate = true
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.mesh.dispose()
  }
}
