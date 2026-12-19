import { hasLineOfSight, raycast } from '../engine/collision.ts'
import { nearestHit, type HitCandidate, type NearestHit } from '../enemies/hitscan.ts'
import { shotEndpoint, type Vec3 } from '../player/aim.ts'
import type { Level } from '../world/level.ts'
import { worldSpace } from '../world/space.ts'
import type { WeaponDef } from './types.ts'

/**
 * Bank shot: a grain that missed and met a wall turns once, towards a creature
 * within `SEEK` radians of its reflection, and hits it twice as hard.
 *
 * Shared by the game and the scripted players, which both find the wall their
 * grain stopped at and hand it here. Everything is in world units apart from
 * the level's own grid.
 */

/** How far off the true bounce a creature can be and still be found, radians. */
const SEEK = 1.2

/** Kept off the wall it bounced from, or the next ray starts inside it. */
const OFF_WALL = 0.02

/** Pitched further than this, up or down, a shot is aimed where it is pointed. */
const LEVEL = 0.35

/**
 * Where a grain that can bank is sent.
 *
 * The aim assist dips a shot towards any creature near the crosshair, so one
 * aimed at the wall beside a slug went into the floor and never banked. A
 * heading that crosses a creature or a drum keeps the assist; one that passes
 * them all by goes level, to the wall.
 */
export function bankAim<T>(
  origin: Vec3,
  raw: Vec3,
  assisted: Vec3,
  targets: Iterable<HitCandidate<T>>,
  range: number,
): Vec3 {
  const flat = Math.hypot(raw.x, raw.z)
  if (flat < 1e-6 || Math.abs(raw.y) > LEVEL) return assisted
  const hx = raw.x / flat
  const hz = raw.z / flat
  for (const { cylinder } of targets) {
    const dx = cylinder.x - origin.x
    const dz = cylinder.z - origin.z
    const ahead = dx * hx + dz * hz
    if (ahead <= 0 || ahead > range) continue
    if (Math.abs(dx * hz - dz * hx) < cylinder.radius) return assisted
  }
  return { x: hx, y: 0, z: hz }
}

export interface Bounced<T> {
  /** Where it met the wall. */
  wall: Vec3
  /** Where the second leg ended: on a creature, a wall, the floor or out of reach. */
  end: Vec3
  /** The creature it struck, if any, with how far along the second leg. */
  hit: NearestHit<T> | null
  /** Distance from the muzzle to the end, which is what damage falls off over. */
  travelled: number
  /** The face the second leg ended on, for scattering what it throws off; zero when it ended on anything else. */
  normal: { x: number; z: number }
}

/**
 * The second leg of a grain that stopped at a wall.
 *
 * `along` is how far along the grain's own direction the wall was, and
 * `normal` the wall's face. Returns null when nothing remains of its reach.
 */
export function bounce<T>(
  level: Level,
  def: WeaponDef,
  origin: Vec3,
  dir: Vec3,
  along: number,
  normal: { x: number; z: number },
  targets: Iterable<HitCandidate<T>>,
): Bounced<T> | null {
  const s = level.cellSize
  const space = worldSpace(level)
  const remaining = def.range * s - along
  if (remaining < 0.25) return null

  const wall = {
    x: origin.x + dir.x * along,
    y: origin.y + dir.y * along,
    z: origin.z + dir.z * along,
  }
  // The face a grain hits is axis aligned, so a bounce flips that axis.
  const out = {
    x: normal.x !== 0 ? -dir.x : dir.x,
    y: dir.y,
    z: normal.z !== 0 ? -dir.z : dir.z,
  }
  const start = {
    x: wall.x + normal.x * OFF_WALL,
    y: Math.min(space.ceilingY - OFF_WALL, Math.max(space.floorY + OFF_WALL, wall.y)),
    z: wall.z + normal.z * OFF_WALL,
  }

  // It finds a creature near its line, or a bank would be a matter of luck.
  let nearest = SEEK
  const line = { ...out }
  for (const { cylinder } of targets) {
    const dx = cylinder.x - start.x
    const dy = (cylinder.yMin + cylinder.yMax) / 2 - start.y
    const dz = cylinder.z - start.z
    const far = Math.hypot(dx, dy, dz)
    if (far < 1e-6 || far > remaining) continue
    const off = Math.acos(
      Math.min(
        1,
        Math.max(
          -1,
          (dx * line.x + dz * line.z) / (Math.hypot(dx, dz) * Math.hypot(line.x, line.z) || 1),
        ),
      ),
    )
    if (off >= nearest) continue
    if (!hasLineOfSight(level, start.x / s, start.z / s, cylinder.x / s, cylinder.z / s)) continue
    nearest = off
    out.x = dx / far
    out.y = dy / far
    out.z = dz / far
  }

  const flat = Math.hypot(out.x, out.z)
  const across =
    flat > 1e-6 ? raycast(level, start.x / s, start.z / s, out.x, out.z, remaining / s) : null
  const end = shotEndpoint(
    start.y,
    out,
    (across ? across.distance : Infinity) * s,
    remaining,
    space.floorY,
    space.ceilingY,
  )
  const hit = nearestHit(start.x, start.y, start.z, out.x, out.y, out.z, targets, end.distance)
  const reach = hit ? hit.distance : end.distance
  return {
    wall,
    end: { x: start.x + out.x * reach, y: start.y + out.y * reach, z: start.z + out.z * reach },
    hit,
    travelled: along + reach,
    normal:
      across && !hit && end.stoppedBy === 'wall'
        ? { x: across.normalX, z: across.normalZ }
        : { x: 0, z: 0 },
  }
}
