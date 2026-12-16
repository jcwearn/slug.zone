import { spawnEnemy, tell, type Enemy } from '../enemies/enemy.ts'
import { isAlive, rouse } from '../enemies/fsm.ts'
import { cellOf } from '../enemies/paths.ts'
import { ITEMS } from '../pickups/definitions.ts'
import type { Pickup } from '../pickups/pickups.ts'
import type { PlayerHealth } from '../player/health.ts'
import type { Arsenal } from '../weapons/arsenal.ts'
import { offer } from '../weapons/perks.ts'
import { dropGate, liftGate, type Door } from '../world/doors.ts'
import type { Level } from '../world/level.ts'
import type { Reward, Spot } from '../world/types.ts'

/**
 * Rooms that lock until they are cleared, and what happens inside them.
 *
 * The game, the level bot and the playtest all run `tickRooms` once a tick
 * after the creatures have moved, so what is measured is what is played.
 * Sounds, bubbles and the chest's picture are the caller's, from the events.
 *
 * Who counts: a creature counts for the room it stands in. A creature in a
 * doorway counts for both rooms either side. The first version of this kept
 * the room each creature was born in, and a hatchling that wandered out of a
 * clutch's room left that room unable to clear.
 */

/** The player is clear of a doorway when this far from its middle, cells. */
export const CLEAR_OF_DOOR = 0.85
/** Seconds a drain bubbles before something climbs out. */
export const BUBBLE_SECONDS = 1.2
/** A second wave climbs out at least this far from the player, cells. */
export const WAVE_DISTANCE = 3.5
/** Left in the room this few for `TOLD_AFTER`, they are told where the player is. */
export const TOLD_AT = 2
export const TOLD_AFTER = 6
/** Seconds between one telling and the next. */
const TOLD_EVERY = 2
/** How far a body must be from a doorway's middle to let its gate come down, beyond its radius. */
const DOORWAY = 0.55

export type RoomState = 'waiting' | 'locked' | 'cleared'

export interface Rooms {
  level: Level
  /** The room each cell is in, or -1 for walls and doorways. */
  roomAt: Int16Array
  /** Which plan door stands on each cell, or -1. */
  doorAt: Int16Array
  state: RoomState[]
  /** Rooms locked in one fight share a number; -1 when not locked. */
  group: number[]
  /** The second wave has come, or there is none. */
  released: boolean[]
  /** Seconds until the second wave climbs out, or -1. */
  due: number[]
  /** Where each creature of a bubbling wave will climb out, by room. */
  bubbling: Spot[][]
  /** Seconds since the room locked or its last wave came. */
  since: number[]
  toldAt: number[]
  opened: boolean[]
  /** Chests already counted once in the level's item tally. */
  counted: Set<number>
  /** Weapons paid out so far. */
  weaponsPaid: number
  nextGroup: number
  clock: number
  /** The room the player is in: -1 in a doorway or a wall. */
  here: number
  /**
   * The locked fight the player is in, by group, or -1. A doorway between two
   * rooms of one fight is inside it: standing there must not lift the gates.
   */
  fight: number
  /** The health and brine each hurt creature last showed, so a hit is told from an old wound. */
  hurt: Map<Enemy, { hp: number; brine: number }>
}

export function createRooms(level: Level): Rooms | null {
  const plan = level.plan
  if (!plan) return null
  const roomAt = new Int16Array(level.cells.length).fill(-1)
  for (const room of plan.rooms) for (const cell of room.cells) roomAt[cell] = room.id
  const doorAt = new Int16Array(level.cells.length).fill(-1)
  plan.doors.forEach((door, i) => {
    doorAt[door.z * level.width + door.x] = i
  })
  const n = plan.rooms.length
  return {
    level,
    roomAt,
    doorAt,
    state: plan.rooms.map((r) => (r.role === 'start' ? 'cleared' : 'waiting')),
    group: Array(n).fill(-1),
    released: plan.rooms.map((r) => r.second.length === 0),
    due: Array(n).fill(-1),
    bubbling: plan.rooms.map(() => []),
    since: Array(n).fill(0),
    toldAt: Array(n).fill(-Infinity),
    opened: Array(n).fill(false),
    counted: new Set(),
    weaponsPaid: 0,
    nextGroup: 0,
    clock: 0,
    here: -1,
    fight: -1,
    hurt: new Map(),
  }
}

export type RoomEvent =
  | { kind: 'lock'; room: number }
  /** A drain has begun to bubble. */
  | { kind: 'bubble'; room: number; x: number; z: number }
  /** A newcomer, for the caller to add to its roster. */
  | { kind: 'spawn'; room: number; enemy: Enemy }
  | { kind: 'clear'; room: number }
  /** A chest has opened and these items now hover over it, already in `pickups`. */
  | { kind: 'chest'; room: number; items: Pickup[]; facing: Spot }
  /** A perk chest has opened: the player is to take one of these, by id. */
  | { kind: 'perk'; room: number; choices: string[]; facing: Spot }

export interface RoomsContext {
  enemies: Enemy[]
  player: { x: number; z: number }
  doors: Door[]
  pickups: Pickup[]
  health: PlayerHealth
  arsenal: Arsenal
  rng: () => number
}

/** The door a plan door stands for, found by its cell. */
const gateOf = (rooms: Rooms, doors: Door[], i: number): Door | undefined => {
  const at = rooms.level.plan!.doors[i]
  return doors.find((d) => d.x === at.x && d.z === at.z)
}

/** The rooms a body at (x, z) counts for: its own, or both sides of a doorway. */
export function roomsAt(rooms: Rooms, x: number, z: number): number[] {
  const cell = cellOf(rooms.level, x, z)
  const room = rooms.roomAt[cell]
  if (room >= 0) return [room]
  const door = rooms.doorAt[cell]
  if (door < 0) return []
  const { a, b } = rooms.level.plan!.doors[door]
  return [a, b]
}

/** Creatures alive in a room. Nests and hatchlings are creatures like the rest. */
export function occupants(rooms: Rooms, enemies: readonly Enemy[], room: number): Enemy[] {
  return enemies.filter((e) => isAlive(e.mind) && roomsAt(rooms, e.x, e.z).includes(room))
}

/** True once the room the way out leaves from is cleared. */
export const exitCleared = (rooms: Rooms): boolean =>
  rooms.state[rooms.level.plan!.exit] === 'cleared'

/** The rooms locked in the same fight as `room`, itself included; none if it is not locked. */
export function fightRooms(rooms: Rooms, room: number): number[] {
  const g = rooms.group[room]
  if (g < 0 || rooms.state[room] !== 'locked') return []
  return rooms.level.plan!.rooms.map((r) => r.id).filter((r) => rooms.group[r] === g)
}

/** The rooms of the fight the player is in. */
export const fightNow = (rooms: Rooms): number[] =>
  rooms.fight < 0
    ? []
    : rooms.level.plan!.rooms.map((r) => r.id).filter((r) => rooms.group[r] === rooms.fight)

/** The group of the locked fight at the player's feet: their room's, or the doorway joining two rooms of one. */
function fightAtFeet(rooms: Rooms, x: number, z: number): number {
  const cell = cellOf(rooms.level, x, z)
  const room = rooms.roomAt[cell]
  if (room >= 0) return rooms.state[room] === 'locked' ? rooms.group[room] : -1
  const door = rooms.doorAt[cell]
  if (door < 0) return -1
  const { a, b } = rooms.level.plan!.doors[door]
  const joined = rooms.state[a] === 'locked' && rooms.group[a] === rooms.group[b]
  return joined ? rooms.group[a] : -1
}

/** Creatures alive in any of these rooms, each counted once. */
function livingIn(rooms: Rooms, enemies: readonly Enemy[], list: number[]): Enemy[] {
  return enemies.filter(
    (e) => isAlive(e.mind) && roomsAt(rooms, e.x, e.z).some((r) => list.includes(r)),
  )
}

/**
 * Creatures left in the fight the player is locked in, its second wave
 * included. Null outside a fight, where there is nothing to count.
 */
export function creaturesLeft(rooms: Rooms, enemies: readonly Enemy[]): number | null {
  const list = fightNow(rooms)
  if (list.length === 0) return null
  const spec = rooms.level.plan!.rooms
  const coming = list.reduce((n, r) => (rooms.released[r] ? n : n + spec[r].second.length), 0)
  return livingIn(rooms, enemies, list).length + coming
}

/** Where the player is, for a creature that is to come for them at once. */
export function hunt(enemy: Enemy, x: number, z: number): void {
  if (enemy.def.rooted) return
  tell(enemy, x, z)
  rouse(enemy.mind)
}

function clearOfDoorways(rooms: Rooms, room: number, player: { x: number; z: number }): boolean {
  const plan = rooms.level.plan!
  return plan.rooms[room].doors.every((i) => {
    const door = plan.doors[i]
    return Math.hypot(door.x + 0.5 - player.x, door.z + 0.5 - player.z) > CLEAR_OF_DOOR
  })
}

/**
 * Whether anything stands in a doorway: the player, or a creature that is up.
 * A gate that came down on either would be the whole of the harm this module
 * can do.
 */
export function bodyInDoorway(
  door: { x: number; z: number },
  enemies: readonly Enemy[],
  player: { x: number; z: number },
): boolean {
  const x = door.x + 0.5
  const z = door.z + 0.5
  if (Math.hypot(x - player.x, z - player.z) <= CLEAR_OF_DOOR) return true
  return enemies.some(
    (e) => isAlive(e.mind) && Math.hypot(x - e.x, z - e.z) <= e.def.radius + DOORWAY,
  )
}

function lock(rooms: Rooms, ctx: RoomsContext, list: number[], events: RoomEvent[]): void {
  // One fight: whatever group any of them was already in comes in too.
  const join = new Set(list)
  for (const [i, g] of rooms.group.entries()) {
    if (g >= 0 && list.some((r) => rooms.group[r] === g)) join.add(i)
  }
  const id = rooms.nextGroup++
  for (const room of join) {
    const was = rooms.state[room]
    rooms.state[room] = 'locked'
    rooms.group[room] = id
    if (was !== 'locked') {
      rooms.since[room] = 0
      events.push({ kind: 'lock', room })
      // The gate's clang ends whatever they were doing: routines, sleep, a walk home.
      for (const e of occupants(rooms, ctx.enemies, room)) hunt(e, ctx.player.x, ctx.player.z)
    }
  }
}

/**
 * The player has fired. Standing in a doorway, that brings out whatever the
 * room beyond had waiting and shuts both rooms in one fight; the gates round
 * the two fall on the next tick, each one only once nothing stands in its
 * doorway.
 */
export function shotFired(rooms: Rooms, ctx: RoomsContext): RoomEvent[] {
  const events: RoomEvent[] = []
  const door = rooms.doorAt[cellOf(rooms.level, ctx.player.x, ctx.player.z)]
  if (door < 0) return events
  const { a, b } = rooms.level.plan!.doors[door]
  const open = gateOf(rooms, ctx.doors, door)
  if (!open || open.phase === 'closed' || open.gate) return events
  // Two cleared rooms have nothing to bring out.
  if (rooms.state[a] === 'cleared' && rooms.state[b] === 'cleared') return events
  start(rooms, ctx, [a, b], events)
  return events
}

/** Brings out whatever waits in these rooms and locks them, with their neighbours in the fight, as one. */
function start(rooms: Rooms, ctx: RoomsContext, list: number[], events: RoomEvent[]): void {
  for (const room of list) {
    if (rooms.state[room] !== 'waiting') continue
    // They may leave their own room to reach the player; the lock below sends them.
    for (const e of occupants(rooms, ctx.enemies, room)) e.area = null
  }
  lock(rooms, ctx, list, events)
}

/** Whether a shot could cross this door: it stands open, or stood open when its gate fell. */
function crossable(rooms: Rooms, ctx: RoomsContext, d: number): boolean {
  const door = gateOf(rooms, ctx.doors, d)
  return !!door && (door.phase !== 'closed' || door.raise)
}

/** The rooms to cross from where the player stands to `target`, or null when no open way leads there. */
function roomsBetween(
  rooms: Rooms,
  ctx: RoomsContext,
  from: number[],
  target: number,
): number[] | null {
  const plan = rooms.level.plan!
  const back = new Map<number, number>(from.map((r) => [r, -1]))
  const queue = [...from]
  for (let i = 0; i < queue.length && !back.has(target); i++) {
    for (const d of plan.rooms[queue[i]].doors) {
      const { a, b } = plan.doors[d]
      const next = a === queue[i] ? b : a
      if (back.has(next) || !crossable(rooms, ctx, d)) continue
      back.set(next, queue[i])
      queue.push(next)
    }
  }
  if (!back.has(target)) return null
  const path = [target]
  for (let r = back.get(target); r !== undefined && r >= 0; r = back.get(r)) path.push(r)
  return path
}

/**
 * Anything that hurts a creature in a waiting room starts its fight, wherever
 * the player stands: a bullet, a droplet or a block that comes down seconds
 * after the trigger. It is read off the creature's own health and brine, so no
 * weapon needs to say so. The rooms between join, or a gate between could shut
 * the player in with nothing to kill.
 *
 * Nothing starts when no open way leads to the creature. A Slimebloat's burst
 * reaches through a wall, and a fight whose creatures sit behind one could never
 * be cleared. That hurt is not counted again when a door opens later: only a
 * fresh loss of health or gain of brine is a hit.
 */
function struckFromOutside(rooms: Rooms, ctx: RoomsContext, events: RoomEvent[]): void {
  const plan = rooms.level.plan!
  const from = roomsAt(rooms, ctx.player.x, ctx.player.z)
  for (const e of ctx.enemies) {
    if (e.mind.hp >= e.def.hp && e.mind.brine <= 0) continue
    const before = rooms.hurt.get(e) ?? { hp: e.def.hp, brine: 0 }
    rooms.hurt.set(e, { hp: e.mind.hp, brine: e.mind.brine })
    if (e.mind.hp >= before.hp && e.mind.brine <= before.brine) continue
    const target = roomsAt(rooms, e.x, e.z).find((r) => rooms.state[r] === 'waiting')
    if (target === undefined) continue
    const way = roomsBetween(rooms, ctx, from, target)
    if (!way) continue
    // The rooms either side of every open doorway the player is in or not yet clear of join
    // as well, or the gates would leave them out of the fight they stand beside.
    const beside = plan.doors.flatMap((d, i) =>
      Math.hypot(d.x + 0.5 - ctx.player.x, d.z + 0.5 - ctx.player.z) <= CLEAR_OF_DOOR &&
      crossable(rooms, ctx, i)
        ? [d.a, d.b]
        : [],
    )
    start(rooms, ctx, [...way, ...from, ...beside], events)
  }
}

/** What a chest pays in, by what the player holds. The next useful thing when the asked one is not. */
const AMMO_FOR: Record<string, string[]> = {
  grinder: ['coarsebox'],
  sprinkler: ['finebag'],
  icemelter: ['brinetank'],
  saltlick: ['lick', 'lick'],
}

/** Whether picking this item up would give the player anything. */
export const useful = (id: string, health: PlayerHealth, arsenal: Arsenal): boolean => {
  const effect = ITEMS[id].effect
  switch (effect.kind) {
    case 'health':
      return health.hp < health.hpMax
    case 'armour':
      return health.armour < health.armourMax
    case 'ammo':
      return arsenal.ammo[effect.ammo] < arsenal.ammoMax[effect.ammo]
    case 'weapon':
      return (
        !arsenal.owned.has(effect.weapon) ||
        (effect.ammo !== null && arsenal.ammo[effect.ammo] < arsenal.ammoMax[effect.ammo])
      )
    default:
      return false
  }
}

/** The ammo this player runs shortest of, among the guns they hold. */
export function ammoWanted(health: PlayerHealth, arsenal: Arsenal): string[] | null {
  let best: string[] | null = null
  let low = Infinity
  for (const [weapon, items] of Object.entries(AMMO_FOR)) {
    if (!arsenal.owned.has(weapon) || !useful(items[0], health, arsenal)) continue
    const kind = (ITEMS[items[0]].effect as { ammo: 'fine' | 'coarse' | 'brine' | 'licks' }).ammo
    const share = arsenal.ammo[kind] / arsenal.ammoMax[kind]
    if (share < low) {
      low = share
      best = items
    }
  }
  return best
}

/** The items a chest of this kind pays this player. Never ammo they cannot carry. */
export function payout(
  reward: Reward,
  weapons: readonly string[],
  paid: number,
  health: PlayerHealth,
  arsenal: Arsenal,
): string[] {
  const weapon = weapons.slice(paid).find((w) => !arsenal.owned.has(w))
  const choices: Record<Reward, (string[] | null)[]> = {
    weapon: [weapon ? [weapon] : null, ammoWanted(health, arsenal), ['medkit'], ['armour']],
    perk: [weapon ? [weapon] : null, ammoWanted(health, arsenal), ['medkit'], ['armour']],
    ammo: [ammoWanted(health, arsenal), ['medkit'], ['armour']],
    health: [['medkit'], ['armour'], ammoWanted(health, arsenal)],
    armour: [['armour'], ['medkit'], ammoWanted(health, arsenal)],
  }
  for (const items of choices[reward]) {
    if (items && useful(items[0], health, arsenal)) return items
  }
  // Everything is full: the chest still pays, with the smallest thing.
  return ['armourshard']
}

/**
 * Where a chest holds its items, in world units from its middle: a row across
 * the box's width, hovering over its middle. The open lid lies back past the
 * box's rear edge, which leaves room for the widest item over the middle.
 */
/** Two items about half the box's width apart, so each is centred over a half of it. */
const CHEST_SPREAD = 0.9

/** The side of a chest facing a player: along whichever axis they are farther off on. */
export function chestFacing(chest: Spot, player: { x: number; z: number }): Spot {
  const dx = player.x - (chest.x + 0.5)
  const dz = player.z - (chest.z + 0.5)
  if (dx === 0 && dz === 0) return { x: 0, z: 1 }
  return Math.abs(dx) > Math.abs(dz) ? { x: Math.sign(dx), z: 0 } : { x: 0, z: Math.sign(dz) }
}

/** Offsets in cells from the middle of a chest, for `count` items hovering over it, in a row across the way it `facing` turns. */
export function chestSpots(facing: Spot, count: number, cellSize: number): Spot[] {
  return Array.from({ length: count }, (_, k) => {
    const along = ((k - (count - 1) / 2) * CHEST_SPREAD) / cellSize
    // The row runs along the box's own width: its local x, which a turn to face (fx, fz) sends to (fz, -fx).
    return { x: facing.z * along, z: -facing.x * along }
  })
}

function openChest(rooms: Rooms, room: number, ctx: RoomsContext, events: RoomEvent[]): void {
  const plan = rooms.level.plan!
  const spec = plan.rooms[room]
  if (rooms.opened[room] || !spec.chest || !spec.reward) return
  rooms.opened[room] = true
  if (spec.reward === 'perk') {
    const choices = offer(ctx.arsenal.owned, ctx.arsenal.perks, ctx.rng).map((p) => p.id)
    if (choices.length > 0) {
      events.push({ kind: 'perk', room, choices, facing: chestFacing(spec.chest, ctx.player) })
      return
    }
  }
  const ids = payout(spec.reward, plan.weapons, rooms.weaponsPaid, ctx.health, ctx.arsenal)
  if (ids.length === 1 && ITEMS[ids[0]].effect.kind === 'weapon') rooms.weaponsPaid++
  const facing = chestFacing(spec.chest, ctx.player)
  const spots = chestSpots(facing, ids.length, rooms.level.cellSize)
  const items = ids.map((id, k): Pickup => {
    const pickup: Pickup = {
      def: ITEMS[id],
      x: spec.chest!.x + 0.5 + spots[k].x,
      z: spec.chest!.z + 0.5 + spots[k].z,
      taken: false,
      chest: room,
    }
    ctx.pickups.push(pickup)
    return pickup
  })
  events.push({ kind: 'chest', room, items, facing })
}

/** Where each of the second wave climbs out, drawn when the drains start to bubble. */
function bubble(rooms: Rooms, room: number, ctx: RoomsContext, events: RoomEvent[]): void {
  const spec = rooms.level.plan!.rooms[room]
  const far = spec.drains.filter(
    (d) => Math.hypot(d.x + 0.5 - ctx.player.x, d.z + 0.5 - ctx.player.z) >= WAVE_DISTANCE,
  )
  // With no drain that far, the farthest one there is.
  const farthest = spec.drains.reduce((a, b) =>
    Math.hypot(b.x - ctx.player.x, b.z - ctx.player.z) >
    Math.hypot(a.x - ctx.player.x, a.z - ctx.player.z)
      ? b
      : a,
  )
  const from = far.length > 0 ? far : [farthest]
  rooms.bubbling[room] = spec.second.map(() => from[Math.floor(ctx.rng() * from.length)])
  rooms.due[room] = BUBBLE_SECONDS
  for (const at of new Set(rooms.bubbling[room])) {
    events.push({ kind: 'bubble', room, x: at.x + 0.5, z: at.z + 0.5 })
  }
}

/**
 * One tick of the rooms: the player locks a room by walking into it, a wave
 * climbs out, the told rule, a room clearing, and the gates following it.
 */
export function tickRooms(rooms: Rooms, ctx: RoomsContext, dt: number): RoomEvent[] {
  const events: RoomEvent[] = []
  const plan = rooms.level.plan!
  rooms.clock += dt
  const { player, enemies } = ctx
  rooms.here = rooms.roomAt[cellOf(rooms.level, player.x, player.z)]
  struckFromOutside(rooms, ctx, events)

  const here = rooms.here
  if (here >= 0 && rooms.state[here] === 'waiting' && clearOfDoorways(rooms, here, player)) {
    lock(rooms, ctx, [here], events)
  }
  rooms.fight = fightAtFeet(rooms, player.x, player.z)

  // A wave that climbs out this tick is not yet among the living: its group cannot clear on it.
  const arriving = new Set<number>()
  for (const room of plan.rooms) {
    if (rooms.state[room.id] !== 'locked') continue
    // A fight over two rooms is one fight: who is left is who is left in both.
    const inside = livingIn(rooms, enemies, fightRooms(rooms, room.id))
    rooms.since[room.id] += dt

    if (!rooms.released[room.id] && rooms.due[room.id] < 0 && inside.length <= 1) {
      bubble(rooms, room.id, ctx, events)
    }
    if (rooms.due[room.id] >= 0) {
      rooms.due[room.id] -= dt
      if (rooms.due[room.id] <= 0) {
        rooms.due[room.id] = -1
        rooms.released[room.id] = true
        arriving.add(rooms.group[room.id])
        rooms.since[room.id] = 0
        room.second.forEach((type, k) => {
          const at = rooms.bubbling[room.id][k]
          const enemy = spawnEnemy(type, at.x + 0.5, at.z + 0.5)
          hunt(enemy, player.x, player.z)
          events.push({ kind: 'spawn', room: room.id, enemy })
        })
        rooms.bubbling[room.id] = []
      }
    } else if (
      inside.length > 0 &&
      inside.length <= TOLD_AT &&
      rooms.since[room.id] > TOLD_AFTER &&
      rooms.clock - rooms.toldAt[room.id] >= TOLD_EVERY &&
      rooms.fight >= 0 &&
      rooms.fight === rooms.group[room.id]
    ) {
      rooms.toldAt[room.id] = rooms.clock
      for (const e of inside) if (!e.mind.contact) hunt(e, player.x, player.z)
    }
  }

  // A fight is over when nothing lives in any room of it and nothing is still to come.
  const groups = new Set(rooms.group.filter((g) => g >= 0))
  for (const g of groups) {
    const members = plan.rooms.filter((r) => rooms.group[r.id] === g)
    const done = members.every(
      (r) =>
        occupants(rooms, enemies, r.id).length === 0 && rooms.released[r.id] && rooms.due[r.id] < 0,
    )
    if (!done || arriving.has(g)) continue
    for (const r of members) {
      rooms.state[r.id] = 'cleared'
      rooms.group[r.id] = -1
      events.push({ kind: 'clear', room: r.id })
      openChest(rooms, r.id, ctx, events)
    }
  }

  settleGates(rooms, ctx)

  // A creature in a locked room does not go home: there is nowhere to go.
  for (const e of enemies) {
    const at = roomsAt(rooms, e.x, e.z)
    e.mind.penned = at.some((r) => rooms.state[r] === 'locked')
  }
  return events
}

/**
 * Gates shut round the fight the player is in, and only once nothing is in the
 * way. The door between the two rooms of one fight stays open: a player who
 * shot in from a doorway and stepped back has creatures to meet, not a wall.
 */
function settleGates(rooms: Rooms, ctx: RoomsContext): void {
  const plan = rooms.level.plan!
  const g = rooms.fight
  plan.doors.forEach((spec, i) => {
    const door = gateOf(rooms, ctx.doors, i)
    if (!door) return
    const inA = g >= 0 && rooms.group[spec.a] === g
    const inB = g >= 0 && rooms.group[spec.b] === g
    const shut = inA !== inB
    if (!shut) {
      if (door.gate) liftGate(door)
    } else if (!door.gate && !bodyInDoorway(spec, ctx.enemies, ctx.player)) {
      dropGate(door)
    }
  })
}

/** For `tickDoors`: a gate on its way down stops while anything stands in the doorway. */
export function blockedBy(
  enemies: readonly Enemy[],
  player: { x: number; z: number },
): (door: Door) => boolean {
  return (door) => bodyInDoorway(door, enemies, player)
}

/** A clutch hatches for a player in its own room, or in the doorway between the rooms of its fight. */
export function hatchesHere(rooms: Rooms): (nest: Enemy) => boolean {
  return (nest) => {
    const at = roomsAt(rooms, nest.x, nest.z)
    if (rooms.here >= 0) return at.includes(rooms.here)
    return fightNow(rooms).some((r) => at.includes(r))
  }
}

/** Creatures to be killed on a floor beyond the ones standing in it at the start. */
export const comingTotal = (level: Level): number =>
  level.plan?.rooms.reduce((n, room) => n + room.second.length, 0) ?? 0

/** Chests the level will pay from, which are items to find like the ones on the floor. */
export const chestsTotal = (level: Level): number =>
  level.plan?.rooms.filter((room) => room.reward).length ?? 0

/** A chest counts once in the level's item tally, however many things it paid. True the first time. */
export function countsChest(rooms: Rooms, room: number): boolean {
  if (rooms.counted.has(room)) return false
  rooms.counted.add(room)
  return true
}

/** A chest's pickups count once however many things it paid. True the first time. */
export function countsItem(rooms: Rooms | null, pickup: Pickup): boolean {
  // A drop from a kill is not part of the level's tally.
  if (pickup.spill) return false
  if (!rooms || pickup.chest === undefined) return true
  return countsChest(rooms, pickup.chest)
}

/**
 * The cells to head for to finish the fight the player is in: wherever a
 * creature of the locked fight stands. Null when nothing is locked or nothing
 * lives in it yet, as while a drain bubbles.
 */
export function fightCells(rooms: Rooms, enemies: readonly Enemy[]): number[] | null {
  const list = fightNow(rooms)
  if (list.length === 0) return null
  const cells = livingIn(rooms, enemies, list).map((e) => cellOf(rooms.level, e.x, e.z))
  return cells.length > 0 ? cells : null
}

/** The floor of every room the player has cleared, for the map. The start room is cleared from the first tick and says nothing. */
export function clearedCells(rooms: Rooms): Set<number> {
  const cells = new Set<number>()
  for (const room of rooms.level.plan!.rooms) {
    if (room.role === 'start' || rooms.state[room.id] !== 'cleared') continue
    for (const cell of room.cells) cells.add(cell)
  }
  return cells
}
