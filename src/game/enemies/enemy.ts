import {
  hasLineOfSight,
  moveWithCollision,
  pushOutOfDiscs,
  type Disc,
} from '../engine/collision.ts'
import { angleDelta } from '../engine/math.ts'
import type { Level } from '../world/level.ts'
import { ENEMIES } from './definitions.ts'
import {
  activeDef,
  createMind,
  damage,
  douse,
  hear,
  isAlive,
  rouse,
  shrivelled,
  SEARCH_SECONDS,
  SEARCH_SWEEP,
  step,
  type EnemyMind,
  type Perception,
} from './fsm.ts'
import type { Cylinder } from './hitscan.ts'
import { cellOf, headingAway, headingTo, pathsFor } from './paths.ts'
import type { EnemyDef } from './types.ts'

/**
 * A live enemy: the pure state machine plus a position in the level.
 *
 * Movement goes through the same swept collision the player uses, so enemies
 * cannot walk through walls and cannot end up inside them. Giving them their
 * own simpler mover is the usual way that happens.
 */

export interface Enemy {
  def: EnemyDef
  mind: EnemyMind
  x: number
  z: number
  /** Facing, radians, same convention as the player's yaw. */
  facing: number
  /** Seconds since spawn, for animation phase offsets. */
  age: number
  /**
   * Unit direction a charger committed to when its wind-up began, or null.
   *
   * A lunge that recomputed the line to the player every tick would home, and
   * a homing lunge cannot be sidestepped -- it just follows you round. Latching
   * the direction at the start of the wind-up is what makes the telegraph mean
   * "move out of the way" rather than "you are about to be hit".
   */
  lungeX: number | null
  lungeZ: number | null
  /** Grid units of knockback still to travel. */
  shoveX: number
  shoveZ: number
  /** Seconds left to travel them in. */
  shoveTime: number
  /** Ticks since it was last hit, which is what the white flash reads. */
  hitAge: number
  /** Where it spawned, and where it goes back to after a fruitless search. */
  postX: number
  postZ: number
  /** Where it last saw the player, or where it was told to look. */
  goalX: number
  goalZ: number
  /** The way it was facing when it began to search, which the sweep centres on. */
  searchFacing: number
  /** Where it last made headway, and how long ago, to notice it is stuck. */
  anchorX: number
  anchorZ: number
  stuckTime: number
  /** Seconds left of the pose that goes with a call. */
  callTime: number
  /** It had noticed nothing on the last tick, which is what the growl reads. */
  wasUnaware: boolean
}

/** How long a knockback takes to play out. */
export const SHOVE_SECONDS = 0.15
/** How long a call is posed. */
export const CALL_POSE_SECONDS = 0.6
/** How near its destination counts as there, grid units. */
const ARRIVED = 0.4
/** It gives up on a destination after this long without this much headway. */
const STUCK_SECONDS = 1
const STUCK_DISTANCE = 0.3
/** How fast the search sweep goes, radians of its cycle per second. */
const SWEEP_RATE = 2

export function spawnEnemy(type: string, x: number, z: number): Enemy {
  const def = ENEMIES[type]
  if (!def) throw new Error(`unknown enemy type: ${type}`)
  return {
    def,
    mind: createMind(def),
    x,
    z,
    facing: 0,
    age: 0,
    lungeX: null,
    lungeZ: null,
    shoveX: 0,
    shoveZ: 0,
    shoveTime: 0,
    hitAge: Infinity,
    postX: x,
    postZ: z,
    goalX: x,
    goalZ: z,
    searchFacing: 0,
    anchorX: x,
    anchorZ: z,
    stuckTime: 0,
    callTime: 0,
    wasUnaware: true,
  }
}

/** Turn rate in radians per second. Slower than the player, deliberately. */
const TURN_SPEED = 4.5

export function updateEnemy(
  enemy: Enemy,
  level: Level,
  playerX: number,
  playerZ: number,
  dt: number,
  /** The player's own footprint, so slugs stop short instead of standing in it. */
  playerRadius = 0,
): void {
  enemy.age += dt
  enemy.hitAge++
  enemy.callTime = Math.max(0, enemy.callTime - dt)

  const dx = playerX - enemy.x
  const dz = playerZ - enemy.z
  const distance = Math.hypot(dx, dz)

  // The enemy's facing uses the same convention as the player's yaw, where
  // forward is (-sin, -cos). Deriving the bearing any other way puts the sight
  // cone somewhere other than where the creature is looking.
  const bearing = Math.atan2(-dx, -dz)

  const returning = enemy.mind.state === 'return'
  const perception: Perception = {
    distance,
    hasLineOfSight: hasLineOfSight(level, enemy.x, enemy.z, playerX, playerZ),
    angleToPlayer: Math.abs(angleDelta(enemy.facing, bearing)),
    arrived:
      enemy.stuckTime >= STUCK_SECONDS ||
      Math.hypot(
        (returning ? enemy.postX : enemy.goalX) - enemy.x,
        (returning ? enemy.postZ : enemy.goalZ) - enemy.z,
      ) <= ARRIVED,
  }

  const before = enemy.mind.state
  const intent = step(enemy.mind, enemy.def, perception, dt)
  if (enemy.mind.didCall) enemy.callTime = CALL_POSE_SECONDS
  if (enemy.mind.contact) {
    enemy.goalX = playerX
    enemy.goalZ = playerZ
  }

  // Latch the lunge line on the tick the wind-up starts, and drop it the tick
  // the attack ends -- a stale direction would steer the next one.
  if (enemy.mind.state === 'attack') {
    if (before !== 'attack' && distance > 1e-4) {
      enemy.lungeX = dx / distance
      enemy.lungeZ = dz / distance
    }
  } else {
    enemy.lungeX = null
    enemy.lungeZ = null
  }

  const contact = enemy.mind.contact
  const targetX = contact ? playerX : enemy.mind.state === 'return' ? enemy.postX : enemy.goalX
  const targetZ = contact ? playerZ : enemy.mind.state === 'return' ? enemy.postZ : enemy.goalZ

  // A charger travels its latched line instead of the live one to the player,
  // so it lunges where you WERE. Everything else finds its way afresh every
  // tick: forward along the paths to its target, or away along the other map,
  // which is how a Spitter gives ground without ever turning its back.
  let heading: { x: number; z: number } | null = null
  if (intent.velocity !== 0) {
    if (enemy.lungeX !== null && enemy.lungeZ !== null) {
      heading = { x: enemy.lungeX, z: enemy.lungeZ }
    } else if (intent.velocity > 0) {
      heading = headingTo(level, enemy.x, enemy.z, targetX, targetZ, enemy.def.radius)
    } else {
      heading = headingAway(level, enemy.x, enemy.z, playerX, playerZ, enemy.def.radius)
    }
  }

  if (enemy.mind.state === 'search') {
    if (before !== 'search') enemy.searchFacing = enemy.facing
    const elapsed = SEARCH_SECONDS - enemy.mind.timer
    enemy.facing = enemy.searchFacing + SEARCH_SWEEP * Math.sin(elapsed * SWEEP_RATE)
  } else if (intent.turn) {
    // At the player while it can see them; otherwise where it is walking, so
    // the sight cone looks down the path rather than through the wall.
    const look = contact || !heading ? bearing : Math.atan2(-heading.x, -heading.z)
    const delta = angleDelta(enemy.facing, look)
    const maxTurn = TURN_SPEED * dt
    enemy.facing += Math.abs(delta) <= maxTurn ? delta : Math.sign(delta) * maxTurn
  }

  if (heading) {
    const travel = Math.abs(intent.velocity) * dt
    const moved = moveWithCollision(
      level,
      enemy.x,
      enemy.z,
      heading.x * travel,
      heading.z * travel,
      enemy.def.radius,
    )
    enemy.x = moved.x
    enemy.z = moved.z
  }

  // Walking somewhere it cannot see the player, and getting nowhere: a body too
  // wide for the way, or another creature standing on the spot. Measured over a
  // second rather than a tick, so a jostle does not read as progress.
  const travelling = enemy.mind.state === before && intent.velocity > 0 && !contact
  if (
    !travelling ||
    Math.hypot(enemy.x - enemy.anchorX, enemy.z - enemy.anchorZ) > STUCK_DISTANCE
  ) {
    enemy.anchorX = enemy.x
    enemy.anchorZ = enemy.z
    enemy.stuckTime = 0
  } else {
    enemy.stuckTime += dt
  }

  slide(enemy, level, dt)

  // Push out of the player rather than merely stopping short of them: a slug
  // can end up inside the player by the player backing into it, and something
  // has to resolve that. The player side only blocks, so this is the only
  // thing that does.
  //
  // The living only. The player already treats corpses as walk-through, but
  // this ran for every enemy, so walking into a dead slug shoved it along the
  // floor -- the body slid ahead of you like a rug. A corpse is scenery.
  if (playerRadius > 0 && isAlive(enemy.mind)) {
    const clear = pushOutOfDiscs(level, enemy.x, enemy.z, enemy.def.radius, [
      { x: playerX, z: playerZ, radius: playerRadius } satisfies Disc,
    ])
    enemy.x = clear.x
    enemy.z = clear.z
  }
}

/**
 * Land one volley on a creature: the damage, the flash and the knockback.
 *
 * Here rather than in main.ts so the game, the bot and the duels apply a hit
 * the same way. `knockback` is the weapon's, and the shove is divided by the
 * creature's radius squared, so a wide body barely moves. The dead are not
 * shoved: a corpse that slides reads as a bug.
 */
export function hitEnemy(
  enemy: Enemy,
  amount: number,
  knockback: number,
  fromX: number,
  fromZ: number,
  rng: () => number,
): void {
  if (!isAlive(enemy.mind)) return
  damage(enemy.mind, enemy.def, amount, rng)
  enemy.hitAge = 0
  // Being hit says where it was fired from.
  if (isAlive(enemy.mind) && !enemy.mind.contact) {
    tell(enemy, fromX, fromZ)
    rouse(enemy.mind)
  }
  if (knockback <= 0) return

  const dx = enemy.x - fromX
  const dz = enemy.z - fromZ
  const distance = Math.hypot(dx, dz)
  if (distance < 1e-6) return
  const push = (amount * knockback) / enemy.def.radius ** 2
  enemy.shoveX += (dx / distance) * push
  enemy.shoveZ += (dz / distance) * push
  enemy.shoveTime = SHOVE_SECONDS
}

/**
 * Land one droplet on a creature. No flash and no knockback: at twenty a
 * second the flash would hold it solid white and hide that it is brined.
 * Like a shot, it says where it was fired from.
 */
export function brineEnemy(enemy: Enemy, amount: number, fromX: number, fromZ: number): void {
  douse(enemy.mind, enemy.def, amount)
  if (isAlive(enemy.mind) && !enemy.mind.contact) {
    tell(enemy, fromX, fromZ)
    rouse(enemy.mind)
  }
}

/** Give a creature somewhere new to go. */
export function tell(enemy: Enemy, x: number, z: number): void {
  enemy.goalX = x
  enemy.goalZ = z
  enemy.stuckTime = 0
}

/**
 * A shot fired at (x, z) floods `radius` cells through everything open, so a
 * shut door stops it. Whoever hears it and has no sight of the player goes to
 * where it came from -- not to wherever the player has got to since.
 */
export function makeNoise(
  enemies: Iterable<Enemy>,
  level: Level,
  x: number,
  z: number,
  radius: number,
): void {
  const steps = pathsFor(level).toward(cellOf(level, x, z))
  for (const enemy of enemies) {
    if (!isAlive(enemy.mind) || enemy.mind.contact) continue
    const away = steps[cellOf(level, enemy.x, enemy.z)]
    if (away < 0 || away > radius) continue
    tell(enemy, x, z)
    hear(enemy.mind)
  }
}

/** Play out this tick's share of a knockback, stopped by walls like any move. */
function slide(enemy: Enemy, level: Level, dt: number): void {
  if (enemy.shoveTime <= 0) return
  let share = 1
  // A creature that died mid-slide stops where it is.
  if (isAlive(enemy.mind)) {
    share = Math.min(1, dt / enemy.shoveTime)
    const moved = moveWithCollision(
      level,
      enemy.x,
      enemy.z,
      enemy.shoveX * share,
      enemy.shoveZ * share,
      enemy.def.radius,
    )
    enemy.x = moved.x
    enemy.z = moved.z
  }
  enemy.shoveX *= 1 - share
  enemy.shoveZ *= 1 - share
  enemy.shoveTime -= dt
  // A sliver of a tick left over is float error, not another step.
  if (share === 1 || enemy.shoveTime < 1e-9) {
    enemy.shoveX = 0
    enemy.shoveZ = 0
    enemy.shoveTime = 0
  }
}

/**
 * How much of a shot gets through, given where it came from.
 *
 * 1 for anything unarmoured, or for a hit that lands outside the plating.
 *
 * The bearing is measured from the ENEMY to the shooter and compared against
 * the direction the enemy is facing, which is the same convention the sight
 * cone uses -- so the side it is looking at is the side it is protecting, and
 * a player who walks around behind it is rewarded for the same reason they are
 * rewarded for staying out of its cone.
 */
export function armourScale(enemy: Enemy, fromX: number, fromZ: number): number {
  // Through the active def, so plating can be part of a phase rather than a
  // fixed property. A shell that survives to the end of a boss fight is a
  // shell the player spends the whole fight walking around; one that cracks
  // is a reward for having got that far.
  const armour = activeDef(enemy.mind, enemy.def).armour
  if (!armour) return 1
  const bearing = Math.atan2(-(fromX - enemy.x), -(fromZ - enemy.z))
  return Math.abs(angleDelta(enemy.facing, bearing)) <= armour.arc ? armour.multiplier : 1
}

/**
 * Damage the burst of a just-killed enemy does to a body at (x, z).
 *
 * Falls off linearly to nothing at the rim, so standing at the edge is worth
 * something -- a flat blast makes the radius a cliff, and a cliff you cannot
 * see is indistinguishable from a bug.
 *
 * Returns 0 for anything with no burst, out of range, not freshly dead, or
 * shrivelled by brine, so the caller can apply it unconditionally.
 */
export function burstDamage(enemy: Enemy, x: number, z: number): number {
  const burst = enemy.def.deathBurst
  if (!burst || !enemy.mind.justDied || shrivelled(enemy.mind)) return 0
  const distance = Math.hypot(x - enemy.x, z - enemy.z)
  if (distance >= burst.radius) return 0
  return burst.damage * (1 - distance / burst.radius)
}

/**
 * Spread a fresh burst to every OTHER living creature in range.
 *
 * `main.ts` already claimed a chain reaction was "the point of them" while
 * only ever applying the burst to the player, so two Slimebloats side by side
 * did nothing to each other. This is the half that was missing.
 *
 * One link per call, not recursion: a creature killed here sets its own
 * `justDied`, and the caller's next pass over the roster picks it up. A chain
 * therefore settles over a few ticks and cannot blow the stack, and each link
 * still emits its own sound and particles through the normal path.
 */
export function burstChain(source: Enemy, roster: Iterable<Enemy>, rng: () => number): void {
  if (!source.def.deathBurst || !source.mind.justDied) return
  for (const other of roster) {
    if (other === source || !isAlive(other.mind)) continue
    const splash = burstDamage(source, other.x, other.z)
    if (splash > 0) {
      damage(other.mind, other.def, splash, rng)
      other.hitAge = 0
    }
  }
}

/** Hit volume in WORLD units. */
export function enemyCylinder(enemy: Enemy, cellSize: number, roomHeight: number): Cylinder {
  return {
    x: enemy.x * cellSize,
    z: enemy.z * cellSize,
    radius: enemy.def.radius * cellSize,
    yMin: 0,
    yMax: enemy.def.height * roomHeight,
  }
}

/** Live enemies only. A corpse must not soak up shots meant for its friends. */
export function targetable(enemies: Enemy[]): Enemy[] {
  return enemies.filter((e) => isAlive(e.mind))
}

/**
 * Push overlapping enemies apart.
 *
 * They collide with walls but not with each other, so several chasing the same
 * player converge on the same point and stack into one composite slug. This is
 * the cheap fix -- resolve overlaps after everyone has moved -- rather than
 * steering, which is what a flocking model would do and is far more machinery
 * than a corridor shooter needs.
 *
 * Two passes. One leaves a chain of three or more still overlapping, because
 * pushing A off B can shove it into C; a second pass settles almost all of it,
 * and anything left resolves on the next tick anyway.
 */
const SEPARATION_PASSES = 2

export function separateEnemies(enemies: Enemy[], level: Level): void {
  // Corpses do not shove. Walking over a dead slug is fine and Doom-like;
  // being blocked by one is not.
  const crowd = enemies.filter((e) => isAlive(e.mind))

  for (let pass = 0; pass < SEPARATION_PASSES; pass++) {
    for (let i = 0; i < crowd.length; i++) {
      for (let j = i + 1; j < crowd.length; j++) {
        const a = crowd[i]
        const b = crowd[j]

        const dx = b.x - a.x
        const dz = b.z - a.z
        const distance = Math.hypot(dx, dz)
        const minimum = a.def.radius + b.def.radius
        if (distance >= minimum) continue

        // Direction and magnitude separately. Substituting a distance of 1 for
        // the coincident case and then deriving the push from it gives a
        // NEGATIVE push, so two slugs standing in exactly the same spot pulled
        // together rather than apart -- and still ended up a nonzero distance
        // from each other, which is why the first version of this test passed.
        let nx: number
        let nz: number
        if (distance < 1e-6) {
          // Derived from the pair's indices rather than randomly, so the result
          // is reproducible. The golden angle just stops successive pairs all
          // choosing the same axis.
          const angle = (i * crowd.length + j) * 2.399963229728653
          nx = Math.cos(angle)
          nz = Math.sin(angle)
        } else {
          nx = dx / distance
          nz = dz / distance
        }

        // Half the overlap each, plus a hair so they end up clear rather than
        // exactly touching -- on the boundary the overlap test still fires and
        // the pair gets pushed again every frame.
        const push = (minimum - distance) / 2 + 1e-3

        // Through moveWithCollision, so separating never pushes anyone into a
        // wall -- which would undo the whole reason enemies have collision.
        const movedA = moveWithCollision(level, a.x, a.z, -nx * push, -nz * push, a.def.radius)
        a.x = movedA.x
        a.z = movedA.z

        const movedB = moveWithCollision(level, b.x, b.z, nx * push, nz * push, b.def.radius)
        b.x = movedB.x
        b.z = movedB.z
      }
    }
  }
}
