import { hasLineOfSight } from '../engine/collision.ts'
import { angleDelta } from '../engine/math.ts'
import { CALL_RANGE, type CreatureEvent } from '../enemies/creatures.ts'
import type { Enemy } from '../enemies/enemy.ts'
import { isAlive, isUnaware, type EnemyMind } from '../enemies/fsm.ts'
import { cellOf, roomOf } from '../enemies/paths.ts'
import type { EnemyState } from '../enemies/types.ts'
import { walkSteps } from './route.ts'
import { facing, STEP, type SimWorld } from './world.ts'

/**
 * What each creature did about the player, and what the run was like to be in.
 *
 * Everything is read off the world from outside, so that the same code can
 * measure the game as it stands on another ref. Times are seconds and
 * distances are path cells through doors unless they say otherwise.
 */

export type Cause = 'saw' | 'heard' | 'called' | 'hit' | 'spawned'
export type Mood = 'idle' | 'looking' | 'hunting'

export interface Waking {
  cause: Cause
  t: number
  /** The id of the creature that called or roared. */
  by: number | null
  fromPlayer: number
  fromPost: number
  x: number
  z: number
}

export interface CreatureRecord {
  id: number
  type: string
  /** A nest: it never moves or hunts, and no count includes it. */
  rooted: boolean
  post: { x: number; z: number }
  postFromStart: number
  /** The first thing that stirred it, even if only to go and look. */
  woke: Waking | null
  /** What set it on the player. */
  hunt: Waking | null
  /** The farthest it got from its post. */
  farthest: number
  /** When it first got within reach of the player. */
  reached: number | null
  /** It got there from behind, having never been in view. */
  arrivedUnseen: boolean
  /** The player had it in view before it noticed anything. */
  seenBefore: boolean
  /** And it was moving at the time. */
  movedBefore: boolean
  died: number | null
  trail: [x: number, z: number, mood: Mood][]
}

export interface CallRecord {
  t: number
  by: number
  from: { x: number; z: number }
  to: { id: number; x: number; z: number }[]
}

export interface Moment {
  t: number
  hunting: number
  /** Separate posts' clusters with a creature of theirs hunting. */
  groups: number
  /** Hunting creatures within `ON_YOU` cells. */
  onYou: number
  health: number
}

export interface RoomRecord {
  name: string
  /** One cell of it, to find it by on a replay. */
  x: number
  z: number
  lost: number
}

export interface Telemetry {
  creatures: CreatureRecord[]
  calls: CallRecord[]
  series: Moment[]
  trail: [x: number, z: number][]
  rooms: RoomRecord[]
  most: { hunting: number; groups: number; onYou: number }
  /** The longest stretch with nothing hunting. */
  quiet: number
  /** Call after every tick. */
  sample(): void
}

/** Posts this near by path are one group, whatever the call rules are. */
const GROUP_RANGE = 6
/** Cells, in a straight line, that count as being on the player. */
const ON_YOU = 4
/** And as having reached them. */
const REACHED = 3
/** Half the camera's horizontal field of view, radians. */
const VIEW_HALF = 0.89
const VIEW_RANGE = 16
/** A creature that moved this far between two looks was moving, cells. */
/**
 * Cells from where the player first had it in view that count as seen moving.
 * From first sight rather than between looks: a look can be one tick after the
 * last, which no walking pace covers any distance in.
 */
const MOVED = 0.1
const LOOK_EVERY = 6
const TRAIL_EVERY = 15

const unaware = (state: EnemyState) => isUnaware({ state } as EnemyMind)
const moodOf = (state: EnemyState): Mood =>
  state === 'idle' ? 'idle' : unaware(state) ? 'looking' : 'hunting'

export function createTelemetry(world: SimWorld): Telemetry {
  const { level, player } = world
  const fields = new Map<number, Int32Array>()
  const steps = (from: number) => {
    let field = fields.get(from)
    if (!field) fields.set(from, (field = walkSteps(level, from)))
    return field
  }
  const between = (ax: number, az: number, bx: number, bz: number) =>
    steps(cellOf(level, ax, az))[cellOf(level, bx, bz)]

  const fromStart = steps(cellOf(level, player.x, player.z))
  const roomAt = new Map<number, RoomRecord>()
  const rooms: RoomRecord[] = []
  const open = level.cells
    .map((cell, i) => (cell.floor || cell.exit ? i : -1))
    .filter((i) => i >= 0)
    .sort((a, b) => fromStart[a] - fromStart[b])
  for (const index of open) {
    if (roomAt.has(index)) continue
    const room = {
      name: `room ${rooms.length + 1}`,
      x: index % level.width,
      z: Math.floor(index / level.width),
      lost: 0,
    }
    rooms.push(room)
    for (const cell of roomOf(level, index)) roomAt.set(cell, room)
  }

  const records = new Map<Enemy, CreatureRecord>()
  const creatures: CreatureRecord[] = []
  const states = new Map<Enemy, EnemyState>()
  const everSeen = new Set<Enemy>()
  const firstSeenAt = new Map<Enemy, { x: number; z: number }>()
  const group = new Map<Enemy, number>()
  let groups = 0

  const waking = (enemy: Enemy, cause: Cause, by: number | null): Waking => ({
    cause,
    t: world.t,
    by,
    fromPlayer: between(player.x, player.z, enemy.x, enemy.z),
    fromPost: between(enemy.postX, enemy.postZ, enemy.x, enemy.z),
    x: enemy.x,
    z: enemy.z,
  })

  function track(enemy: Enemy): CreatureRecord {
    const record: CreatureRecord = {
      id: creatures.length + 1,
      type: enemy.def.id,
      rooted: Boolean(enemy.def.rooted),
      post: { x: enemy.postX, z: enemy.postZ },
      postFromStart: fromStart[cellOf(level, enemy.postX, enemy.postZ)],
      woke: null,
      hunt: null,
      farthest: 0,
      reached: null,
      arrivedUnseen: false,
      seenBefore: false,
      movedBefore: false,
      died: null,
      trail: [[enemy.x, enemy.z, moodOf(enemy.mind.state)]],
    }
    records.set(enemy, record)
    creatures.push(record)
    states.set(enemy, enemy.mind.state)
    // Joins the cluster of any post near its own, or starts one.
    const near = [...group].find(([other]) => {
      const away = between(other.postX, other.postZ, enemy.postX, enemy.postZ)
      return away >= 0 && away <= GROUP_RANGE
    })
    group.set(enemy, near ? near[1] : ++groups)
    return record
  }

  // Two posts that start clusters of their own may both be near a third, so the
  // first creatures are linked until nothing changes.
  for (const enemy of world.enemies) track(enemy)
  for (let changed = true; changed;) {
    changed = false
    for (const [a, ga] of group) {
      for (const [b, gb] of group) {
        if (gb <= ga) continue
        const away = between(a.postX, a.postZ, b.postX, b.postZ)
        if (away < 0 || away > GROUP_RANGE) continue
        group.set(b, ga)
        changed = true
      }
    }
  }

  const inView = (enemy: Enemy) => {
    const distance = Math.hypot(enemy.x - player.x, enemy.z - player.z)
    return (
      distance <= VIEW_RANGE &&
      Math.abs(angleDelta(player.yaw, facing(player.x, player.z, enemy.x, enemy.z))) <= VIEW_HALF &&
      hasLineOfSight(level, player.x, player.z, enemy.x, enemy.z)
    )
  }

  function look(): void {
    for (const [enemy, record] of records) {
      if (!isAlive(enemy.mind) || !inView(enemy)) {
        firstSeenAt.delete(enemy)
        continue
      }
      everSeen.add(enemy)
      if (record.hunt || !isUnaware(enemy.mind)) continue
      record.seenBefore = true
      const first = firstSeenAt.get(enemy)
      if (!first) firstSeenAt.set(enemy, { x: enemy.x, z: enemy.z })
      else if (Math.hypot(enemy.x - first.x, enemy.z - first.z) > MOVED) record.movedBefore = true
    }
  }

  const calls: CallRecord[] = []

  world.watch = (phase, events) => {
    // The yaw at a shot is where the player is looking, before it turns back.
    if (phase === 'struck') look()
    const shouts = events.filter(
      (e): e is Extract<CreatureEvent, { kind: 'call' | 'tell' }> =>
        e.kind === 'call' || (e.kind === 'tell' && e.tell === 'roar'),
    )
    const told = new Map<number, CallRecord>()

    for (const enemy of world.enemies) {
      let record = records.get(enemy)
      if (!record) {
        record = track(enemy)
        record.woke = record.hunt = waking(enemy, 'spawned', null)
        continue
      }
      const was = states.get(enemy)!
      const now = enemy.mind.state
      states.set(enemy, now)
      if (!isAlive(enemy.mind)) record.died ??= world.t
      if (was === now || record.rooted || !unaware(was)) continue

      if (now === 'investigate' || now === 'watch') {
        record.woke ??= waking(enemy, 'heard', null)
        continue
      }
      // Going off to search or walk home is not being stirred.
      if (now === 'idle' || isUnaware(enemy.mind)) continue

      let cause: Cause = 'hit'
      let caller: Enemy | undefined
      const teller = shouts.find((e) => e.told?.includes(enemy))
      if (phase === 'thought' && !teller && now === 'alert') cause = 'saw'
      else if (phase === 'thought' && now !== 'pain' && now !== 'dying') {
        cause = 'called'
        // A ref from before the events said whom they woke leaves it to reach.
        caller = (
          teller ??
          shouts.find((e) => {
            const away = between(e.enemy.x, e.enemy.z, enemy.x, enemy.z)
            return away >= 0 && away <= CALL_RANGE
          }) ??
          shouts[0]
        )?.enemy
      }
      const by = caller ? records.get(caller)!.id : null
      record.woke ??= waking(enemy, cause, by)
      if (isAlive(enemy.mind)) record.hunt ??= waking(enemy, cause, by)
      if (caller && by !== null) {
        let call = told.get(by)
        if (!call) {
          call = { t: world.t, by, from: { x: caller.x, z: caller.z }, to: [] }
          told.set(by, call)
          calls.push(call)
        }
        call.to.push({ id: record.id, x: enemy.x, z: enemy.z })
      }
    }
  }

  const series: Moment[] = []
  const trail: [number, number][] = []
  const most = { hunting: 0, groups: 0, onYou: 0 }
  let quietFor = 0
  let ticks = 0
  let health = world.health.hp + world.health.armour
  let lost = world.damageTaken
  let room = roomAt.get(cellOf(level, player.x, player.z))

  const telemetry: Telemetry = {
    creatures,
    calls,
    series,
    trail,
    rooms,
    most,
    quiet: 0,
    sample() {
      let hunting = 0
      let onYou = 0
      const fighting = new Set<number>()
      for (const [enemy, record] of records) {
        if (record.rooted || !isAlive(enemy.mind)) continue
        const away = between(enemy.postX, enemy.postZ, enemy.x, enemy.z)
        record.farthest = Math.max(record.farthest, away)
        if (isUnaware(enemy.mind)) continue
        hunting++
        fighting.add(group.get(enemy)!)
        const distance = Math.hypot(enemy.x - player.x, enemy.z - player.z)
        if (distance <= ON_YOU) onYou++
        if (
          record.reached === null &&
          distance <= REACHED &&
          hasLineOfSight(level, player.x, player.z, enemy.x, enemy.z)
        ) {
          record.reached = world.t
          const bearing = facing(player.x, player.z, enemy.x, enemy.z)
          record.arrivedUnseen =
            !everSeen.has(enemy) && Math.abs(angleDelta(player.yaw, bearing)) > Math.PI / 2
        }
      }
      most.hunting = Math.max(most.hunting, hunting)
      most.groups = Math.max(most.groups, fighting.size)
      most.onYou = Math.max(most.onYou, onYou)
      quietFor = hunting === 0 ? quietFor + STEP : 0
      telemetry.quiet = Math.max(telemetry.quiet, quietFor)

      // Charged to the room the player stands in; a doorway to the one before.
      room = roomAt.get(cellOf(level, player.x, player.z)) ?? room
      if (room) room.lost += world.damageTaken - lost
      lost = world.damageTaken

      if (ticks % LOOK_EVERY === 0) look()
      if (ticks % TRAIL_EVERY === 0) {
        health = world.health.hp + world.health.armour
        series.push({ t: world.t, hunting, groups: fighting.size, onYou, health })
        trail.push([player.x, player.z])
        for (const [enemy, record] of records) {
          if (isAlive(enemy.mind)) {
            record.trail.push([enemy.x, enemy.z, moodOf(enemy.mind.state)])
          }
        }
      }
      ticks++
    },
  }
  return telemetry
}
