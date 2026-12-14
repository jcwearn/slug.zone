import { aimDirection } from '../player/aim.ts'
import { aimTarget, rayCylinder, type HitCandidate } from '../enemies/hitscan.ts'
import { isSolid, type Level } from '../world/level.ts'
import type { WeaponDef } from './types.ts'

/**
 * Brine droplets in flight.
 *
 * Unlike every other shot these take time to arrive and fall on the way, so
 * the launch and the flight live here where the game, the level bot and the
 * duels can all run the same ones.
 *
 * Everything is in WORLD units, apart from the shooter's `x` and `z` which are
 * grid units like the player's.
 */

export interface Shooter {
  x: number
  z: number
  yaw: number
  pitch: number
  eyeY: number
}

export interface Droplet {
  active: boolean
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  gravity: number
  damage: number
  /** Seconds of flight left, which is what limits the reach. */
  life: number
}

export type DropletOutcome<T> =
  | { kind: 'hit'; target: T; damage: number; x: number; y: number; z: number }
  | { kind: 'splash'; x: number; y: number; z: number }

/** Where the muzzle is from the eye: to the right, ahead and below. */
const MUZZLE_RIGHT = 0.35
const MUZZLE_AHEAD = 0.5
const MUZZLE_DROP = 0.22

/** Twenty a second flying for under a second, with room to spare. */
const MAX_DROPLETS = 48

export class Droplets {
  readonly items: Droplet[] = Array.from({ length: MAX_DROPLETS }, () => ({
    active: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    gravity: 0,
    damage: 0,
    life: 0,
  }))
  private next = 0

  /**
   * Launch one droplet of `def`, `angle` radians off the aim.
   *
   * Vertical aim assist works as it does for a shot, except that the droplet
   * is lobbed: its fall on the way to the target is added back at launch, or
   * anything past a couple of cells would be hit in the feet or not at all.
   */
  launch<T>(
    def: WeaponDef,
    shooter: Shooter,
    angle: number,
    cellSize: number,
    targets: Iterable<HitCandidate<T>>,
    cone: number,
  ): void {
    const { speed, gravity } = def.droplet!
    const reach = def.range * cellSize
    const aim = aimDirection(shooter.yaw + angle, shooter.pitch)
    const eyeX = shooter.x * cellSize
    const eyeZ = shooter.z * cellSize
    const target = aimTarget(eyeX, shooter.eyeY, eyeZ, aim.x, aim.y, aim.z, targets, reach, cone)

    const x = eyeX + Math.cos(shooter.yaw) * MUZZLE_RIGHT + aim.x * MUZZLE_AHEAD
    const z = eyeZ - Math.sin(shooter.yaw) * MUZZLE_RIGHT + aim.z * MUZZLE_AHEAD
    const y = shooter.eyeY - MUZZLE_DROP

    // The muzzle is off to one side, so head for a point on the line of sight
    // rather than parallel to it: the target's distance, or half the reach.
    const flatAim = Math.hypot(aim.x, aim.z) || 1
    const distance = target ? target.flat : reach / 2
    const toX = eyeX + (aim.x / flatAim) * distance - x
    const toZ = eyeZ + (aim.z / flatAim) * distance - z
    const flat = Math.hypot(toX, toZ) || 1

    const droplet = this.items[this.next]
    this.next = (this.next + 1) % MAX_DROPLETS
    const along = target ? speed : speed * flatAim
    droplet.active = true
    droplet.x = x
    droplet.y = y
    droplet.z = z
    droplet.vx = (toX / flat) * along
    droplet.vz = (toZ / flat) * along
    if (target) {
      const time = flat / speed
      droplet.vy = (shooter.eyeY + target.rise - y) / time + 0.5 * gravity * time
    } else {
      droplet.vy = aim.y * speed
    }
    droplet.gravity = gravity
    droplet.damage = def.damage
    droplet.life = reach / speed
  }

  /** Advance every droplet and report the ones that landed. */
  step<T>(level: Level, dt: number, targets: HitCandidate<T>[]): DropletOutcome<T>[] {
    const outcomes: DropletOutcome<T>[] = []
    const s = level.cellSize

    for (const droplet of this.items) {
      if (!droplet.active) continue

      droplet.vy -= droplet.gravity * dt
      const stepX = droplet.vx * dt
      const stepY = droplet.vy * dt
      const stepZ = droplet.vz * dt
      const length = Math.hypot(stepX, stepY, stepZ)

      // Swept, so a fast droplet cannot step clean over a thin creature.
      let struck: { target: T; distance: number } | null = null
      for (const { target, cylinder } of targets) {
        const distance = rayCylinder(
          droplet.x,
          droplet.y,
          droplet.z,
          stepX / length,
          stepY / length,
          stepZ / length,
          cylinder,
          length,
        )
        if (distance !== null && (!struck || distance < struck.distance)) {
          struck = { target, distance }
        }
      }

      droplet.x += stepX
      droplet.y += stepY
      droplet.z += stepZ
      droplet.life -= dt
      const at = { x: droplet.x, y: droplet.y, z: droplet.z }

      if (struck) {
        droplet.active = false
        outcomes.push({ kind: 'hit', target: struck.target, damage: droplet.damage, ...at })
      } else if (
        droplet.y <= 0 ||
        droplet.y >= level.wallHeight ||
        isSolid(level, Math.floor(droplet.x / s), Math.floor(droplet.z / s))
      ) {
        droplet.active = false
        outcomes.push({ kind: 'splash', ...at, y: Math.max(0, droplet.y) })
      } else if (droplet.life <= 1e-9) {
        droplet.active = false
      }
    }

    return outcomes
  }

  clear(): void {
    for (const droplet of this.items) droplet.active = false
  }
}
