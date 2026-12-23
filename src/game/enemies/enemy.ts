import {
  hasLineOfSight,
  moveWithCollision,
  PLAYER_RADIUS,
  pushOutOfDiscs,
  type Disc,
} from '../engine/collision.ts'
import { angleDelta, mulberry32 } from '../engine/math.ts'
import type { Level } from '../world/level.ts'
import { ENEMIES, NESTS } from './definitions.ts'
import {
  activeDef,
  createMind,
  damage,
  douse,
  endCharge,
  hear,
  isAlive,
  isUnaware,
  platingHit,
  rouse,
  shrivelled,
  SEARCH_SECONDS,
  SEARCH_SWEEP,
  step,
  wound,
  type EnemyMind,
  type Perception,
} from './fsm.ts'
import {
  canCharge,
  createStroll,
  habitMove,
  restRoutine,
  routineMove,
  slowed,
  type Duck,
  type Move,
  type Spot,
  type Stroll,
} from './habits.ts'
import type { Cylinder } from './hitscan.ts'
import { cellOf, headingAway, headingTo, pathsFor, type Heading } from './paths.ts'
import { areaAt, inArea, roomFacing, type Area } from './territory.ts'
import type { EnemyDef, Routine } from './types.ts'

/** A new move announcing itself, which the caller turns into a sound. */
export type Tell =
  | 'chitter'
  | 'squeal'
  | 'gurgle'
  | 'slip'
  | 'hiss'
  | 'snort'
  | 'daze'
  | 'clack'
  | 'scrape'
  | 'lay'
  | 'roar'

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
  /** Damage it takes if this shove ends against a wall; 0 for none. */
  slam: number
  /** It was slammed this tick, for `updateCreatures` to report. */
  slammed: boolean
  /** Ticks since it was last hit, which is what the white flash reads. */
  hitAge: number
  /** Where it spawned, and where it goes back to after a fruitless search. */
  postX: number
  postZ: number
  /** The ground round its post it keeps to; null for an arrival, which goes anywhere. */
  area: Area
  /** Where its routine has got to; null for one with none, such as an arrival. */
  stroll: Stroll | null
  /** The part of its routine to be seen on this tick, and whether it is walking it. */
  doing: Routine['kind'] | null
  strolling: boolean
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
  /** Where the player was while it could see them, and how fast they were going. */
  seen: Spot | null
  velocityX: number
  velocityZ: number
  /** Raised for one tick's worth of `updateCreatures` to report. */
  tell: Tell | null
  /** Seconds left of the pose that goes with a chitter, and until the next. */
  chatterTime: number
  chatterWait: number
  /** Seconds left of the pose that goes with a scrape, and until the next. */
  scrapeTime: number
  scrapeWait: number

  // A Grub: the side of the player it has taken, as a bearing from them, how
  // long it has been working round to it, and whether it is running.
  slot: number | null
  circling: number
  fleeing: boolean
  /** It has run and hidden once since it last had company. */
  braved: boolean
  /** Seconds since it last had a line to the player. */
  unseen: number

  // A Spitter.
  throws: number
  duck: Duck | null
  strafeSide: 1 | -1
  strafed: number
  /** Where it was at the last check that a retreat is getting anywhere. */
  retreatX: number
  retreatZ: number
  retreatTime: number
  /** Seconds left of getting out of a corner sideways. */
  escape: number
  /** The heading it last broke away along, kept so that two ways of equal gain do not flip it every tick; null once it is out. */
  breakAngle: number | null
  /** Seconds it goes on backing off after losing sight of a player on top of it. */
  backing: number
  /** Where the shot that just hit it came from. */
  flinched: Spot | null
  /** Cells and seconds left of a sidestep, and seconds until the next. */
  hop: { x: number; z: number; time: number } | null
  hopWait: number

  /** A Shellback: where to stand to shield a Spitter. */
  escort: Spot | null
  /** A charge has just run into the player. */
  gored: boolean
  /** Seconds left of the pose that goes with laying, and with a roar. */
  layTime: number
  roarTime: number
  /** It roars once, on reaching the phase that has it. */
  roared: boolean
  /** The nest it hatched from, if it did. */
  parent: Enemy | null
  /** Seconds to its next hatching, for a nest; null until it first has cause. */
  hatchIn: number | null
}

/** How long a knockback takes to play out. */
export const SHOVE_SECONDS = 0.15
/** How long a call is posed. */
export const CALL_POSE_SECONDS = 0.6
/** How long laying and a roar are posed. */
export const LAY_SECONDS = 0.8
export const ROAR_SECONDS = 1.2
/** How near its destination counts as there, grid units. */
const ARRIVED = 0.4
/** It gives up on a destination after this long without this much headway. */
const STUCK_SECONDS = 1
const STUCK_DISTANCE = 0.3
/** How fast the search sweep goes, radians of its cycle per second. */
const SWEEP_RATE = 2

/** A creature placed by its level, which faces a way and keeps to an area. */
export interface Posting {
  level: Level
  /** The level's own facing for it; without one it faces into its room. */
  angle?: number
  /** The attempt's seed, which its routine draws from. */
  seed?: number
  /** The level keeps it from any routine. */
  holds?: boolean
  /** The ground it keeps to, in place of what its kind would keep to. */
  area?: Area
}

export function spawnEnemy(type: string, x: number, z: number, posting?: Posting): Enemy {
  const def = ENEMIES[type] ?? NESTS[type]
  if (!def) throw new Error(`unknown enemy type: ${type}`)
  const mind = createMind(def)
  mind.asleep = posting !== undefined && def.routine?.kind === 'sleep'
  // A stream of its own, so a routine never moves the shots' or the pain's draws.
  const stroll =
    posting && def.routine && !posting.holds
      ? createStroll(
          mulberry32((posting.seed ?? 0) ^ Math.imul(cellOf(posting.level, x, z) + 1, 0x9e3779b1)),
          posting.angle,
        )
      : null
  return {
    def,
    mind,
    stroll,
    doing: null,
    strolling: false,
    x,
    z,
    facing: posting ? (posting.angle ?? roomFacing(posting.level, x, z)) : 0,
    area: posting ? (posting.area ?? areaAt(posting.level, def, x, z)) : null,
    age: 0,
    lungeX: null,
    lungeZ: null,
    shoveX: 0,
    shoveZ: 0,
    shoveTime: 0,
    slam: 0,
    slammed: false,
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
    seen: null,
    velocityX: 0,
    velocityZ: 0,
    tell: null,
    chatterTime: 0,
    chatterWait: 0,
    scrapeTime: 0,
    scrapeWait: 0,
    slot: null,
    circling: 0,
    fleeing: false,
    braved: false,
    unseen: 0,
    throws: 0,
    duck: null,
    strafeSide: 1,
    strafed: 0,
    retreatX: x,
    retreatZ: z,
    retreatTime: 0,
    escape: 0,
    breakAngle: null,
    backing: 0,
    flinched: null,
    hop: null,
    hopWait: 0,
    escort: null,
    gored: false,
    layTime: 0,
    roarTime: 0,
    roared: false,
    parent: null,
    hatchIn: null,
  }
}

/**
 * A nest is tallied on its own row and there is no limit to what it hatches, so
 * neither is part of the kill tally.
 */
export function countsAsKill(enemy: Enemy): boolean {
  return !enemy.def.rooted && !enemy.parent
}

/** How long a sidestep takes. */
export const HOP_SECONDS = 0.2
/** How long the chitter and the scrape are posed. */
export const TELL_SECONDS = 0.6
/** A slow turner scrapes when the player is this far off where it looks. */
const SCRAPE_ANGLE = 0.6
const SCRAPE_EVERY = 2
/** How much short of touching a charge still counts as running into you. */
const GORE_REACH = 0.05

/** States whose line is latched as they begin. */
const COMMITTED = new Set(['attack', 'paw', 'charge'])
/** States in which one that is out of its area walks back into it. */
const RETURNS = new Set(['chase', 'investigate', 'return'])
/**
 * What a creature knows of the player this tick. The line of sight is worked
 * out on first read, because the machine asks for it only once the player is within range.
 */
class Sight implements Perception {
  #seen: boolean | undefined = undefined
  readonly #level: Level
  readonly #ax: number
  readonly #az: number
  readonly #bx: number
  readonly #bz: number
  distance: number
  angleToPlayer: number
  arrived: boolean
  canCharge: boolean
  beyond: boolean
  constructor(
    level: Level,
    ax: number,
    az: number,
    bx: number,
    bz: number,
    distance: number,
    angleToPlayer: number,
    arrived: boolean,
    charges: boolean,
    beyond: boolean,
  ) {
    this.#level = level
    this.#ax = ax
    this.#az = az
    this.#bx = bx
    this.#bz = bz
    this.distance = distance
    this.angleToPlayer = angleToPlayer
    this.arrived = arrived
    this.canCharge = charges
    this.beyond = beyond
  }
  get hasLineOfSight(): boolean {
    if (this.#seen === undefined)
      this.#seen = hasLineOfSight(this.#level, this.#ax, this.#az, this.#bx, this.#bz)
    return this.#seen
  }
}

/** Cells beyond its standoff that the player still counts as crowding it. */
const CROWDED = 0.5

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
  enemy.layTime = Math.max(0, enemy.layTime - dt)
  enemy.roarTime = Math.max(0, enemy.roarTime - dt)
  enemy.chatterTime = Math.max(0, enemy.chatterTime - dt)
  enemy.chatterWait = Math.max(0, enemy.chatterWait - dt)
  enemy.scrapeTime = Math.max(0, enemy.scrapeTime - dt)
  enemy.scrapeWait = Math.max(0, enemy.scrapeWait - dt)
  enemy.gored = false

  const dx = playerX - enemy.x
  const dz = playerZ - enemy.z
  const distance = Math.hypot(dx, dz)

  // The enemy's facing uses the same convention as the player's yaw, where
  // forward is (-sin, -cos). Deriving the bearing any other way puts the sight
  // cone somewhere other than where the creature is looking.
  const bearing = Math.atan2(-dx, -dz)

  const within = (atX: number, atZ: number) =>
    inArea(level, enemy.area, enemy.postX, enemy.postZ, atX, atZ)
  const returning = enemy.mind.state === 'return'
  const beyond = !within(enemy.goalX, enemy.goalZ)
  enemy.mind.ducking = enemy.duck !== null
  const perception = new Sight(
    level,
    enemy.x,
    enemy.z,
    playerX,
    playerZ,
    distance,
    Math.abs(angleDelta(enemy.facing, bearing)),
    // Running or hiding, it has not come to the end of a trail.
    !enemy.fleeing &&
      !enemy.mind.ducking &&
      (enemy.stuckTime >= STUCK_SECONDS ||
        Math.hypot(
          (returning ? enemy.postX : enemy.goalX) - enemy.x,
          (returning ? enemy.postZ : enemy.goalZ) - enemy.z,
        ) <= ARRIVED),
    canCharge(level, enemy, playerX, playerZ) && within(playerX, playerZ),
    beyond,
  )

  const before = enemy.mind.state
  const intent = step(enemy.mind, enemy.def, perception, dt)
  // Cover and running away belong to a hunt. The habits only wind them down
  // while chasing, so one kept past it would never let the creature arrive home.
  if (isUnaware(enemy.mind)) {
    enemy.duck = null
    enemy.fleeing = false
    enemy.backing = 0
    enemy.escape = 0
    enemy.breakAngle = null
  }
  if (enemy.mind.didCall) enemy.callTime = CALL_POSE_SECONDS
  if (enemy.mind.contact) {
    enemy.goalX = playerX
    enemy.goalZ = playerZ
    enemy.velocityX = enemy.seen ? (playerX - enemy.seen.x) / dt : 0
    enemy.velocityZ = enemy.seen ? (playerZ - enemy.seen.z) / dt : 0
    enemy.seen = { x: playerX, z: playerZ }
  } else {
    enemy.seen = null
    enemy.velocityX = 0
    enemy.velocityZ = 0
  }
  if (enemy.mind.state !== before) {
    if (enemy.mind.state === 'paw') enemy.tell = 'snort'
    // The shut it put off until its bite landed.
    if (enemy.mind.state === 'tuck') enemy.tell = 'clack'
    if (enemy.mind.state === 'attack' && enemy.def.habit?.kind === 'bomb') enemy.tell = 'hiss'
  }

  // Latch the lunge line on the tick the wind-up starts, and drop it the tick
  // the attack ends -- a stale direction would steer the next one. A charge
  // keeps the line it pawed on.
  if (COMMITTED.has(enemy.mind.state)) {
    if (!COMMITTED.has(before) && distance > 1e-4) {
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
  // which is how a Spitter gives ground without ever turning its back. A habit
  // may then send it somewhere else.
  let plain: Move = { heading: null, speed: Math.abs(intent.velocity) }
  if (intent.velocity !== 0) {
    if (enemy.lungeX !== null && enemy.lungeZ !== null) {
      plain.heading = { x: enemy.lungeX, z: enemy.lungeZ }
    } else if (intent.velocity > 0) {
      plain.heading = headingTo(level, enemy.x, enemy.z, targetX, targetZ, enemy.def.radius)
    } else {
      plain.heading = headingAway(level, enemy.x, enemy.z, playerX, playerZ, enemy.def.radius)
    }
  }
  let move = habitMove(enemy, level, playerX, playerZ, intent, plain, dt)
  const { state } = enemy.mind

  // Its own business, until something stirs it. One that has been fooled once
  // stands guard instead.
  let outlook: number | null = null
  enemy.doing = null
  enemy.strolling = false
  if (state === 'idle' && !enemy.mind.guard) {
    const routine = routineMove(enemy, level, dt)
    if (routine) {
      move = routine
      outlook = routine.face
      enemy.doing = routine.doing
      enemy.strolling = routine.heading !== null
    }
  } else if (enemy.stroll) restRoutine(enemy.stroll)
  const heading = move.speed > 0 ? move.heading : null

  if (state === 'search') {
    if (before !== 'search') enemy.searchFacing = enemy.facing
    const elapsed = SEARCH_SECONDS - enemy.mind.timer
    enemy.facing = enemy.searchFacing + SEARCH_SWEEP * Math.sin(elapsed * SWEEP_RATE)
  } else if ((state === 'paw' || state === 'charge') && enemy.lungeX !== null) {
    enemy.facing = Math.atan2(-enemy.lungeX, -(enemy.lungeZ ?? 0))
  } else if (outlook !== null) {
    turnTo(outlook)
  } else if (intent.turn || (heading && state === 'chase')) {
    // At the player while it can see them; otherwise where it is walking, so
    // the sight cone looks down the path rather than through the wall, and one
    // standing still looks where it was told to. One running away looks where
    // it runs.
    const look =
      contact && (!enemy.fleeing || !heading)
        ? bearing
        : heading
          ? Math.atan2(-heading.x, -heading.z)
          : Math.atan2(-(enemy.goalX - enemy.x), -(enemy.goalZ - enemy.z))
    const delta = turnTo(look)
    if (
      enemy.def.habit?.kind === 'wall' &&
      // Walking its own way it turns at every corner, and tells are heard
      // from anywhere on the level.
      contact &&
      Math.abs(delta) > SCRAPE_ANGLE &&
      enemy.scrapeWait <= 0
    ) {
      enemy.tell = 'scrape'
      enemy.scrapeTime = TELL_SECONDS
      enemy.scrapeWait = SCRAPE_EVERY
    }
  }

  // Running for cover or from the player may take it out of its area. Anything
  // else stops at the edge, and one left outside goes back in.
  const retreating =
    intent.velocity < 0 ||
    enemy.fleeing ||
    enemy.duck !== null ||
    enemy.backing > 0 ||
    enemy.escape > 0
  const inside = within(enemy.x, enemy.z)
  if (!inside && !retreating && RETURNS.has(state)) {
    // Not while going back would only put it where it has to back off again.
    const crowded = contact && distance < activeDef(enemy.mind, enemy.def).standoff + CROWDED
    if (!crowded) {
      const home = headingTo(level, enemy.x, enemy.z, enemy.postX, enemy.postZ, enemy.def.radius)
      walk(home, activeDef(enemy.mind, enemy.def).speed * slowed(enemy))
    }
  } else if (heading) {
    walk(heading, move.speed, move.sway)
  }

  /** Turn as far toward `look` as a tick allows, and say how far off it was. */
  function turnTo(look: number): number {
    const delta = angleDelta(enemy.facing, look)
    const maxTurn = enemy.def.turnSpeed * dt
    enemy.facing += Math.abs(delta) <= maxTurn ? delta : Math.sign(delta) * maxTurn
    return delta
  }

  function walk(way: Heading | null, speed: number, sway?: { x: number; z: number }): void {
    if (!way) return
    const moved = moveWithCollision(
      level,
      enemy.x,
      enemy.z,
      (way.x * speed + (sway?.x ?? 0)) * dt,
      (way.z * speed + (sway?.z ?? 0)) * dt,
      enemy.def.radius,
    )
    if (inside && !retreating && !within(moved.x, moved.z)) {
      // A charge pulls up at its edge, which is not the wall that dazes it.
      if (enemy.mind.state === 'charge') endCharge(enemy.mind, enemy.def)
      return
    }
    enemy.x = moved.x
    enemy.z = moved.z
    if (enemy.mind.state === 'charge') {
      endOfCharge(enemy, playerX, playerZ, playerRadius, moved.hitX || moved.hitZ)
    }
  }

  // Walking somewhere it cannot see the player, and getting nowhere: a body too
  // wide for the way, or another creature standing on the spot. Measured over a
  // second rather than a tick, so a jostle does not read as progress.
  // Waiting at its edge is not being stuck; the state machine times that.
  const waiting = beyond && enemy.mind.state === 'chase'
  const travelling = enemy.mind.state === before && intent.velocity > 0 && !contact && !waiting
  if (
    !travelling ||
    enemy.duck ||
    enemy.fleeing ||
    Math.hypot(enemy.x - enemy.anchorX, enemy.z - enemy.anchorZ) > STUCK_DISTANCE
  ) {
    enemy.anchorX = enemy.x
    enemy.anchorZ = enemy.z
    enemy.stuckTime = 0
  } else {
    enemy.stuckTime += dt
  }

  sidestep(enemy, level, dt)
  slide(enemy, level, dt)

  // Push out of the player rather than merely stopping short of them: a slug
  // can end up inside the player by the player backing into it, and something
  // has to resolve that. The player side only blocks, so this is the only
  // thing that does.
  //
  // The living only. The player already treats corpses as walk-through, but
  // this ran for every enemy, so walking into a dead slug shoved it along the
  // floor -- the body slid ahead of you like a rug. A corpse is scenery.
  if (playerRadius > 0 && isAlive(enemy.mind) && !enemy.def.rooted) {
    const clear = pushOutOfDiscs(level, enemy.x, enemy.z, enemy.def.radius, [
      { x: playerX, z: playerZ, radius: playerRadius } satisfies Disc,
    ])
    enemy.x = clear.x
    enemy.z = clear.z
  }
}

/** A charge ends on whatever it runs into: the player, or a wall that dazes it. */
function endOfCharge(
  enemy: Enemy,
  playerX: number,
  playerZ: number,
  playerRadius: number,
  wall: boolean,
): void {
  const habit = activeDef(enemy.mind, enemy.def).habit
  if (habit?.kind !== 'bull') return
  const reach = enemy.def.radius + (playerRadius || PLAYER_RADIUS) + GORE_REACH
  if (Math.hypot(playerX - enemy.x, playerZ - enemy.z) <= reach) {
    enemy.gored = true
    endCharge(enemy.mind, enemy.def)
  } else if (wall) {
    endCharge(enemy.mind, enemy.def)
    enemy.mind.state = 'daze'
    enemy.mind.timer = habit.daze
    enemy.tell = 'daze'
  }
}

/** Start the sidestep a hit asks for, and play out this tick's share of it. */
function sidestep(enemy: Enemy, level: Level, dt: number): void {
  const habit = enemy.def.habit
  enemy.hopWait = Math.max(0, enemy.hopWait - dt)
  const from = enemy.flinched
  enemy.flinched = null
  if (!isAlive(enemy.mind)) {
    enemy.hop = null
    return
  }
  if (from && habit?.kind === 'sniper' && enemy.hopWait <= 0) {
    const dx = enemy.x - from.x
    const dz = enemy.z - from.z
    const distance = Math.hypot(dx, dz)
    if (distance > 1e-4) {
      const length = habit.sidestep.distance
      const to = (side: number) => ({
        x: (-dz / distance) * length * side,
        z: (dx / distance) * length * side,
      })
      const room = (side: number) => {
        const way = to(side)
        const end = moveWithCollision(level, enemy.x, enemy.z, way.x, way.z, enemy.def.radius)
        return Math.hypot(end.x - enemy.x, end.z - enemy.z)
      }
      const side = enemy.strafeSide
      const other = side === 1 ? -1 : 1
      enemy.hop = { ...to(room(side) >= room(other) ? side : other), time: HOP_SECONDS }
      enemy.hopWait = habit.sidestep.every
      enemy.tell = 'slip'
    }
  }

  const hop = enemy.hop
  if (!hop) return
  const share = Math.min(1, dt / hop.time)
  const moved = moveWithCollision(
    level,
    enemy.x,
    enemy.z,
    hop.x * share,
    hop.z * share,
    enemy.def.radius,
  )
  enemy.x = moved.x
  enemy.z = moved.z
  hop.x *= 1 - share
  hop.z *= 1 - share
  hop.time -= dt
  // A sliver of a tick left over is float error, not another step.
  if (share === 1 || hop.time < 1e-9) enemy.hop = null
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
  how: { through?: boolean; flash?: boolean; slam?: number } = {},
): void {
  if (!isAlive(enemy.mind)) return
  // A cut that `through` plating is not on it: it neither counts towards
  // shutting a shell nor is turned away by one.
  const plated = !how.through && onPlating(enemy, fromX, fromZ)
  // Pickled: brine softens it for everything else.
  if (enemy.mind.brine > 0) amount *= 1 + enemy.mind.pickle
  damage(enemy.mind, enemy.def, amount, rng)
  // A shot that a shut shell turned away shows nothing, and a saw throws chips
  // instead: ten flashes a second would hold the creature solid white.
  if (amount > 0 && how.flash !== false) enemy.hitAge = 0
  if (plated) strikePlating(enemy)
  if (enemy.def.habit?.kind === 'sniper') enemy.flinched = { x: fromX, z: fromZ }
  // Being hit says where it was fired from.
  if (isAlive(enemy.mind) && !enemy.mind.contact) {
    tell(enemy, fromX, fromZ)
    rouse(enemy.mind)
  }
  if (knockback <= 0 || enemy.def.rooted) return

  const dx = enemy.x - fromX
  const dz = enemy.z - fromZ
  const distance = Math.hypot(dx, dz)
  if (distance < 1e-6) return
  const push = (amount * knockback) / enemy.def.radius ** 2
  enemy.shoveX += (dx / distance) * push
  enemy.shoveZ += (dz / distance) * push
  enemy.shoveTime = SHOVE_SECONDS
  // Only a shove that goes on to meet a wall pays it, and a later shove with no
  // slam in it does not carry this one's.
  enemy.slam = how.slam ?? 0
}

function strikePlating(enemy: Enemy): void {
  const open = enemy.mind.state !== 'tuck'
  platingHit(enemy.mind, enemy.def)
  if (open && enemy.mind.state === 'tuck') enemy.tell = 'clack'
}

/**
 * Land one droplet on a creature. No flash and no knockback: at twenty a
 * second the flash would hold it solid white and hide that it is brined.
 * Like a shot, it says where it was fired from.
 */
export function brineEnemy(
  enemy: Enemy,
  amount: number,
  fromX: number,
  fromZ: number,
  pickle = 0,
): void {
  enemy.mind.pickle = Math.max(enemy.mind.pickle, pickle)
  if (onPlating(enemy, fromX, fromZ)) strikePlating(enemy)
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
 * shut door stops it. Whoever hears it within half of that and has no sight of
 * the player goes to where it came from -- not to wherever the player has got
 * to since. Farther off it only turns that way and watches.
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
    if (hear(enemy.mind, away <= radius / 2)) tell(enemy, x, z)
  }
}

/** Grid units a shove must still be moving along an axis for a wall to count as struck. */
const SLAM_MOVE = 0.002

/** Cells between two bodies at which one thrown into the other has struck it. */
const BOWL_GAP = 0.03

/**
 * Wall slam: a creature still sliding from a blow that slams has run into
 * another. Both are hurt, and what is left of the throw passes to the one hit.
 */
export function bowl(enemies: Enemy[]): void {
  for (const thrown of enemies) {
    if (thrown.slam <= 0 || thrown.shoveTime <= 0) continue
    for (const other of enemies) {
      if (other === thrown || !isAlive(other.mind)) continue
      const dx = other.x - thrown.x
      const dz = other.z - thrown.z
      if (Math.hypot(dx, dz) > thrown.def.radius + other.def.radius + BOWL_GAP) continue
      if (dx * thrown.shoveX + dz * thrown.shoveZ <= 0) continue
      const amount = thrown.slam
      thrown.slam = 0
      thrown.slammed = true
      other.slammed = true
      wound(thrown.mind, thrown.def, amount)
      wound(other.mind, other.def, amount)
      other.hitAge = 0
      if (!other.def.rooted) {
        other.shoveX += thrown.shoveX
        other.shoveZ += thrown.shoveZ
        other.shoveTime = SHOVE_SECONDS
        other.slam = amount
      }
      break
    }
  }
}

/** Play out this tick's share of a knockback, stopped by walls like any move. */
function slide(enemy: Enemy, level: Level, dt: number): void {
  if (enemy.shoveTime <= 0) return
  let share = 1
  // A creature that died mid-slide stops where it is.
  if (isAlive(enemy.mind)) {
    share = Math.min(1, dt / enemy.shoveTime)
    const stepX = enemy.shoveX * share
    const stepZ = enemy.shoveZ * share
    const moved = moveWithCollision(level, enemy.x, enemy.z, stepX, stepZ, enemy.def.radius)
    enemy.x = moved.x
    enemy.z = moved.z
    // Stopped by a wall it was still travelling towards, not merely brushing one.
    const slammed =
      (moved.hitX && Math.abs(stepX) > SLAM_MOVE) || (moved.hitZ && Math.abs(stepZ) > SLAM_MOVE)
    if (slammed && enemy.slam > 0) {
      wound(enemy.mind, enemy.def, enemy.slam)
      enemy.slam = 0
      enemy.slammed = true
    }
  }
  enemy.shoveX *= 1 - share
  enemy.shoveZ *= 1 - share
  enemy.shoveTime -= dt
  // A sliver of a tick left over is float error, not another step.
  if (share === 1 || enemy.shoveTime < 1e-9) {
    enemy.slam = 0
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
  if (!onPlating(enemy, fromX, fromZ)) return 1
  // Shut, nothing gets through the front at all.
  return enemy.mind.state === 'tuck' ? 0 : activeDef(enemy.mind, enemy.def).armour!.multiplier
}

/** Whether a shot from (fromX, fromZ) lands on the plated side. */
function onPlating(enemy: Enemy, fromX: number, fromZ: number): boolean {
  // Through the active def, so plating can be part of a phase rather than a
  // fixed property. A shell that survives to the end of a boss fight is a
  // shell the player spends the whole fight walking around; one that cracks
  // is a reward for having got that far.
  const armour = activeDef(enemy.mind, enemy.def).armour
  if (!armour) return false
  const bearing = Math.atan2(-(fromX - enemy.x), -(fromZ - enemy.z))
  return Math.abs(angleDelta(enemy.facing, bearing)) <= armour.arc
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
  // A nest does not give way, and neither does a sleeper: shoved along by
  // creatures walking past, it would end up elsewhere without ever waking.
  const fixed = (e: Enemy) => e.def.rooted || e.mind.asleep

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
        if (fixed(a) && fixed(b)) continue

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
        // the pair gets pushed again every frame. Whoever meets one that does
        // not give way takes the whole of it.
        const share = fixed(a) || fixed(b) ? 1 : 0.5
        const push = (minimum - distance) * share + 1e-3

        // Through moveWithCollision, so separating never pushes anyone into a
        // wall -- which would undo the whole reason enemies have collision.
        if (!fixed(a)) {
          const moved = moveWithCollision(level, a.x, a.z, -nx * push, -nz * push, a.def.radius)
          a.x = moved.x
          a.z = moved.z
        }
        if (!fixed(b)) {
          const moved = moveWithCollision(level, b.x, b.z, nx * push, nz * push, b.def.radius)
          b.x = moved.x
          b.z = moved.z
        }
      }
    }
  }
}
