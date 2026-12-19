import { aimDirection, shotEndpoint } from '../player/aim.ts'
import { aimTarget, rayCylinder, type HitCandidate } from '../enemies/hitscan.ts'
import { raycast, solidAt } from '../engine/collision.ts'
import type { Level } from '../world/level.ts'
import { worldSpace } from '../world/space.ts'
import type { WeaponDef } from './types.ts'

/**
 * Things thrown through the air: brine droplets and salt blocks.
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
  /** A fragment of a block that crumbled, which goes off smaller. */
  piece: boolean
}

export interface Point {
  x: number
  y: number
  z: number
}

/**
 * `x`, `y`, `z` are where the tick left it. `contact` is where it touched: on
 * the creature or the floor, or the last open air before a wall, which is
 * where a blast has to start from to be on the right side of it.
 */
export type DropletOutcome<T> =
  | {
      kind: 'hit'
      target: T
      damage: number
      piece: boolean
      x: number
      y: number
      z: number
      contact: Point
    }
  | {
      kind: 'splash'
      piece: boolean
      /** It came down on the floor, not a wall or the ceiling. */
      floor: boolean
      x: number
      y: number
      z: number
      contact: Point
    }

/** Where the muzzle is from the eye: to the right, ahead and below. */
const MUZZLE_RIGHT = 0.35
const MUZZLE_AHEAD = 0.5
const MUZZLE_DROP = 0.22

/** A block always meets a surface; this only bounds one that somehow does not. */
const LOB_LIFE = 10
/** Shortest flight a lob is solved for, so a throw at your feet is not flung. */
const LOB_MIN_TIME = 0.05

/** A crumbled piece starts at least this high, and goes off this fast, in world units a second. */
const PIECE_RISE_FROM = 0.3
const PIECE_SPEED = 6.5
const PIECE_LIFT = 2.4

/** A block waiting on the floor, world units. */
export interface Mine extends Point {
  piece: boolean
  /** Seconds it has been there. */
  age: number
}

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
    piece: false,
  }))
  private next = 0
  /** Blocks that came down and are waiting for a creature. */
  readonly mines: Mine[] = []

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
    droplet.piece = false
  }

  /**
   * Throw one block of `def` so that it comes down where the crosshair is.
   *
   * Aimed along a heading that crosses a creature, it goes for the middle of
   * that creature, as vertical aim assist does for a shot, and aimed about level
   * along one that crosses only a drum it goes for the drum's middle. Aimed past both it lands
   * on the floor or wall pointed at, which is how a block is put behind something
   * plated.
   */
  lob<T>(
    def: WeaponDef,
    shooter: Shooter,
    level: Level,
    targets: Iterable<HitCandidate<T>>,
    cone: number,
  ): void {
    const { speed, gravity } = def.lob!
    const s = level.cellSize
    const reach = def.range * s
    const space = worldSpace(level)
    const aim = aimDirection(shooter.yaw, shooter.pitch)
    const eyeX = shooter.x * s
    const eyeZ = shooter.z * s
    const flatAim = Math.hypot(aim.x, aim.z) || 1
    const hx = aim.x / flatAim
    const hz = aim.z / flatAim

    const ahead = [...targets].filter(({ cylinder }) => {
      const dx = cylinder.x - eyeX
      const dz = cylinder.z - eyeZ
      return dx * hx + dz * hz > 0 && Math.abs(dx * hz - dz * hx) <= cylinder.radius
    })
    const wall = raycast(level, shooter.x, shooter.z, hx, hz, def.range)
    const wallFlat = wall ? wall.distance * s : Infinity
    const target = aimTarget(
      eyeX,
      shooter.eyeY,
      eyeZ,
      aim.x,
      aim.y,
      aim.z,
      ahead,
      Math.min(reach, wallFlat),
      cone,
    )

    let flatTo: number
    let heightTo: number
    if (target) {
      flatTo = target.flat
      heightTo = shooter.eyeY + target.rise
    } else {
      const end = shotEndpoint(shooter.eyeY, aim, wallFlat, reach, space.floorY, space.ceilingY)
      flatTo = end.distance * flatAim
      heightTo = shooter.eyeY + aim.y * end.distance
    }

    const x = eyeX + Math.cos(shooter.yaw) * MUZZLE_RIGHT + aim.x * MUZZLE_AHEAD
    const z = eyeZ - Math.sin(shooter.yaw) * MUZZLE_RIGHT + aim.z * MUZZLE_AHEAD
    const y = shooter.eyeY - MUZZLE_DROP
    // The muzzle is off to one side, so head for the point itself.
    const toX = eyeX + hx * flatTo - x
    const toZ = eyeZ + hz * flatTo - z
    const flat = Math.hypot(toX, toZ) || 1
    const time = Math.max(flat / speed, LOB_MIN_TIME)

    const block = this.items[this.next]
    this.next = (this.next + 1) % MAX_DROPLETS
    block.active = true
    block.x = x
    block.y = y
    block.z = z
    block.vx = toX / time
    block.vz = toZ / time
    block.vy = (heightTo - y) / time + 0.5 * gravity * time
    block.gravity = gravity
    block.damage = def.damage
    block.life = LOB_LIFE
    block.piece = false
  }

  /**
   * Break a block that has come down at `at` into `count` pieces that hop away
   * from it, each going off where it lands. They fly in a ring from a random
   * start, so the three do not always fan out the same way.
   */
  crumble(def: WeaponDef, at: Point, count: number, rng: () => number): void {
    const { gravity } = def.lob!
    const turn = rng() * Math.PI * 2
    for (let i = 0; i < count; i++) {
      const heading = turn + (i / count) * Math.PI * 2
      const piece = this.items[this.next]
      this.next = (this.next + 1) % MAX_DROPLETS
      piece.active = true
      piece.x = at.x
      piece.y = Math.max(at.y, PIECE_RISE_FROM)
      piece.z = at.z
      piece.vx = Math.cos(heading) * PIECE_SPEED
      piece.vz = Math.sin(heading) * PIECE_SPEED
      piece.vy = PIECE_LIFT
      piece.gravity = gravity
      piece.damage = def.damage
      piece.life = LOB_LIFE
      piece.piece = true
    }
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

      // Swept as well: a block moves further in a tick than a door is deep, so
      // sampling only where the step ends lets one in sixteen throws through.
      // `wallAt` is the part of the step that is clear before the first wall.
      const reach = Math.hypot(stepX, stepZ)
      const wall =
        reach > 0 ? raycast(level, droplet.x / s, droplet.z / s, stepX, stepZ, reach / s) : null
      const wallAt = wall ? Math.min(1, (wall.distance * s) / reach) * 0.99 : null
      if (struck && wallAt !== null && wallAt < struck.distance / length) struck = null

      const from = { x: droplet.x, y: droplet.y, z: droplet.z }
      droplet.x += stepX
      droplet.y += stepY
      droplet.z += stepZ
      droplet.life -= dt
      if (wallAt !== null && !struck) {
        droplet.x = from.x + stepX * wallAt
        droplet.z = from.z + stepZ * wallAt
      }
      const at = { x: droplet.x, y: droplet.y, z: droplet.z }

      /** The point `part` of the way along this tick's step. */
      const along = (part: number): Point => ({
        x: from.x + stepX * part,
        y: from.y + stepY * part,
        z: from.z + stepZ * part,
      })
      const walled = wallAt !== null || solidAt(level, droplet.x / s, droplet.z / s)

      if (struck) {
        droplet.active = false
        outcomes.push({
          kind: 'hit',
          target: struck.target,
          damage: droplet.damage,
          piece: droplet.piece,
          ...at,
          contact: along(struck.distance / length),
        })
      } else if (droplet.y <= 0 || droplet.y >= level.wallHeight || walled) {
        droplet.active = false
        const surface = droplet.y <= 0 ? 0 : level.wallHeight
        const contact = walled ? along(wallAt ?? 0) : along((surface - from.y) / stepY)
        outcomes.push({
          kind: 'splash',
          piece: droplet.piece,
          floor: !walled && droplet.y <= 0,
          ...at,
          y: Math.max(0, droplet.y),
          contact,
        })
      } else if (droplet.life <= 1e-9) {
        droplet.active = false
      }
    }

    return outcomes
  }

  clear(): void {
    for (const droplet of this.items) droplet.active = false
    this.mines.length = 0
  }
}
