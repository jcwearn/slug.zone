import { spawnEnemy, tell, type Enemy } from '../enemies/enemy.ts'
import { isAlive, rouse } from '../enemies/fsm.ts'
import { cellOf } from '../enemies/paths.ts'
import { GATE, PLAYER_RADIUS } from '../engine/collision.ts'
import { ITEMS } from '../pickups/definitions.ts'
import { collect, type Collector, type Pickup } from '../pickups/pickups.ts'
import { heal, type PlayerHealth } from '../player/health.ts'
import type { Arsenal } from '../weapons/arsenal.ts'
import { available } from '../weapons/perks.ts'
import type { Door } from '../world/doors.ts'
import type { Cell, Level } from '../world/level.ts'
import type { FloorPlan, Reward, RoomPlan, Spot } from '../world/types.ts'

/**
 * Rooms that lock until they are cleared, and what happens inside them.
 *
 * The game, the level bot and the playtest all run `tickRooms` once a tick
 * after the creatures have moved, so what is measured is what is played.
 * Sounds, bubbles and the chest's picture are the caller's, from the events.
 *
 * A doorway between rooms is a short hallway: iron bars at the end the player
 * reaches first and a thin door at the far end (`Cell.hall`). A room is
 * opened from inside its hallway, pressing use: the bars are solid at once,
 * fall behind the player, and only then does the door lift. The room is then
 * locked, alone, and its creatures keep to their routines until the player
 * gives them cause (`wake`). Nothing outside a room can reach it.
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
  /** The number of the fight a locked room is in, one room each; -1 when not locked. */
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
  /** The crate's lid is up. */
  opened: boolean[]
  /** What each open crate holds, by room: everything it paid, taken or traded away together. */
  held: Pickup[][]
  /** Chests already counted once in the level's item tally. */
  counted: Set<number>
  /** Weapons paid out so far. */
  weaponsPaid: number
  nextGroup: number
  clock: number
  /** The room the player is in: -1 in a doorway or a wall. */
  here: number
  /** The locked fight the player is in, by group, or -1. The hallway of a locked room is in it. */
  fight: number
  /** Locked, and its creatures not yet told: they keep their routines until `wake`. */
  unaware: boolean[]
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
  const rooms: Rooms = {
    level,
    roomAt,
    doorAt,
    state: plan.rooms.map((r) =>
      r.role === 'start' || r.role === 'secret' ? 'cleared' : 'waiting',
    ),
    group: Array(n).fill(-1),
    released: plan.rooms.map((r) => r.second.length === 0),
    due: Array(n).fill(-1),
    bubbling: plan.rooms.map(() => []),
    since: Array(n).fill(0),
    toldAt: Array(n).fill(-Infinity),
    opened: Array(n).fill(false),
    held: plan.rooms.map(() => []),
    counted: new Set(),
    weaponsPaid: 0,
    nextGroup: 0,
    clock: 0,
    here: -1,
    fight: -1,
    unaware: Array(n).fill(false),
  }
  // The level is parsed once and may be played again: start every doorway as a fresh one.
  for (const door of plan.doors) {
    const cell = level.cells[door.z * level.width + door.x]
    cell.hall = undefined
    cell.open = undefined
  }
  for (const cell of level.cells) if (cell.door?.seal) cell.hall = undefined
  orient(rooms, plan.start)
  for (const cell of level.cells) {
    if (!cell.door?.seal) continue
    hang(level, roomAt, cell, (r) => r >= 0)
    // The seal's hallway belongs to the exit room: a body standing in it is
    // counted there, or the room could clear with a creature still alive in it.
    roomAt[cell.z * level.width + cell.x] = plan.exit
  }
  return rooms
}

export type RoomEvent =
  | { kind: 'lock'; room: number }
  /** A drain has begun to bubble. */
  | { kind: 'bubble'; room: number; x: number; z: number }
  /** A newcomer, for the caller to add to its roster. */
  | { kind: 'spawn'; room: number; enemy: Enemy }
  | { kind: 'clear'; room: number }
  /**
   * A crate has opened and these items now hover over it, already in `pickups`. `side` is its
   * front or its back, whichever the player is on: the lid opens towards them.
   */
  | { kind: 'chest'; room: number; items: Pickup[]; side: Spot }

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

/** The group of the locked fight at the player's feet: their room's, or the hallway of a locked room. */
function fightAtFeet(rooms: Rooms, x: number, z: number): number {
  const cell = cellOf(rooms.level, x, z)
  const room = rooms.roomAt[cell]
  if (room >= 0) return rooms.state[room] === 'locked' ? rooms.group[room] : -1
  const door = rooms.doorAt[cell]
  if (door < 0) return -1
  const { a, b } = rooms.level.plan!.doors[door]
  if (rooms.state[a] === 'locked') return rooms.group[a]
  return rooms.state[b] === 'locked' ? rooms.group[b] : -1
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

/** A shot, hit or miss, tells the room the player has opened that they are there. */
export function shotFired(rooms: Rooms, ctx: RoomsContext): RoomEvent[] {
  for (const r of fightNow(rooms)) wake(rooms, ctx, r)
  return []
}

/**
 * How far into a hallway, from its barred end, the player's middle must be for the bars to fall
 * behind their whole body: the bars' depth and a body's radius.
 */
export const INSIDE = GATE + PLAYER_RADIUS

const SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const

/** The unit step from the neighbour of `cell` that `from` accepts, through it, to the far end of its hallway. */
function hallFrom(
  level: Level,
  roomAt: Int16Array,
  cell: Cell,
  from: (room: number) => boolean,
): { dx: number; dz: number } {
  const [dx, dz] = SIDES.find(([sx, sz]) =>
    from(roomAt[(cell.z - sz) * level.width + cell.x - sx]),
  )!
  return { dx, dz }
}

/** Gives a doorway its hallway, with the bars at the end of whichever room `from` accepts. */
function hang(level: Level, roomAt: Int16Array, cell: Cell, from: (room: number) => boolean): void {
  if (cell.hall) return
  cell.hall = hallFrom(level, roomAt, cell, from)
  cell.leafShut = true
  cell.gateShut = false
}

/**
 * Gives each of a room's doorways that has no hallway yet one, with the bars at the room's own
 * end. A doorway that has one keeps it, so whichever room is reached first sets it. Run for the
 * start room at creation and for a room as `enterRoom` opens it.
 */
function orient(rooms: Rooms, room: number): void {
  const plan = rooms.level.plan!
  for (const i of plan.rooms[room].doors) {
    const door = plan.doors[i]
    hang(
      rooms.level,
      rooms.roomAt,
      rooms.level.cells[door.z * rooms.level.width + door.x],
      (r) => r === room,
    )
  }
}

/** Whether the player stands wholly inside this doorway, clear of where its bars fall. */
export function inHallway(
  level: Level,
  door: { x: number; z: number },
  player: { x: number; z: number },
): boolean {
  const hall = level.cells[door.z * level.width + door.x].hall
  if (!hall) return true
  const x = player.x - door.x - 0.5
  const z = player.z - door.z - 0.5
  if (Math.abs(x) > 0.5 || Math.abs(z) > 0.5) return false
  return x * hall.dx + z * hall.dz + 0.5 > INSIDE
}

/**
 * What pressing use does to the door at `target`: null when the rooms have no say (neither
 * side is waiting), 'step' when the player is not wholly inside its hallway, else 'enter'.
 */
export function roomDoor(
  rooms: Rooms,
  target: { x: number; z: number },
  player: { x: number; z: number },
): 'step' | 'enter' | null {
  const i = rooms.doorAt[target.z * rooms.level.width + target.x]
  if (i < 0) return null
  const { a, b } = rooms.level.plan!.doors[i]
  if (rooms.state[a] !== 'waiting' && rooms.state[b] !== 'waiting') return null
  return inHallway(rooms.level, target, player) ? 'enter' : 'step'
}

/**
 * The player has opened the door at `target` from inside its hallway. The bars are solid at
 * once and the door lifts when they are down; the room beyond locks, its creatures unaware.
 */
export function enterRoom(
  rooms: Rooms,
  ctx: RoomsContext,
  target: { x: number; z: number },
): RoomEvent[] {
  const i = rooms.doorAt[target.z * rooms.level.width + target.x]
  if (i < 0) return []
  const { a, b } = rooms.level.plan!.doors[i]
  const room = rooms.state[a] === 'waiting' ? a : b
  if (rooms.state[room] !== 'waiting') return []
  const cell = rooms.level.cells[target.z * rooms.level.width + target.x]
  // A door reached from a room the rooms never oriented, as a test may have: bars on that side.
  hang(rooms.level, rooms.roomAt, cell, (r) => r === (room === a ? b : a))
  orient(rooms, room)
  rooms.state[room] = 'locked'
  rooms.group[room] = rooms.nextGroup++
  rooms.since[room] = 0
  rooms.unaware[room] = true
  const door = gateOf(rooms, ctx.doors, i)!
  door.gate = true
  door.phase = 'opening'
  return [{ kind: 'lock', room }]
}

/** The room learns the player is there: every creature in it hunts. */
function wake(rooms: Rooms, ctx: RoomsContext, room: number): void {
  if (!rooms.unaware[room]) return
  rooms.unaware[room] = false
  rooms.since[room] = 0
  for (const e of occupants(rooms, ctx.enemies, room)) hunt(e, ctx.player.x, ctx.player.z)
}

/**
 * What using the hidden wall at `target` does: null when it is not one, 'wait' while the room it is
 * found from is not cleared, else 'open'.
 */
export function secretWall(rooms: Rooms, target: { x: number; z: number }): 'wait' | 'open' | null {
  const at = rooms.level.plan!.secret
  if (!at || at.x !== target.x || at.z !== target.z) return null
  return rooms.state[at.from] === 'cleared' ? 'open' : 'wait'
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
    case 'perk':
      return available(arsenal.owned, arsenal.perks).length > 0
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

/**
 * A pair of the same ammo, cut to what the player has room for: an item left in
 * the crate for want of room would never be taken, and a tap takes everything.
 */
function fits(items: string[], arsenal: Arsenal): string[] {
  const effect = ITEMS[items[0]].effect
  if (effect.kind !== 'ammo') return items
  const room = arsenal.ammoMax[effect.ammo] - arsenal.ammo[effect.ammo]
  return items.filter((_, k) => room > k * effect.amount)
}

/** The items a crate of this kind pays this player. Never ammo they cannot carry, and never health: that is bought with the items. */
export function payout(
  reward: Reward,
  weapons: readonly string[],
  paid: number,
  health: PlayerHealth,
  arsenal: Arsenal,
): string[] {
  const weapon = weapons.slice(paid).find((w) => !arsenal.owned.has(w))
  const choices: Record<Reward, (string[] | null)[]> = {
    weapon: [weapon ? [weapon] : null, ammoWanted(health, arsenal), ['armour']],
    perk: [weapon ? [weapon] : null, ammoWanted(health, arsenal), ['armour']],
    ammo: [ammoWanted(health, arsenal), ['armour']],
    armour: [['armour'], ammoWanted(health, arsenal)],
  }
  for (const items of choices[reward]) {
    if (items && useful(items[0], health, arsenal)) return fits(items, arsenal)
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

/** The side of a chest facing a point: along whichever axis it is farther off on. */
export function chestFacing(chest: Spot, point: { x: number; z: number }): Spot {
  const dx = point.x - (chest.x + 0.5)
  const dz = point.z - (chest.z + 0.5)
  if (dx === 0 && dz === 0) return { x: 0, z: 1 }
  return Math.abs(dx) > Math.abs(dz) ? { x: Math.sign(dx), z: 0 } : { x: 0, z: Math.sign(dz) }
}

/**
 * The way a room's crate faces, which it keeps once open: its front towards the room's first door,
 * so the plate is what a player sees coming in. The hidden room has no door and faces +z.
 */
export function crateFront(plan: FloorPlan, room: RoomPlan): Spot {
  const door = plan.doors[room.doors[0]]
  return door ? chestFacing(room.chest!, { x: door.x + 0.5, z: door.z + 0.5 }) : { x: 0, z: 1 }
}

/**
 * The long side of a crate the player is on, its front or its back, which its lid opens towards.
 * A player at one of its ends gets whichever their offset leans to, and the front when it leans to
 * neither. The box itself never turns to face them: watching it swing round was jarring.
 */
export function crateSide(front: Spot, chest: Spot, player: { x: number; z: number }): Spot {
  const along = (player.x - (chest.x + 0.5)) * front.x + (player.z - (chest.z + 0.5)) * front.z
  // `0 - x` rather than `-x`, so a zero stays +0 and the side compares equal to a typed one.
  return along < 0 ? { x: 0 - front.x, z: 0 - front.z } : front
}

/** Offsets in cells from the middle of a chest, for `count` items hovering over it, in a row across the way it `facing` turns. */
export function chestSpots(facing: Spot, count: number, cellSize: number): Spot[] {
  return Array.from({ length: count }, (_, k) => {
    const along = ((k - (count - 1) / 2) * CHEST_SPREAD) / cellSize
    // The row runs along the box's own width: its local x, which a turn to face (fx, fz) sends to (fz, -fx).
    return { x: facing.z * along, z: -facing.x * along }
  })
}

/** How near the player stands to a crate to work it, cells from its middle. */
export const CRATE_REACH = 1.2
/** How far off the line to a crate's middle the player may look, radians. */
export const CRATE_CONE = 0.6
/** A press shorter than this takes what the crate holds. */
export const TAP_SECONDS = 0.2
/** A press held this long gives up what the crate holds for health. */
export const TRADE_SECONDS = 0.6
/** What giving an item up pays, at most. */
export const TRADE_HEALTH = 50

/** Whether a crate is shut but its room is clear, so E opens it. */
export const crateReady = (rooms: Rooms, room: number): boolean =>
  Boolean(rooms.level.plan!.rooms[room].chest) &&
  !rooms.opened[room] &&
  rooms.state[room] === 'cleared'

/** Whether a crate is open with something still in it. */
export const crateHolds = (rooms: Rooms, room: number): boolean =>
  rooms.opened[room] && rooms.held[room].some((p) => !p.taken)

/**
 * The room whose crate the player is within reach of and looking at, or -1.
 * `yaw` is the player's, whose forward is (-sin, -cos).
 */
export function crateAhead(
  rooms: Rooms,
  player: { x: number; z: number; yaw: number },
  want: (room: number) => boolean,
): number {
  let best = -1
  let nearest = Infinity
  for (const room of rooms.level.plan!.rooms) {
    if (!room.chest || !want(room.id)) continue
    const dx = room.chest.x + 0.5 - player.x
    const dz = room.chest.z + 0.5 - player.z
    const gap = Math.hypot(dx, dz)
    if (gap > CRATE_REACH || gap >= nearest) continue
    // Standing over it, any way of facing is looking at it.
    if (gap > 0.35) {
      const off = Math.atan2(-dx, -dz) - player.yaw
      if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > CRATE_CONE) continue
    }
    best = room.id
    nearest = gap
  }
  return best
}

/**
 * Lift a crate's lid and put what the room pays over it. The payment is chosen
 * now, by what the player holds, and only once the room is clear. Returns the
 * event, or null when the crate cannot be opened.
 */
export function openCrate(rooms: Rooms, room: number, ctx: RoomsContext): RoomEvent | null {
  if (!crateReady(rooms, room)) return null
  const plan = rooms.level.plan!
  const spec = plan.rooms[room]
  rooms.opened[room] = true
  // A perk crate holds a perk item like any other crate holds its items, and the choice comes
  // up only when it is taken. With nothing left to offer it pays as a weapon crate does.
  const ids =
    spec.reward === 'perk' && useful('perk', ctx.health, ctx.arsenal)
      ? ['perk']
      : payout(spec.reward!, plan.weapons, rooms.weaponsPaid, ctx.health, ctx.arsenal)
  if (ids.length === 1 && ITEMS[ids[0]].effect.kind === 'weapon') rooms.weaponsPaid++
  const side = crateSide(crateFront(plan, spec), spec.chest!, ctx.player)
  const spots = chestSpots(side, ids.length, rooms.level.cellSize)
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
  rooms.held[room] = items
  return { kind: 'chest', room, items, side }
}

export interface Taken {
  /** What was taken, for the message line. Empty when nothing was or the perk choice answers. */
  message: string
  /** Something was taken. */
  any: boolean
  /** One of them was a perk: the player is now to choose. */
  perk: boolean
  /** The level's tally takes one more item. */
  counts: boolean
}

/** Take everything in an open crate. What would do nothing for the player stays in it. */
export function takeCrate(rooms: Rooms, room: number, into: Collector): Taken {
  const out: Taken = { message: '', any: false, perk: false, counts: false }
  if (!crateHolds(rooms, room)) return out
  for (const item of rooms.held[room]) {
    if (item.taken) continue
    const result = collect(item.def, into)
    if (!result.taken) continue
    item.taken = true
    out.any = true
    if (result.perk) out.perk = true
    if (result.message) out.message = result.message
  }
  out.counts = out.any && countsChest(rooms, room)
  return out
}

/**
 * What giving an item up pays this player: 50, or what they are missing, in whole points counted
 * from the health the bar shows (it rounds up). Health is fractional once a creature has hit, and a
 * fractional payout would be read off the line as 23.9076... Zero when the bar already shows full.
 */
export const tradePays = (health: PlayerHealth): number =>
  Math.max(0, Math.min(TRADE_HEALTH, health.hpMax - Math.ceil(health.hp)))

export interface Traded {
  /** Health paid, zero when the trade was not offered. */
  gained: number
  /** What was given up, for the break into salt. */
  items: Pickup[]
  counts: boolean
}

/**
 * Give up everything in an open crate for health. Not offered at full health.
 * A weapon given up goes back to the run's pool, and a perk is given up as the medal.
 */
export function tradeCrate(rooms: Rooms, room: number, health: PlayerHealth): Traded {
  const none: Traded = { gained: 0, items: [], counts: false }
  if (!crateHolds(rooms, room) || tradePays(health) === 0) return none
  const gained = tradePays(health)
  heal(health, gained)
  const items = rooms.held[room].filter((p) => !p.taken)
  const weapons = rooms.level.plan!.weapons
  for (const item of items) {
    item.taken = true
    if (item.def.effect.kind === 'weapon') {
      const at = weapons.indexOf(item.def.effect.weapon)
      if (at >= 0) rooms.weaponsPaid = Math.min(rooms.weaponsPaid, at)
    }
  }
  return { gained, items, counts: countsChest(rooms, room) }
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
 * One tick of the rooms: a room waking, a wave climbing out, the told rule, a
 * room clearing, and the gates following it. A room is locked by `enterRoom`,
 * when the player opens its door from inside the hallway, not here.
 */
export function tickRooms(rooms: Rooms, ctx: RoomsContext, dt: number): RoomEvent[] {
  const events: RoomEvent[] = []
  const plan = rooms.level.plan!
  rooms.clock += dt
  const { player, enemies } = ctx
  rooms.here = rooms.roomAt[cellOf(rooms.level, player.x, player.z)]

  const here = rooms.here
  // Stepping out of the hallway, one of them noticing, or one of them hurt tells the rest.
  if (here >= 0 && rooms.unaware[here] && clearOfDoorways(rooms, here, player))
    wake(rooms, ctx, here)
  rooms.fight = fightAtFeet(rooms, player.x, player.z)
  for (const room of plan.rooms) {
    if (!rooms.unaware[room.id]) continue
    const inside = occupants(rooms, enemies, room.id)
    if (inside.some((e) => e.mind.noticed || e.mind.hp < e.def.hp || e.mind.brine > 0)) {
      wake(rooms, ctx, room.id)
    }
  }

  // A wave that climbs out this tick is not yet among the living: its group cannot clear on it.
  const arriving = new Set<number>()
  for (const room of plan.rooms) {
    if (rooms.state[room.id] !== 'locked') continue
    const inside = livingIn(rooms, enemies, fightRooms(rooms, room.id))
    // Until the room is awake its second wave and its telling wait.
    if (rooms.unaware[room.id] && inside.length > 0) continue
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
      rooms.unaware[r.id] = false
      events.push({ kind: 'clear', room: r.id })
    }
  }

  settleGates(rooms, ctx)

  // A creature in a locked room does not go home: there is nowhere to go.
  for (const e of enemies) {
    const at = roomsAt(rooms, e.x, e.z)
    e.mind.penned = at.some((r) => rooms.state[r] === 'locked')
    e.mind.unopened = at.length > 0 && at.every((r) => rooms.state[r] === 'waiting')
  }
  return events
}

/**
 * Bars fall on every doorway of a locked room, each one only once nothing stands in it, and
 * lift when the room is cleared. The door the player came in by keeps its leaf open.
 */
function settleGates(rooms: Rooms, ctx: RoomsContext): void {
  rooms.level.plan!.doors.forEach((spec, i) => {
    const door = gateOf(rooms, ctx.doors, i)
    if (!door) return
    const shut = rooms.state[spec.a] === 'locked' || rooms.state[spec.b] === 'locked'
    if (!shut) {
      door.gate = false
    } else if (!door.gate && !bodyInDoorway(spec, ctx.enemies, ctx.player)) {
      door.gate = true
    }
  })
}

/** A clutch hatches for a player in its own awake, locked room, or in that room's hallway. */
export function hatchesHere(rooms: Rooms): (nest: Enemy) => boolean {
  return (nest) => {
    const at = roomsAt(rooms, nest.x, nest.z)
    return fightNow(rooms).some((r) => !rooms.unaware[r] && at.includes(r))
  }
}

/** Creatures to be killed on a floor beyond the ones standing in it at the start. */
export const comingTotal = (level: Level): number =>
  level.plan?.rooms.reduce((n, room) => n + room.second.length, 0) ?? 0

/** Chests the level will pay from, which are items to find like the ones on the floor. */
export const chestsTotal = (level: Level): number =>
  level.plan?.rooms.filter((room) => room.reward && room.role !== 'secret').length ?? 0

/** A chest counts once in the level's item tally, however many things it paid. True the first time. */
export function countsChest(rooms: Rooms, room: number): boolean {
  if (rooms.level.plan!.rooms[room].role === 'secret') return false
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
    if (room.role === 'start' || room.role === 'secret' || rooms.state[room.id] !== 'cleared')
      continue
    for (const cell of room.cells) cells.add(cell)
  }
  return cells
}
