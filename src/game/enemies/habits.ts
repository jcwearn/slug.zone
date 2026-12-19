import { circleFits, hasLineOfSight, moveWithCollision } from '../engine/collision.ts'
import { angleDelta, clamp } from '../engine/math.ts'
import { cellAt, edgeShut, isSolid, type Level } from '../world/level.ts'
import type { Enemy } from './enemy.ts'
import { activeDef, BRINE, isAlive, type Intent } from './fsm.ts'
import {
  cellOf,
  clearWalk,
  headingAway,
  headingTo,
  pathsFor,
  walkSteps,
  type Heading,
} from './paths.ts'
import { inArea, roomFacing } from './territory.ts'
import type { Habit, Routine } from './types.ts'

/**
 * How each creature's habit moves it, and its routine before it has noticed
 * anything. The state machine decides what it is doing; this decides where its
 * feet go while it does it.
 */

type Of<K extends Habit['kind']> = Extract<Habit, { kind: K }>

/** How near a spot counts as standing on it. */
const AT = 0.15

/** The most of the way round it tries to go in one stride, radians. */
const ARC = 0.9
const RING_FAR = 4
/**
 * It stops circling after this long without a bite. A moving player keeps moving
 * its side, so much longer and a pack mostly circles.
 */
const PATIENCE = 1
/** The least time between one Grub's chitters, so a pack does not stutter. */
const CHATTER_EVERY = 4
/** Radians of its weave a second. */
const WEAVE_RATE = 4

/** A Spitter that has got less than this far in `CHECK` seconds of retreat is pinned. */
const PINNED = 0.25
const CHECK = 0.4
/** How long a pinned Spitter goes sideways before trying to back off again. */
const ESCAPE = 0.8
/**
 * Backing round a corner loses sight of the player, and walking straight back
 * to look would leave it jittering on the corner while they close.
 */
const BACKING = 1
/** The directions it tries, radians off straight back. */
const FAN = [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4]
/**
 * How far down each it looks, long enough that a way out of a corner counts
 * even when it starts by passing close to the player, and the least a way must
 * gain to be worth taking.
 */
const LOOK_AHEAD = 2
const GAIN = 0.1
/** What the way it is already going is worth over one of equal gain, in cells. */
const STICK = 0.3
/** The nearest the player can be to a cover it waits in. */
const COVER_CLEAR = 2
/** It gives up on reaching a cover, or on stepping out of it, after this long. */
const COVER_TIMEOUT = 4

const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const

export interface Spot {
  x: number
  z: number
}

/** A Spitter's trip into cover and back out, between throws. */
export interface Duck {
  phase: 'go' | 'wait' | 'out'
  cover: Spot
  /** The cell beside the cover that can see the player. */
  peek: Spot
  time: number
}

export interface Move {
  heading: Heading | null
  speed: number
  /** Sideways sway on top of the walk, cells a second. */
  sway?: { x: number; z: number }
}

const centre = (level: Level, cell: number): Spot => ({
  x: (cell % level.width) + 0.5,
  z: Math.floor(cell / level.width) + 0.5,
})

export const slowed = (enemy: Enemy) => (enemy.mind.brine > 0 ? BRINE.speed : 1)

/**
 * The move a habit makes in place of the plain one the state machine asked for,
 * or `plain` when it has nothing to add.
 */
export function habitMove(
  enemy: Enemy,
  level: Level,
  playerX: number,
  playerZ: number,
  intent: Intent,
  plain: Move,
  dt: number,
): Move {
  const habit = enemy.def.habit
  if (!habit) return plain
  switch (habit.kind) {
    case 'pack':
      return packMove(enemy, habit, level, playerX, playerZ, intent, plain, dt)
    case 'sniper':
      return sniperMove(enemy, habit, level, playerX, playerZ, intent, plain, dt)
    case 'bomb': {
      const near = Math.hypot(playerX - enemy.x, playerZ - enemy.z) <= habit.rush.within
      const rushing = near && enemy.mind.contact && intent.velocity > 0
      return rushing ? { ...plain, speed: habit.rush.speed * slowed(enemy) } : plain
    }
    case 'wall':
      return escortMove(enemy, level, playerX, playerZ, intent, plain)
    case 'bull':
      return plain
  }
}

function packMove(
  enemy: Enemy,
  habit: Of<'pack'>,
  level: Level,
  playerX: number,
  playerZ: number,
  intent: Intent,
  plain: Move,
  dt: number,
): Move {
  const { mind } = enemy
  if (mind.state === 'attack') enemy.circling = 0
  if (mind.state !== 'chase') return plain
  const speed = activeDef(mind, enemy.def).speed * slowed(enemy)

  if (enemy.fleeing) {
    // From where it last knew the player to be, once it has lost sight of them.
    const fromX = mind.contact ? playerX : enemy.goalX
    const fromZ = mind.contact ? playerZ : enemy.goalZ
    const away = headingAway(level, enemy.x, enemy.z, fromX, fromZ, enemy.def.radius)
    // Nowhere better to be: cornered, it fights.
    return away ? { heading: away, speed: speed * habit.alone.speed } : plain
  }
  if (!mind.contact || intent.velocity < 0) return plain

  const distance = Math.hypot(enemy.x - playerX, enemy.z - playerZ)
  let move = plain

  // Inside the ring it goes in from whichever side it is on.
  if (enemy.slot !== null && enemy.circling < PATIENCE && distance > habit.ring + AT) {
    const bearing = Math.atan2(enemy.z - playerZ, enemy.x - playerX)
    const out = clamp(distance * 0.6, habit.ring, RING_FAR)
    const angle = bearing + clamp(angleDelta(bearing, enemy.slot), -ARC, ARC)
    const x = playerX + Math.cos(angle) * out
    const z = playerZ + Math.sin(angle) * out
    // A side of the player that is inside a wall is no side to come from.
    if (
      !isSolid(level, Math.floor(x), Math.floor(z)) &&
      hasLineOfSight(level, playerX, playerZ, x, z)
    ) {
      enemy.circling += dt
      move = { heading: headingTo(level, enemy.x, enemy.z, x, z, enemy.def.radius), speed }
    }
  }

  if (
    move.heading &&
    move.speed > 0 &&
    distance > habit.weave.beyond &&
    clearWalk(level, enemy.x, enemy.z, playerX, playerZ, enemy.def.radius)
  ) {
    // The sideways speed whose swing reaches `reach` either side of the line.
    const phase = enemy.postX * 7 + enemy.postZ * 13
    const rate =
      habit.weave.reach * WEAVE_RATE * Math.cos(enemy.age * WEAVE_RATE + phase) * slowed(enemy)
    move = { ...move, sway: { x: -move.heading.z * rate, z: move.heading.x * rate } }
  }
  return move
}

/** Step to one side of the line to the player, turning back after a leg or at a wall. */
function strafe(
  enemy: Enemy,
  habit: Of<'sniper'>,
  level: Level,
  playerX: number,
  playerZ: number,
  dt: number,
): Move {
  const dx = playerX - enemy.x
  const dz = playerZ - enemy.z
  const distance = Math.hypot(dx, dz)
  if (distance < 1e-4) return { heading: null, speed: 0 }
  const speed = activeDef(enemy.mind, enemy.def).speed * slowed(enemy)
  const side = () => ({
    x: (-dz / distance) * enemy.strafeSide,
    z: (dx / distance) * enemy.strafeSide,
  })

  const ahead = side()
  const step = speed * dt
  const moved = moveWithCollision(
    level,
    enemy.x,
    enemy.z,
    ahead.x * step,
    ahead.z * step,
    enemy.def.radius,
  )
  if (
    Math.hypot(moved.x - enemy.x, moved.z - enemy.z) < step / 2 ||
    enemy.strafed >= habit.strafe
  ) {
    enemy.strafeSide = enemy.strafeSide === 1 ? -1 : 1
    enemy.strafed = 0
  }
  enemy.strafed += step
  return { heading: side(), speed }
}

function sniperMove(
  enemy: Enemy,
  habit: Of<'sniper'>,
  level: Level,
  playerX: number,
  playerZ: number,
  intent: Intent,
  plain: Move,
  dt: number,
): Move {
  const { mind, duck } = enemy
  if (mind.state !== 'chase') return plain
  const distance = Math.hypot(enemy.x - playerX, enemy.z - playerZ)
  const speed = activeDef(mind, enemy.def).speed * slowed(enemy)

  if (duck) {
    const towards = (spot: Spot): Move => ({
      heading: headingTo(level, enemy.x, enemy.z, spot.x, spot.z, enemy.def.radius),
      speed,
    })
    const reached = (spot: Spot) => Math.hypot(spot.x - enemy.x, spot.z - enemy.z) < AT
    duck.time += dt
    // Found out at close quarters, cover is no use.
    if (mind.contact && distance <= COVER_CLEAR && duck.phase !== 'out') enemy.duck = null
    else if (duck.phase === 'go') {
      if (reached(duck.cover)) {
        duck.phase = 'wait'
        duck.time = 0
        enemy.tell = 'gurgle'
      } else if (duck.time > COVER_TIMEOUT) enemy.duck = null
      else return towards(duck.cover)
      if (enemy.duck) return { heading: null, speed: 0 }
    } else if (duck.phase === 'wait') {
      if (duck.time < habit.cover.wait) return { heading: null, speed: 0 }
      duck.phase = 'out'
      duck.time = 0
      return towards(duck.peek)
    } else {
      if (mind.contact || reached(duck.peek) || duck.time > COVER_TIMEOUT) enemy.duck = null
      else return towards(duck.peek)
    }
  }

  if (mind.contact) enemy.backing = intent.velocity < 0 ? BACKING : 0
  else if (enemy.backing > 0) {
    enemy.backing -= dt
    const fromX = enemy.goalX
    const fromZ = enemy.goalZ
    if (Math.hypot(enemy.x - fromX, enemy.z - fromZ) < enemy.def.standoff) {
      const away = headingAway(level, enemy.x, enemy.z, fromX, fromZ, enemy.def.radius)
      if (away) return { heading: away, speed }
    }
  }

  if (intent.velocity < 0) {
    const out = () =>
      breakAway(enemy, level, playerX, playerZ, speed) ??
      strafe(enemy, habit, level, playerX, playerZ, dt)
    if (enemy.escape > 0) {
      enemy.escape -= dt
      return out()
    }
    enemy.retreatTime += dt
    if (enemy.retreatTime >= CHECK) {
      if (Math.hypot(enemy.x - enemy.retreatX, enemy.z - enemy.retreatZ) < PINNED) {
        enemy.escape = ESCAPE
      }
      enemy.retreatX = enemy.x
      enemy.retreatZ = enemy.z
      enemy.retreatTime = 0
    }
    if (plain.heading) {
      enemy.breakAngle = null
      return plain
    }
    return out()
  }
  enemy.retreatX = enemy.x
  enemy.retreatZ = enemy.z
  enemy.retreatTime = 0
  enemy.escape = 0
  enemy.breakAngle = null

  if (mind.contact && intent.velocity === 0 && mind.attackCooldown > 0) {
    return strafe(enemy, habit, level, playerX, playerZ, dt)
  }
  return plain
}

/**
 * Where the map has no way to back off, the open direction that gains the most
 * ground on the player: straight back, or along whatever wall is behind.
 */
function breakAway(
  enemy: Enemy,
  level: Level,
  playerX: number,
  playerZ: number,
  speed: number,
): Move | null {
  const away = Math.atan2(enemy.z - playerZ, enemy.x - playerX)
  let best: Move | null = null
  const bar = Math.hypot(enemy.x - playerX, enemy.z - playerZ) + GAIN
  let score = -Infinity
  let chosen = enemy.breakAngle
  for (const turn of FAN) {
    const heading = { x: Math.cos(away + turn), z: Math.sin(away + turn) }
    const end = moveWithCollision(
      level,
      enemy.x,
      enemy.z,
      heading.x * LOOK_AHEAD,
      heading.z * LOOK_AHEAD,
      enemy.def.radius,
    )
    const distance = Math.hypot(end.x - playerX, end.z - playerZ)
    // A way must gain on its own to count; only among those that do, the one already being
    // followed wins a tie. In an alcove two ways along the wall gain the same and each step of
    // one makes the other the better, so by distance alone it steps east, then west, and stays.
    if (distance <= bar) continue
    const sticks =
      enemy.breakAngle !== null && Math.abs(angleDelta(away + turn, enemy.breakAngle)) < 0.4
    if (distance + (sticks ? STICK : 0) > score) {
      score = distance + (sticks ? STICK : 0)
      best = { heading, speed }
      chosen = away + turn
    }
  }
  enemy.breakAngle = best ? chosen : null
  return best
}

/**
 * The nearest cell the player cannot see that is beside one they can, within
 * `within` steps of the creature.
 */
export function findCover(
  level: Level,
  enemy: Enemy,
  playerX: number,
  playerZ: number,
  within: number,
): Duck | null {
  const start = cellOf(level, enemy.x, enemy.z)
  const seen = (cell: number) => {
    const at = centre(level, cell)
    return hasLineOfSight(level, at.x, at.z, playerX, playerZ)
  }
  // A step through a shut door or fallen bars is no step, as in `paths.ts`.
  const open = (cell: number) =>
    NEIGHBOURS.filter(
      ([dx, dz]) =>
        !isSolid(level, (cell % level.width) + dx, Math.floor(cell / level.width) + dz) &&
        !edgeShut(level, cell % level.width, Math.floor(cell / level.width), dx, dz),
    ).map(([dx, dz]) => cell + dz * level.width + dx)

  let ring = [start]
  const visited = new Set(ring)
  for (let steps = 1; steps <= within; steps++) {
    ring = ring.flatMap(open).filter((cell) => !visited.has(cell) && visited.add(cell))
    for (const cell of ring) {
      const at = centre(level, cell)
      if (seen(cell) || Math.hypot(at.x - playerX, at.z - playerZ) <= COVER_CLEAR) continue
      if (!circleFits(level, at.x, at.z, enemy.def.radius)) continue
      const peek = open(cell).find(seen)
      if (peek === undefined) continue
      return { phase: 'go', cover: at, peek: centre(level, peek), time: 0 }
    }
  }
  return null
}

/** Whether a charge has the range and the player the room to avoid it. */
export function canCharge(level: Level, enemy: Enemy, playerX: number, playerZ: number): boolean {
  const { habit } = activeDef(enemy.mind, enemy.def)
  if (habit?.kind !== 'bull') return false
  // Pawing over a roar would leave neither move readable.
  if (enemy.roarTime > 0) return false
  const dx = playerX - enemy.x
  const dz = playerZ - enemy.z
  const distance = Math.hypot(dx, dz)
  if (distance < habit.from || distance > habit.to) return false
  if (!clearWalk(level, enemy.x, enemy.z, playerX, playerZ, enemy.def.radius)) return false
  // Open floor a cell to either side of them, across the line it will run.
  return [1, -1].every(
    (side) =>
      !isSolid(
        level,
        Math.floor(playerX - (dz / distance) * side),
        Math.floor(playerZ + (dx / distance) * side),
      ),
  )
}

function escortMove(
  enemy: Enemy,
  level: Level,
  playerX: number,
  playerZ: number,
  intent: Intent,
  plain: Move,
): Move {
  const spot = enemy.escort
  const { mind } = enemy
  if (!spot || mind.state !== 'chase' || !mind.contact) return plain
  // Holding in reach to bite beats standing guard.
  const inReach = Math.hypot(playerX - enemy.x, playerZ - enemy.z) <= enemy.def.attackRange
  if (inReach && intent.velocity === 0) return plain
  if (Math.hypot(spot.x - enemy.x, spot.z - enemy.z) < AT) return { heading: null, speed: 0 }
  return {
    heading: headingTo(level, enemy.x, enemy.z, spot.x, spot.z, enemy.def.radius),
    speed: activeDef(mind, enemy.def).speed * slowed(enemy),
  }
}

/**
 * What the creatures' habits make of each other, before any of them moves: who
 * runs, which side of the player each Grub takes, and who shields whom.
 */
export function orderGroups(
  level: Level,
  enemies: readonly Enemy[],
  playerX: number,
  playerZ: number,
  dt: number,
): void {
  const living = enemies.filter((e) => isAlive(e.mind))
  const paths = pathsFor(level)
  /** Path distance from `from` to each other living creature that has one. */
  const around = (from: Enemy) => {
    const steps = paths.toward(cellOf(level, from.x, from.z))
    return living
      .filter((other) => other !== from)
      .map((other) => ({ other, away: steps[cellOf(level, other.x, other.z)] }))
      .filter(({ away }) => away >= 0)
  }

  const hunters: Enemy[] = []
  for (const enemy of living) {
    const habit = enemy.def.habit
    if (habit?.kind === 'pack') {
      const nearest = Math.min(...around(enemy).map(({ away }) => away))
      const company = nearest <= habit.alone.within
      enemy.unseen = hasLineOfSight(level, enemy.x, enemy.z, playerX, playerZ)
        ? 0
        : enemy.unseen + dt
      if (company) enemy.braved = false
      if (nearest <= (enemy.fleeing ? habit.alone.meets : habit.alone.within)) {
        enemy.fleeing = false
      } else if (enemy.fleeing && enemy.unseen >= habit.alone.hidden) {
        // It has had its fright: alone or not, it fights until it has had company.
        enemy.fleeing = false
        enemy.braved = true
      } else if (!enemy.fleeing && !enemy.braved && enemy.mind.contact) {
        enemy.fleeing = true
        enemy.tell = 'squeal'
      }
      if (enemy.mind.contact && !enemy.fleeing) hunters.push(enemy)
      else {
        enemy.slot = null
        enemy.circling = 0
      }
    } else if (habit?.kind === 'wall') {
      enemy.escort = null
      if (!enemy.mind.contact) continue
      const ward = around(enemy)
        .filter(
          ({ other, away }) => other.def.id === habit.escort.of && away <= habit.escort.within,
        )
        .sort((a, b) => a.away - b.away)[0]?.other
      if (!ward) continue
      const dx = playerX - ward.x
      const dz = playerZ - ward.z
      const distance = Math.hypot(dx, dz)
      // With the player that close there is no line left to stand on.
      if (distance <= habit.escort.stand) continue
      const x = ward.x + (dx / distance) * habit.escort.stand
      const z = ward.z + (dz / distance) * habit.escort.stand
      if (circleFits(level, x, z, enemy.def.radius)) enemy.escort = { x, z }
    }
  }
  spread(hunters, playerX, playerZ)
}

/** Share the circle round the player evenly, moving each as little as it can. */
function spread(hunters: Enemy[], playerX: number, playerZ: number): void {
  if (hunters.length < 2) {
    for (const enemy of hunters) enemy.slot = null
    return
  }
  const bearing = (e: Enemy) => Math.atan2(e.z - playerZ, e.x - playerX)
  const round = [...hunters].sort((a, b) => bearing(a) - bearing(b))
  const gap = (Math.PI * 2) / round.length
  let sin = 0
  let cos = 0
  round.forEach((enemy, i) => {
    sin += Math.sin(bearing(enemy) - i * gap)
    cos += Math.cos(bearing(enemy) - i * gap)
  })
  const first = Math.atan2(sin, cos)
  round.forEach((enemy, i) => {
    if (enemy.slot === null && enemy.chatterWait <= 0) {
      enemy.tell = 'chitter'
      enemy.chatterWait = CHATTER_EVERY
    }
    enemy.slot = first + i * gap
  })
}

/** A graze goes no farther than this from where it stands, cells. */
const GRAZE_STEP = 2.5
/** The width of the spread a graze or a drift ends up in around the middle of its cell. */
const LOOSE = 0.4
/** It gives a destination up after this long without getting this much nearer. */
const BALKED = 1
const HEADWAY = 0.1
/** How far a perch counts the floor it can see. */
const VISTA = 10

/** What a routine remembers between ticks. */
export interface Stroll {
  rng: () => number
  /** The cells it may stop on, found the first time it needs one. */
  ground: number[] | null
  goal: Spot | null
  /** The two ends of a beat. */
  ends: [Spot, Spot] | null
  /** Seconds left of a pause, or null before it has had a first one. */
  wait: number | null
  /** The nearest it has got to its goal, and how long since it got nearer. */
  nearest: number
  balked: number
  /** The facing its level gave it, which a perch looks out along. */
  posted: number | null
  /** Seconds it has spent perched. */
  perched: number
}

export interface Stride extends Move {
  /** Where to turn while standing, or null to keep looking as it was. */
  face: number | null
  doing: Routine['kind'] | null
}

export function createStroll(rng: () => number, angle?: number): Stroll {
  return {
    rng,
    ground: null,
    goal: null,
    ends: null,
    wait: null,
    nearest: Infinity,
    balked: 0,
    posted: angle ?? null,
    perched: 0,
  }
}

/** Something else has its attention: whatever it was walking to is forgotten. */
export function restRoutine(stroll: Stroll): void {
  stroll.goal = null
  stroll.wait = 0
  stroll.perched = 0
}

/**
 * A door, the floor right beside one, or a gap a single cell wide. A creature
 * may walk through one but does not stop there.
 */
export function isDoorway(level: Level, x: number, z: number): boolean {
  const door = (dx: number, dz: number) => {
    const cell = cellAt(level, x + dx, z + dz)
    return Boolean(cell?.door)
  }
  if (door(0, 0) || NEIGHBOURS.some(([dx, dz]) => door(dx, dz))) return true
  return (
    (isSolid(level, x - 1, z) && isSolid(level, x + 1, z)) ||
    (isSolid(level, x, z - 1) && isSolid(level, x, z + 1))
  )
}

const waysIn = new WeakMap<Level, Int32Array>()
/** Steps from the way into the level with every door counted as open, since the player will open them. */
function wayIn(level: Level): Int32Array {
  let steps = waysIn.get(level)
  if (!steps) {
    steps = walkSteps(level, cellOf(level, level.playerStart.x, level.playerStart.z))
    waysIn.set(level, steps)
  }
  return steps
}

/**
 * Whether a spot is nearer the way into the level than its post is. A creature
 * that wandered that way would see the player, or be near enough to hear a call,
 * when the one the level placed would not, and the opening fight would take in
 * more of them.
 */
function nearerWayIn(level: Level, enemy: Enemy, x: number, z: number): boolean {
  // -1 behind a shut door, where there is no way in to come nearer to.
  // A generated floor counts every door as open, since the player opens them all; a hand-built
  // level keeps to the doors as they stand.
  const steps = level.plan
    ? wayIn(level)
    : pathsFor(level).toward(cellOf(level, level.playerStart.x, level.playerStart.z))
  const there = steps[cellOf(level, x, z)]
  return there >= 0 && there < steps[cellOf(level, enemy.postX, enemy.postZ)]
}

/** Every cell within `reach` steps of its post, in its area, that it can stop in. */
function groundOf(level: Level, enemy: Enemy, reach: number): number[] {
  const { radius } = enemy.def
  const fromPost = pathsFor(level).toward(cellOf(level, enemy.postX, enemy.postZ))
  return level.cells.flatMap((cell) => {
    const index = cell.z * level.width + cell.x
    const steps = fromPost[index]
    const at = centre(level, index)
    const stops =
      steps >= 0 &&
      steps <= reach &&
      !nearerWayIn(level, enemy, at.x, at.z) &&
      !isDoorway(level, cell.x, cell.z) &&
      circleFits(level, at.x, at.z, radius) &&
      inArea(level, enemy.area, enemy.postX, enemy.postZ, at.x, at.z)
    return stops ? [index] : []
  })
}

/** The spots it can walk straight to from (x, z), other than the one it is in. */
function reachable(level: Level, enemy: Enemy, cells: number[], x: number, z: number): Spot[] {
  const here = cellOf(level, x, z)
  return cells
    .filter((cell) => cell !== here)
    .map((cell) => centre(level, cell))
    .filter((at) => clearWalk(level, x, z, at.x, at.z, enemy.def.radius))
}

const pick = <T>(rng: () => number, from: T[]): T | undefined =>
  from[Math.floor(rng() * from.length)]

/** Those that score within `slack` of the best. */
function foremost(spots: Spot[], score: (spot: Spot) => number, slack: number): Spot[] {
  const scored = spots.map((spot) => ({ spot, score: score(spot) }))
  const top = Math.max(...scored.map((s) => s.score))
  return scored.filter((s) => s.score >= top - slack).map((s) => s.spot)
}

/** How much floor can be seen from a spot. */
function vista(level: Level, from: Spot): number {
  return level.cells.filter(
    (cell) =>
      cell.floor &&
      Math.hypot(cell.x + 0.5 - from.x, cell.z + 0.5 - from.z) <= VISTA &&
      hasLineOfSight(level, from.x, from.z, cell.x + 0.5, cell.z + 0.5),
  ).length
}

/** Somewhere to walk to next, or null if it has nowhere. */
function destination(level: Level, enemy: Enemy, stroll: Stroll, routine: Routine): Spot | null {
  if (routine.kind === 'sleep') return null
  stroll.ground ??= groundOf(level, enemy, routine.reach)
  const { rng, ground } = stroll
  const open = reachable(level, enemy, ground, enemy.x, enemy.z)

  switch (routine.kind) {
    case 'perch': {
      const here = cellOf(level, enemy.x, enemy.z)
      const spots = ground.includes(here) ? [...open, centre(level, here)] : open
      return (
        pick(
          rng,
          foremost(spots, (at) => vista(level, at), 2),
        ) ?? null
      )
    }
    case 'beat':
    case 'pace': {
      if (!stroll.ends) {
        const post = { x: enemy.postX, z: enemy.postZ }
        const from = reachable(level, enemy, ground, post.x, post.z)
        const far = pick(
          rng,
          foremost(from, (at) => Math.hypot(at.x - post.x, at.z - post.z), 0.5),
        )
        if (!far) return null
        stroll.ends = [far, post]
      } else stroll.ends.reverse()
      return stroll.ends[0]
    }
    default: {
      const near =
        routine.kind === 'graze'
          ? open.filter((at) => Math.hypot(at.x - enemy.x, at.z - enemy.z) <= GRAZE_STEP)
          : open
      const cell = pick(rng, near)
      if (!cell) return null
      const loose = { x: cell.x + (rng() - 0.5) * LOOSE, z: cell.z + (rng() - 0.5) * LOOSE }
      return circleFits(level, loose.x, loose.z, enemy.def.radius) ? loose : cell
    }
  }
}

/** This tick of a creature's routine, or null if it has none. */
export function routineMove(enemy: Enemy, level: Level, dt: number): Stride | null {
  const { stroll, def } = enemy
  const { routine } = def
  if (!stroll || !routine) return null
  const stand = (face: number | null, doing: Routine['kind'] | null): Stride => ({
    heading: null,
    speed: 0,
    face,
    doing,
  })
  if (routine.kind === 'sleep') return stand(null, enemy.mind.asleep ? 'sleep' : null)
  // Its room is still shut: it has no business yet, and a creature that drifted toward the door
  // in the meantime would be met in the doorway by the player who opens it.
  if (enemy.mind.unopened) return stand(null, null)

  const walks = routine.kind === 'beat' || routine.kind === 'pace'
  const toward = (spot: Spot) => Math.atan2(-(spot.x - enemy.x), -(spot.z - enemy.z))
  const pause = () => {
    if (routine.kind === 'graze') {
      const [least, most] = routine.pause
      return least + stroll.rng() * (most - least)
    }
    return walks ? routine.pause : 0
  }
  // Grazers start partway through a pause, or a roomful would set off as one.
  stroll.wait ??= routine.kind === 'graze' ? stroll.rng() * routine.pause[1] : 0

  if (stroll.wait > 0) {
    stroll.wait -= dt
    // One on a beat turns for the way back before it sets off.
    const face = walks && stroll.goal ? toward(stroll.goal) : null
    return stand(face, routine.kind === 'graze' ? 'graze' : null)
  }

  if (!stroll.goal) {
    stroll.goal = destination(level, enemy, stroll, routine)
    stroll.nearest = Infinity
    stroll.balked = 0
    if (!stroll.goal) {
      // With nowhere to go a grazer goes on grazing where it stands.
      if (routine.kind === 'graze') stroll.wait = pause()
      return stand(null, routine.kind === 'graze' || routine.kind === 'drift' ? routine.kind : null)
    }
  }

  const { goal } = stroll
  const away = Math.hypot(goal.x - enemy.x, goal.z - enemy.z)
  if (away < AT) {
    if (routine.kind === 'perch') {
      const outlook = stroll.posted ?? roomFacing(level, goal.x, goal.z)
      stroll.perched += dt
      return stand(outlook + routine.sweep * Math.sin(stroll.perched * routine.rate), 'perch')
    }
    stroll.wait = pause()
    stroll.goal =
      walks || routine.kind === 'drift' ? destination(level, enemy, stroll, routine) : null
    stroll.nearest = Infinity
    // A drifter is still wallowing as it arrives, or its pose would snap flat
    // for a tick at every spot.
    return stand(null, routine.kind === 'graze' || routine.kind === 'drift' ? routine.kind : null)
  }

  if (away < stroll.nearest - HEADWAY) {
    stroll.nearest = away
    stroll.balked = 0
  } else {
    stroll.balked += dt
    // Something is in the way. It tries elsewhere without stopping to pause,
    // which could leave it standing in a doorway it was passing through.
    if (stroll.balked > BALKED) stroll.goal = null
  }

  const heading = headingTo(level, enemy.x, enemy.z, goal.x, goal.z, def.radius)
  return {
    heading,
    speed: def.speed * routine.pace * slowed(enemy),
    face: heading && Math.atan2(-heading.x, -heading.z),
    doing: routine.kind === 'graze' || routine.kind === 'perch' ? null : routine.kind,
  }
}
