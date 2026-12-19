import { hasLineOfSight, PLAYER_RADIUS, raycast, type Disc } from '../engine/collision.ts'
import type { Action } from '../engine/input.ts'
import { mulberry32 } from '../engine/math.ts'
import type { Level } from '../world/level.ts'
import {
  buildDoors,
  doorAt,
  tickDoors,
  tryOpen,
  unseal,
  useTarget,
  type Door,
} from '../world/doors.ts'
import { postingOf } from '../rooms/posting.ts'
import {
  chestsTotal,
  comingTotal,
  countsItem,
  CRATE_REACH,
  crateAhead,
  crateHolds,
  crateReady,
  createRooms,
  enterRoom,
  roomDoor,
  secretWall,
  exitCleared,
  hatchesHere,
  openCrate,
  shotFired,
  takeCrate,
  tickRooms,
  tradeCrate,
  tradePays,
  type RoomEvent,
  type Rooms,
  type RoomsContext,
} from '../rooms/rooms.ts'
import { rollEntities } from '../world/roll.ts'
import { worldSpace, type WorldSpace } from '../world/space.ts'
import { createPlayer, EYE_HEIGHT, updatePlayer, type PlayerState } from '../player/controller.ts'
import { createHealth, damagePlayer, tickHealth, type PlayerHealth } from '../player/health.ts'
import { aimDirection, shotEndpoint } from '../player/aim.ts'
import { pushPlayer } from '../player/controller.ts'
import { collect, createPickups, pickupsTouching, type Pickup } from '../pickups/pickups.ts'
import {
  createArsenal,
  definition,
  fire,
  givePerk,
  perkFired,
  tickArsenal,
  weaponOf,
  type Arsenal,
} from '../weapons/arsenal.ts'
import { bankAim, bounce } from '../weapons/bounce.ts'
import { offer } from '../weapons/perks.ts'
import { chainFor, spillFor, spreadFire, spreadRot } from '../weapons/perkfx.ts'
import { Puddles } from '../weapons/puddles.ts'
import {
  blastDrums,
  burst,
  burstDrums,
  cutDrums,
  Drums,
  isDrum,
  type Drum,
  shotDrum,
  type BurstWorld,
} from '../weapons/drums.ts'
import type { WeaponDef } from '../weapons/types.ts'
import { Droplets } from '../weapons/droplets.ts'
import { landBlocks, litBy } from '../weapons/blast.ts'
import { cut, gapTo, landReturned, pullCord, turnSpit } from '../weapons/melee.ts'
import { along, armHit, ARM_FALL, grainHit, pierced } from '../weapons/grain.ts'
import { SaltLines } from '../weapons/saltline.ts'
import {
  armourScale,
  brineEnemy,
  countsAsKill,
  enemyCylinder,
  hitEnemy,
  makeNoise,
  spawnEnemy,
  targetable,
  type Enemy,
} from '../enemies/enemy.ts'
import { updateCreatures, type CreatureEvent } from '../enemies/creatures.ts'
import { activeDef, isAlive } from '../enemies/fsm.ts'
import { nestsLeft, sealHolds } from '../enemies/objective.ts'
import { createAmbushes, type Ambush } from '../enemies/spawner.ts'
import { AUTOAIM_CONE, verticalAutoAim, type HitCandidate } from '../enemies/hitscan.ts'
import { Globs } from '../enemies/projectiles.ts'
import { atExit, createSession, tickRun, type Session } from '../session.ts'

/**
 * The game with nothing drawn: everything main.ts keeps for one level, and the
 * tick that moves it. The level bot, the duels and the playtest players all
 * drive this one.
 *
 * The creatures' tick is `updateCreatures`, the one main.ts calls. The order
 * of everything around it -- shots before creatures, creatures before globs --
 * is written out here a second time, so reordering main.ts will not fail
 * anything.
 *
 * A tick is `shoot` if the trigger is held, then `openAhead`, then `advance`.
 */

export const STEP = 1 / 60
/** How far past a plated body's edge a lick is put, cells. */
const BEHIND_GAP = 0.3
/** How far round from its facing it is put, which is past any plating arc. */
const BEHIND_ANGLE = 2

/** Yaw that points from (fromX,fromZ) at (toX,toZ), player convention. */
export const facing = (fromX: number, fromZ: number, toX: number, toZ: number) =>
  Math.atan2(-(toX - fromX), -(toZ - fromZ))

export interface SimWorld {
  level: Level
  space: WorldSpace
  rng: () => number
  player: PlayerState
  health: PlayerHealth
  arsenal: Arsenal
  doors: Door[]
  /** The rooms of a generated level, or null for a hand-built one. */
  rooms: Rooms | null
  pickups: Pickup[]
  enemies: Enemy[]
  ambushes: Ambush[]
  globs: Globs
  droplets: Droplets
  blocks: Droplets
  puddles: Puddles
  /** The brine drums of this level and which are split. */
  drums: Drums
  saltLines: SaltLines
  /** Times each perk has done something this run. */
  perkCount: Map<string, number>
  /** What the player has done at crates this run. */
  crates: { opened: number; taken: number; traded: number; gained: number }
  /** Crates worked to the end, by room: one the player could not use at the time is not walked back to. */
  cratesDone: Set<number>
  /** Seconds the player has stood at an open crate. */
  crateWait: number
  /** Whether this player looks for hidden walls, and how many it has opened. */
  findsSecrets: boolean
  secretsFound: number
  /** Whether a perk chest's choice is taken, so a run can be played with perks off for comparison. */
  takesPerks: boolean
  session: Session
  /** Seconds played. */
  t: number
  /** Health and armour lost so far. */
  damageTaken: number
  /** What the rooms did on the last tick. */
  roomEvents: RoomEvent[]
  entered: RoomEvent[]
  /** Told after each thing that can change a creature, for telemetry. */
  watch?: (phase: 'struck' | 'thought' | 'woken', events: readonly CreatureEvent[]) => void
}

/** A level as an attempt on it starts, with `seed` deciding who stands where. */
export function createSim(level: Level, seed: number): SimWorld {
  return buildSim(
    level,
    mulberry32(seed),
    rollEntities(level, seed)
      .filter((e) => e.type !== 'pickup')
      .map((e) => spawnEnemy(e.type, e.x, e.z, postingOf(level, e, seed))),
  )
}

/** The same world around creatures the caller placed, as a duel does. */
export function buildSim(level: Level, rng: () => number, enemies: Enemy[]): SimWorld {
  const pickups = createPickups(level)
  return {
    level,
    space: worldSpace(level),
    rng,
    player: createPlayer(level),
    health: createHealth(),
    arsenal: createArsenal(),
    doors: buildDoors(level),
    rooms: createRooms(level),
    pickups,
    enemies,
    ambushes: createAmbushes(level),
    globs: new Globs(),
    droplets: new Droplets(),
    blocks: new Droplets(),
    puddles: new Puddles(),
    drums: new Drums(level),
    saltLines: new SaltLines(),
    perkCount: new Map(),
    crates: { opened: 0, taken: 0, traded: 0, gained: 0 },
    cratesDone: new Set(),
    crateWait: 0,
    takesPerks: true,
    findsSecrets: false,
    secretsFound: 0,
    session: createSession(
      level,
      enemies.filter(countsAsKill).length +
        level.ambushes.flatMap((a) => a.creatures).length +
        comingTotal(level),
      pickups.length + chestsTotal(level),
      nestsLeft(enemies),
    ),
    t: 0,
    damageTaken: 0,
    roomEvents: [],
    entered: [],
  }
}

const candidates = (world: SimWorld, enemies: Enemy[]) =>
  enemies.map((enemy) => ({
    target: enemy,
    cylinder: enemyCylinder(enemy, world.level.cellSize, world.level.wallHeight),
    hidden: () => !hasLineOfSight(world.level, world.player.x, world.player.z, enemy.x, enemy.z),
  }))

/** What a burst reads of the world. */
export const burstWorld = (world: SimWorld): BurstWorld => ({
  level: world.level,
  enemies: world.enemies,
  puddles: world.puddles,
})

/** Creatures and still-whole drums together, for an aim that is helped onto either. */
const aimables = (world: SimWorld, enemies: Enemy[]): HitCandidate<Enemy | Drum>[] => [
  ...candidates(world, enemies),
  ...world.drums.candidates(),
]

/**
 * Point the player where they would throw a block at `target`: at its body, or
 * for a plated one on the floor beside and behind it, so the blast gets past
 * the plating.
 */
function aimBehind(world: SimWorld, target: Enemy): void {
  if (!activeDef(target.mind, target.def).armour) return
  const { player, level } = world
  const out = target.def.radius + BEHIND_GAP
  // `facing` uses the player's yaw convention: forward is (-sin, -cos).
  const bearing = target.facing + BEHIND_ANGLE
  const x = target.x - Math.sin(bearing) * out
  const z = target.z - Math.cos(bearing) * out
  player.yaw = facing(player.x, player.z, x, z)
  const flat = Math.hypot(x - player.x, z - player.z) * level.cellSize
  player.pitch = Math.atan2(-world.space.eyeY(EYE_HEIGHT), Math.max(flat, 1e-6))
}

export interface ShotOptions {
  /** Snap a pellet's height to a target, as the game does. */
  autoAim: boolean
  /** Throw a lick past this creature's plating rather than along the aim. */
  behind?: Enemy
}

/**
 * Hold the trigger for this tick. A tick without this call lets go of it, so a
 * caller that does not want to shoot must not call `fire` itself.
 */
export function shoot(world: SimWorld, { autoAim, behind }: ShotOptions): boolean {
  const { player, level, arsenal, rng } = world
  const pull = pullCord(arsenal, level, player, world.enemies)
  if (pull) player.push = pull
  const result = fire(arsenal, rng)
  if (!result.fired) return false
  if (world.rooms) shotFired(world.rooms, roomsContext(world))
  const weapon = result.def!
  const alive = targetable(world.enemies)
  makeNoise(world.enemies, level, player.x, player.z, weapon.noise)
  const shooter = () => ({ ...player, eyeY: world.space.eyeY(EYE_HEIGHT) })
  if (weapon.melee) {
    for (const { enemy, killed } of cut(weapon, level, player, world.enemies, rng)) {
      if (!killed) continue
      const dropped = spillFor(weapon, arsenal, world.health, enemy.x, enemy.z)
      if (dropped) world.pickups.push(dropped)
    }
    cutDrums(burstWorld(world), world.drums, player, weapon.melee)
  } else if (weapon.lob) {
    if (behind) aimBehind(world, behind)
    world.blocks.lob(weapon, shooter(), level, aimables(world, alive), AUTOAIM_CONE)
  } else if (weapon.droplet) {
    const targets = aimables(world, alive)
    const from = shooter()
    for (const offset of result.angles!) {
      world.droplets.launch(weapon, from, offset, level.cellSize, targets, AUTOAIM_CONE)
    }
  } else {
    volley(world, weapon, result.angles!, alive, autoAim, result.packed, result.round)
  }
  world.watch?.('struck', [])
  return true
}

/** Every pellet, then each creature's total as one hit. */
function volley(
  world: SimWorld,
  weapon: WeaponDef,
  angles: number[],
  alive: Enemy[],
  autoAim: boolean,
  packed = false,
  round: number[] = [],
): void {
  const { player, rng } = world
  const s = world.level.cellSize
  const targets = candidates(world, alive)
  const aimTargets = aimables(world, alive)
  const eyeY = world.space.eyeY(EYE_HEIGHT)
  const x = player.x * s
  const z = player.z * s
  const range = weapon.range * s
  const totals = new Map<Enemy, number>()
  for (const offset of angles) {
    const raw = aimDirection(player.yaw + offset, player.pitch)
    // Pouring at the floor is aimed at the floor: see main.ts.
    const pouring = weapon.mods.line > 0 && player.pitch < POUR_PITCH
    const assisted =
      autoAim && !pouring
        ? verticalAutoAim(x, eyeY, z, raw.x, raw.y, raw.z, aimTargets, range, AUTOAIM_CONE)
        : raw
    const dir = weapon.mods.bounce
      ? bankAim({ x, y: eyeY, z }, raw, assisted, aimTargets, range)
      : assisted
    // A grain is stopped by the first wall or shut door on its line, as in main.ts, so a shot
    // never reaches the next room.
    const end = grainEnd(world, dir, range)
    const wall = end.wall
    const origin = { x, y: eyeY, z }
    const reachTo = wall ? wall.along : range
    const struck = along(origin, dir, targets, reachTo)
    // A drum nearer than the first creature is what the grain meets, and the grain ends there.
    const drum = shotDrum(world.drums, origin, dir, reachTo)
    if (drum && (!struck[0] || drum.distance < struck[0].distance)) {
      burst(burstWorld(world), drum.drum)
      continue
    }
    const through =
      weapon.mods.pierce && struck[0]
        ? pierced(world.level, origin, dir, struck[0], targets, range)
        : struck.slice(0, 1)
    const hits = through.map((hit) =>
      grainHit(weapon, world.arsenal, hit.target, hit.distance / s, player.x, player.z, { packed }),
    )
    if (hits.length > 1) perkFired(world.arsenal, 'rocksalt')
    if (hits.length === 0 && wall && weapon.mods.bounce) {
      const second = bounce(world.level, weapon, origin, dir, wall.along, wall.normal, targets)
      if (second?.hit)
        hits.push(
          grainHit(
            weapon,
            world.arsenal,
            second.hit.target,
            second.travelled / s,
            second.wall.x / s,
            second.wall.z / s,
            { packed, banked: true },
          ),
        )
    }
    if (hits.length === 0 && end.floor && weapon.mods.line > 0)
      world.saltLines.add(end.floor.x / s, end.floor.z / s, weapon.mods.line)
    for (const hit of hits) totals.set(hit.target, (totals.get(hit.target) ?? 0) + hit.damage)
  }
  for (const heading of round) {
    const yaw = player.yaw + heading
    const hit = armHit(world.level, player.x, player.z, yaw, world.enemies)
    if (hit) {
      const { target, damage } = grainHit(
        weapon,
        world.arsenal,
        hit.target,
        hit.distance,
        player.x,
        player.z,
      )
      totals.set(target, (totals.get(target) ?? 0) + damage)
    } else if (weapon.mods.line > 0) {
      const wall = raycast(
        world.level,
        player.x,
        player.z,
        -Math.sin(yaw),
        -Math.cos(yaw),
        ARM_FALL,
      )
      const far = wall ? wall.distance - 0.1 : ARM_FALL
      world.saltLines.add(
        player.x - Math.sin(yaw) * far,
        player.z - Math.cos(yaw) * far,
        weapon.mods.line,
      )
    }
  }
  for (const [enemy, total] of totals) {
    const wasAlive = isAlive(enemy.mind)
    hitEnemy(enemy, total, weapon.knockback, player.x, player.z, rng, { slam: weapon.mods.slam })
    if (wasAlive && !isAlive(enemy.mind)) chainFor(weapon, world.arsenal, enemy)
  }
}

/** Look down by this much and a Salt line is poured where the crosshair is, not aimed for you. */
export const POUR_PITCH = -0.2

/** Where a grain along `dir` ends: at a wall, in world units along it, on the floor, or neither. */
function grainEnd(
  world: SimWorld,
  dir: { x: number; y: number; z: number },
  range: number,
): {
  wall: { along: number; normal: { x: number; z: number } } | null
  floor: { x: number; z: number } | null
} {
  const { level, player, space } = world
  const s = level.cellSize
  const flat = Math.hypot(dir.x, dir.z)
  const wall = flat > 1e-6 ? raycast(level, player.x, player.z, dir.x, dir.z, range / s) : null
  const end = shotEndpoint(
    space.eyeY(EYE_HEIGHT),
    dir,
    (wall ? wall.distance : Infinity) * s,
    range,
    space.floorY,
    space.ceilingY,
  )
  return {
    wall:
      end.stoppedBy === 'wall' && wall
        ? { along: end.distance, normal: { x: wall.normalX, z: wall.normalZ } }
        : null,
    floor:
      end.stoppedBy === 'floor'
        ? { x: player.x * s + dir.x * end.distance, z: player.z * s + dir.z * end.distance }
        : null,
  }
}

/** How far past its reach a cutter starts the chain, so it is up to speed on arrival. */
export const SPIN_LEAD = 0.6

/**
 * Walk a cutter at `target` until it is within reach, and say whether to put
 * the trigger down: a bite is only as good as the distance closed to land it.
 * The player is aimed first, because movement is relative to the yaw.
 */
export function closeIn(world: SimWorld, target: Enemy, held?: Set<Action>): { cutting: boolean } {
  const melee = definition(world.arsenal).melee
  if (!melee) return { cutting: false }
  const gap = gapTo(world.player, target)
  if (held && gap > melee.reach) {
    // Running, since a Grub backing away is quicker than a walking player.
    held.add('forward')
    held.add('run')
  }
  const { cord } = definition(world.arsenal).mods
  const reach = cord > 0 && world.arsenal.cordRest <= 0 ? cord : melee.reach + SPIN_LEAD
  return { cutting: gap <= reach }
}

/**
 * A scripted player takes one of the three perks a chest offers, at random,
 * from the world's own stream: it has no preference of its own to measure.
 */
function chooseAtRandom(world: SimWorld): void {
  if (!world.takesPerks) return
  const choices = offer(world.arsenal.owned, world.arsenal.perks, world.rng)
  if (choices.length === 0) return
  givePerk(world.arsenal, choices[Math.floor(world.rng() * choices.length)].id)
}

/** What the rooms read of the world. */
export function roomsContext(world: SimWorld): RoomsContext {
  return {
    enemies: world.enemies,
    player: world.player,
    doors: world.doors,
    pickups: world.pickups,
    health: world.health,
    arsenal: world.arsenal,
    rng: world.rng,
  }
}

/** A test player gives an item up for health at or below this much. */
export const TRADE_BELOW = 50
/** Seconds a test player looks at what a crate holds before it chooses, as a person reads the lines. */
const CRATE_LOOK = 0.5

/**
 * Work the crate the player stands at: face it, lift the lid, look, then take
 * everything or give it up for health when low. True while it is busy there,
 * so the caller stands still for the tick. The player is never asked for a
 * crate it cannot see from where it is.
 */
/** Whether this player still has a hidden wall it means to open, from a room it has cleared. */
export function secretLeft(world: SimWorld): boolean {
  const at = world.level.plan?.secret
  if (!at || !world.rooms || !world.findsSecrets) return false
  return (
    secretWall(world.rooms, at) === 'open' && doorAt(world.doors, at.x, at.z)!.phase === 'closed'
  )
}

/** At a hidden wall it knows of: turn to it and use it. */
export function workSecret(world: SimWorld): boolean {
  const at = world.level.plan?.secret
  if (!at) return false
  const door = doorAt(world.doors, at.x, at.z)!
  const { player } = world
  if (door.phase === 'opening' && Math.hypot(at.x + 0.5 - player.x, at.z + 0.5 - player.z) < 1.4)
    return world.findsSecrets
  if (!secretLeft(world)) return false
  const fx = at.x - at.dx + 0.5
  const fz = at.z - at.dz + 0.5
  if (Math.hypot(fx - player.x, fz - player.z) > 0.4) return false
  player.yaw = facing(player.x, player.z, at.x + 0.5, at.z + 0.5)
  if (tryOpen(world.doors, at.x, at.z).outcome === 'opened') world.secretsFound++
  return true
}

export function workCrates(world: SimWorld): boolean {
  const { rooms, player, health } = world
  if (!rooms) return false
  for (const room of rooms.level.plan!.rooms) {
    if (!room.chest || world.cratesDone.has(room.id)) continue
    const dx = room.chest.x + 0.5 - player.x
    const dz = room.chest.z + 0.5 - player.z
    if (Math.hypot(dx, dz) > CRATE_REACH - 0.2) continue
    if (!crateReady(rooms, room.id) && !crateHolds(rooms, room.id)) continue
    player.yaw = facing(player.x, player.z, room.chest.x + 0.5, room.chest.z + 0.5)
    player.pitch = 0
    if (crateAhead(rooms, player, (r) => r === room.id) !== room.id) continue

    if (crateReady(rooms, room.id)) {
      openAt(world, room.id)
      world.crateWait = 0
      return true
    }
    world.crateWait += STEP
    if (world.crateWait < CRATE_LOOK) return true
    world.cratesDone.add(room.id)
    world.crateWait = 0
    if (health.hp <= TRADE_BELOW && tradePays(health) > 0) giveUp(world, room.id)
    else takeFrom(world, room.id)
    return true
  }
  return false
}

function openAt(world: SimWorld, room: number): boolean {
  if (!world.rooms || !openCrate(world.rooms, room, roomsContext(world))) return false
  world.crates.opened++
  return true
}

/** A tap at a crate: everything in it. */
function takeFrom(world: SimWorld, room: number): boolean {
  const { rooms, health, arsenal, crates } = world
  if (!rooms) return false
  const took = takeCrate(rooms, room, { health, arsenal })
  if (took.any) crates.taken++
  if (took.counts) world.session.items++
  if (took.perk) chooseAtRandom(world)
  return took.any
}

/** A hold at a crate: the item given up for health. */
function giveUp(world: SimWorld, room: number): boolean {
  if (!world.rooms) return false
  const paid = tradeCrate(world.rooms, room, world.health)
  if (paid.gained === 0) return false
  world.crates.traded++
  world.crates.gained += paid.gained
  if (paid.counts) world.session.items++
  return true
}

/** The crate the player is within reach of and looking at, for those that `want` it, or -1. */
const crateInView = (world: SimWorld, want: (rooms: Rooms, room: number) => boolean): number =>
  world.rooms ? crateAhead(world.rooms, world.player, (r) => want(world.rooms!, r)) : -1

/** Take everything in the open crate the player is facing. */
export function takeAhead(world: SimWorld): boolean {
  const room = crateInView(world, crateHolds)
  return room >= 0 && takeFrom(world, room)
}

/** Give up what is in the open crate the player is facing, for health. */
export function tradeAhead(world: SimWorld): boolean {
  const room = crateInView(world, crateHolds)
  return room >= 0 && giveUp(world, room)
}

/** Open whatever shut thing the player is facing and can open: a crate first, then a door. */
export function openAhead(world: SimWorld): boolean {
  const { player, level } = world
  const crate = crateInView(world, crateReady)
  if (crate >= 0) return openAt(world, crate)
  const ahead = useTarget(level, player.x, player.z, player.yaw)
  if (!ahead) return false
  if (world.rooms && secretWall(world.rooms, ahead)) return false
  const room = world.rooms ? roomDoor(world.rooms, ahead, player) : null
  if (room === 'step') return false
  const opened = tryOpen(world.doors, ahead.x, ahead.z).outcome === 'opened'
  if (opened && room === 'enter')
    world.entered.push(...enterRoom(world.rooms!, roomsContext(world), ahead))
  return opened
}

export interface Tick {
  events: CreatureEvent[]
  /** Something on the floor was taken. */
  picked: boolean
  unsealed: boolean
  finished: boolean
}

/** Move the player by what is held, then everything else by one step. */
export function advance(world: SimWorld, held: ReadonlySet<Action>): Tick {
  const { level, player, health, arsenal, rng, enemies, session } = world
  const space = world.space

  tickDoors(world.doors, level, STEP)
  const blockers: Disc[] = targetable(enemies).map((e) => ({
    x: e.x,
    z: e.z,
    radius: e.def.radius,
  }))
  updatePlayer(
    player,
    level,
    { isDown: (a) => held.has(a), consumeLook: () => ({ yaw: 0, pitch: 0 }) },
    STEP,
    blockers,
  )

  let picked = false
  for (const item of pickupsTouching(world.pickups, player.x, player.z, PLAYER_RADIUS)) {
    const result = collect(item.def, { health, arsenal })
    if (!result.taken) continue
    item.taken = true
    if (result.perk) chooseAtRandom(world)
    if (countsItem(world.rooms, item)) session.items++
    picked = true
  }

  const melter = weaponOf(arsenal, 'icemelter')
  for (const outcome of world.droplets.step(level, STEP, aimables(world, targetable(enemies)))) {
    if (outcome.kind === 'splash' && outcome.floor && melter.mods.puddle > 0) {
      const s = level.cellSize
      world.puddles.add(
        outcome.contact.x / s,
        outcome.contact.z / s,
        melter.mods.puddle,
        melter.mods.pickle,
      )
    }
    if (outcome.kind !== 'hit') continue
    if (isDrum(outcome.target)) {
      burst(burstWorld(world), outcome.target)
      continue
    }
    brineEnemy(
      outcome.target,
      outcome.damage * armourScale(outcome.target, player.x, player.z),
      player.x,
      player.z,
      melter.mods.pickle,
    )
  }

  const before = health.hp + health.armour
  const thrower = { x: player.x, z: player.z, radius: PLAYER_RADIUS }
  const landed = landBlocks(
    world.blocks,
    weaponOf(arsenal, 'saltlick'),
    level,
    STEP,
    enemies,
    thrower,
    rng,
  )
  for (const blast of landed) {
    damagePlayer(health, blast.self)
    if (blast.push) pushPlayer(player, blast.push.x, blast.push.z)
    litBy(blast, arsenal)
    blastDrums(
      burstWorld(world),
      world.drums,
      blast.at.x / level.cellSize,
      blast.at.z / level.cellSize,
      blast.radius,
    )
  }
  world.puddles.step(level, STEP, enemies)
  spreadFire(weaponOf(arsenal, 'saltsaw').mods.chilli, enemies)
  world.watch?.('struck', [])

  const events = updateCreatures(
    {
      level,
      enemies,
      player,
      playerRadius: PLAYER_RADIUS,
      health,
      globs: world.globs,
      rng,
      ambush: world.ambushes,
      hatching: world.rooms ? hatchesHere(world.rooms) : undefined,
    },
    STEP,
  )
  if (world.saltLines.step(level, STEP, enemies).length > 0) perkFired(arsenal, 'saltline')
  for (const event of events) {
    if (event.kind === 'slam') {
      perkFired(arsenal, 'wallslam')
      if (!isAlive(event.enemy.mind)) chainFor(weaponOf(arsenal, 'grinder'), arsenal, event.enemy)
    }
    if (event.kind === 'spawn') enemies.push(event.enemy)
    if (event.kind === 'death') {
      if (event.burst) burstDrums(burstWorld(world), world.drums, event.burst)
      spreadRot(melter.mods.rot, event.enemy, enemies)
      if (countsAsKill(event.enemy)) session.kills++
    }
  }
  // Read before the rooms tick: it wakes a whole room at once, and a creature that saw the player
  // this tick would be filed as woken by the room.
  world.watch?.('thought', events)
  const roomEvents = world.rooms ? tickRooms(world.rooms, roomsContext(world), STEP) : []
  roomEvents.unshift(...world.entered.splice(0))
  for (const event of roomEvents) if (event.kind === 'spawn') enemies.push(event.enemy)
  world.roomEvents = roomEvents
  world.watch?.('woken', [])
  const unsealed =
    !sealHolds(level, enemies, world.ambushes) &&
    (!world.rooms || exitCleared(world.rooms)) &&
    unseal(world.doors)

  turnSpit(arsenal, player, world.globs, enemies, level.wallHeight)
  for (const outcome of world.globs.step(
    level,
    STEP,
    player.x,
    player.z,
    PLAYER_RADIUS,
    level.wallHeight,
    space.floorY,
    space.eyeY(EYE_HEIGHT) + 0.25,
  )) {
    if (outcome.kind === 'hit') damagePlayer(health, outcome.damage)
  }
  landReturned(world.globs, enemies, rng)
  world.damageTaken += Math.max(0, before - (health.hp + health.armour))

  for (const id of arsenal.fired.splice(0))
    world.perkCount.set(id, (world.perkCount.get(id) ?? 0) + 1)
  tickArsenal(arsenal, STEP)
  tickHealth(health, STEP)
  tickRun(session, STEP)
  world.t += STEP

  return { events, picked, unsealed, finished: atExit(level, player.x, player.z) }
}
