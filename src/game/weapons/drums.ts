import { hasLineOfSight } from '../engine/collision.ts'
import { angleDelta } from '../engine/math.ts'
import { makeNoise, targetable, tell, type Enemy } from '../enemies/enemy.ts'
import { BRINE, isAlive, rouse, soak } from '../enemies/fsm.ts'
import { rayCylinder, type Cylinder, type HitCandidate } from '../enemies/hitscan.ts'
import type { Level } from '../world/level.ts'
import { DRUM_HEIGHT, DRUM_SIZE, drumPosition, placeDrums } from '../world/drumsites.ts'
import type { Puddles } from './puddles.ts'
import type { Melee } from './types.ts'

/**
 * Brine drums: the one thing in a room a shot can open besides a creature.
 *
 * A drum stands in a corner of each fight room (`world/drumsites.ts`). Anything that hurts a
 * body in a room can split one: a grain, a droplet of brine, a bite of the saw, a Salt Lick's
 * blast or a Slimebloat's burst. Split, it brines every living creature near it with a clear
 * line to it and lays a puddle, and never touches the player. The game, the level bot and the
 * duels all burst drums here; `main.ts` adds only the picture and the sound.
 *
 * Positions are grid units, as creatures' are, apart from the hit cylinders, which are world
 * units like every other one.
 */

/** Cells from a drum's middle to a creature's middle within which a burst brines it. */
export const BURST_REACH = 1.5
/** Seconds of brine a burst gives: the whole of the existing brine, 36 damage. */
export const BURST_BRINE = BRINE.seconds
/** Seconds the puddle a burst leaves lasts. */
export const PUDDLE_SECONDS = 6
/** How far a burst is heard, the same as a Grinder's shot. */
export const BURST_NOISE = 14

export interface Drum {
  /** The middle, in cells. */
  x: number
  z: number
  /** Half its width, in cells. */
  radius: number
  split: boolean
}

export class Drums {
  readonly items: Drum[]
  private readonly cellSize: number
  private readonly height: number

  constructor(level: Level) {
    this.cellSize = level.cellSize
    this.height = level.wallHeight
    this.items = placeDrums(level).map((site) => {
      const at = drumPosition(site, level.cellSize)
      return {
        x: at.x / level.cellSize,
        z: at.z / level.cellSize,
        radius: DRUM_SIZE / 2 / level.cellSize,
        split: false,
      }
    })
  }

  /** Drums that can still be hit, with their hit volumes. A drum is a cylinder with a top. */
  candidates(): HitCandidate<Drum>[] {
    return this.items
      .filter((drum) => !drum.split)
      .map((drum) => ({
        target: drum,
        cylinder: this.cylinder(drum),
        crossOnly: true,
      }))
  }

  cylinder(drum: Drum): Cylinder {
    return {
      x: drum.x * this.cellSize,
      z: drum.z * this.cellSize,
      radius: DRUM_SIZE / 2,
      yMin: 0,
      yMax: Math.min(DRUM_HEIGHT, this.height),
    }
  }
}

/** Whether something is a drum, for a caller that sorts what a droplet struck. */
export const isDrum = (target: unknown): target is Drum =>
  typeof target === 'object' && target !== null && 'split' in target

/** What a burst did, for the caller to draw and sound. */
export interface Burst {
  drum: Drum
  /** Creatures it brined. */
  brined: Enemy[]
}

export interface BurstWorld {
  level: Level
  enemies: Enemy[]
  puddles: Puddles
}

/**
 * Split a drum, once. Each living creature within `BURST_REACH` of it that it has a clear line
 * to is brined for `BURST_BRINE` seconds, which ignores plating and puts out a Slimebloat's
 * fuse as brine always does. The player is not read at all, which is the point of it.
 */
export function burst(world: BurstWorld, drum: Drum): Burst | null {
  if (drum.split) return null
  drum.split = true
  const { level, enemies, puddles } = world
  const brined: Enemy[] = []
  for (const enemy of targetable(enemies)) {
    if (enemy.def.rooted) continue
    if (Math.hypot(enemy.x - drum.x, enemy.z - drum.z) > BURST_REACH) continue
    if (!hasLineOfSight(level, drum.x, drum.z, enemy.x, enemy.z)) continue
    soak(enemy.mind, BURST_BRINE)
    // Brine is a hit that is not a shot: whoever had not noticed anything now knows.
    if (!enemy.mind.contact) {
      tell(enemy, drum.x, drum.z)
      rouse(enemy.mind)
    }
    brined.push(enemy)
  }
  puddles.add(drum.x, drum.z, PUDDLE_SECONDS)
  makeNoise(enemies, level, drum.x, drum.z, BURST_NOISE)
  return { drum, brined }
}

/** Split every drum satisfying `touched`, nearest the origin first, and say what each did. */
function burstWhere(world: BurstWorld, drums: Drums, touched: (drum: Drum) => boolean): Burst[] {
  const out: Burst[] = []
  for (const drum of drums.items) {
    if (drum.split || !touched(drum)) continue
    const result = burst(world, drum)
    if (result) out.push(result)
  }
  return out
}

/** The first drum a shot meets within `distance` world units, and how far along. */
export function shotDrum(
  drums: Drums,
  origin: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
  distance: number,
): { drum: Drum; distance: number } | null {
  let best: { drum: Drum; distance: number } | null = null
  for (const { target, cylinder } of drums.candidates()) {
    const t = rayCylinder(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, cylinder, distance)
    if (t !== null && (!best || t < best.distance)) best = { drum: target, distance: t }
  }
  return best
}

/**
 * The drums a blast of `radius` cells at (x, z) splits: those whose edge it reaches with a clear
 * line, as it reaches a creature.
 */
export function blastDrums(
  world: BurstWorld,
  drums: Drums,
  x: number,
  z: number,
  radius: number,
): Burst[] {
  return burstWhere(
    world,
    drums,
    (drum) =>
      Math.hypot(drum.x - x, drum.z - z) - drum.radius <= radius &&
      hasLineOfSight(world.level, x, z, drum.x, drum.z),
  )
}

/** The drums a creature's burst splits when it dies, where it burst. */
export function burstDrums(
  world: BurstWorld,
  drums: Drums,
  at: { x: number; z: number; radius: number },
): Burst[] {
  return blastDrums(world, drums, at.x, at.z, at.radius)
}

/**
 * The nearest drum a bite reaches: within the blade's reach of its edge and the arc, with a clear
 * line. Height is ignored, as it is for a creature.
 */
export function cutDrums(
  world: BurstWorld,
  drums: Drums,
  from: { x: number; z: number; yaw: number },
  melee: Melee,
): Burst[] {
  let nearest: Drum | null = null
  let gap = Infinity
  for (const drum of drums.items) {
    if (drum.split) continue
    const distance = Math.hypot(drum.x - from.x, drum.z - from.z)
    if (distance - drum.radius > melee.reach) continue
    const bearing = Math.atan2(-(drum.x - from.x), -(drum.z - from.z))
    const off = Math.abs(angleDelta(from.yaw, bearing))
    if (off > melee.arc + Math.atan2(drum.radius, distance)) continue
    if (!hasLineOfSight(world.level, from.x, from.z, drum.x, drum.z)) continue
    if (distance < gap) {
      gap = distance
      nearest = drum
    }
  }
  const result = nearest ? burst(world, nearest) : null
  return result ? [result] : []
}

/** Living creatures standing within a drum's reach with a clear line to it: what a burst would brine. */
export function inReach(level: Level, drum: Drum, enemies: Enemy[]): Enemy[] {
  return targetable(enemies).filter(
    (e) =>
      !e.def.rooted &&
      isAlive(e.mind) &&
      Math.hypot(e.x - drum.x, e.z - drum.z) <= BURST_REACH &&
      hasLineOfSight(level, drum.x, drum.z, e.x, e.z),
  )
}
