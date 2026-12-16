import { parseLevel } from '../world/level.ts'
import type { LevelSource } from '../world/types.ts'
import { LEVELS } from '../world/levels/index.ts'
import { createTester, type PlayerName, type ScriptStep, type Tester } from './players.ts'
import { createTelemetry, type Telemetry } from './telemetry.ts'
import { advance, createSim, type SimWorld } from './world.ts'

/** A whole level, one player, one seed. */

/** Give up rather than hang on a player that cannot finish, seconds. */
export const TIME_LIMIT = 600
/** A player that never moves is watched for this long. */
const STATIONARY_LIMIT = 60
/** Salt a player arrives with when it carries a weapon in. */
const CARRIED_COARSE = 20
const CARRIED_FINE = 40
const CARRIED_BRINE = 100
const CARRIED_LICKS = 2

/**
 * Arrive holding what a player who finished the level before would: the Grinder
 * from the second level on, the Sprinkler from the third, since the second is
 * where it is found, the Ice Melter from the fourth, since it lies on the third,
 * and the Salt Lick on the fifth. `saltOnly` instead leaves every weapon on the
 * floor, which is the pistol start a player gets after dying.
 */
export function arm(world: SimWorld, saltOnly: boolean): void {
  const { arsenal } = world
  if (saltOnly) {
    for (const item of world.pickups) item.taken = item.def.effect.kind === 'weapon'
    return
  }
  const at = LEVELS.findIndex((l) => l.id === world.level.id)
  if (at >= 1) {
    arsenal.owned.add('grinder')
    arsenal.ammo.coarse = CARRIED_COARSE
  }
  if (at >= 2) {
    arsenal.owned.add('sprinkler')
    arsenal.ammo.fine = CARRIED_FINE
  }
  if (at >= 3) {
    arsenal.owned.add('icemelter')
    arsenal.ammo.brine = CARRIED_BRINE
  }
  if (at >= 4) {
    arsenal.owned.add('saltlick')
    arsenal.ammo.licks = CARRIED_LICKS
  }
}

/** `done`: the player had nothing left to do, or its script could not go on. */
export type Ending = 'exit' | 'died' | 'done' | 'time'

export function play(
  world: SimWorld,
  tester: Tester,
  seconds: number,
  onTick?: () => void,
): Ending {
  while (world.t < seconds && !world.health.dead) {
    const held = tester.step(world)
    if (!held) return 'done'
    const tick = advance(world, held)
    onTick?.()
    tester.after?.(world, tick)
    if (tick.finished) return 'exit'
  }
  return world.health.dead ? 'died' : 'time'
}

/**
 * Stand the player in the doorway of the first fight on a generated floor,
 * with the door open and the player looking in. False on a hand-built level.
 */
export function standInFirstDoorway(world: SimWorld): boolean {
  const plan = world.level.plan
  if (!plan) return false
  const start = plan.rooms[plan.start]
  const index = start.doors.find((i) => {
    const door = plan.doors[i]
    const beyond = plan.rooms[door.a === plan.start ? door.b : door.a]
    return beyond.role === 'fight' && beyond.onPath
  })
  if (index === undefined) return false
  const spec = plan.doors[index]
  const door = world.doors.find((d) => d.x === spec.x && d.z === spec.z)!
  door.phase = 'open'
  door.openness = 1
  const beyond = plan.rooms[spec.a === plan.start ? spec.b : spec.a]
  const inside = beyond.cells
    .map((c) => ({ x: (c % world.level.width) + 0.5, z: Math.floor(c / world.level.width) + 0.5 }))
    .reduce((a, b) =>
      Math.hypot(b.x - spec.x - 0.5, b.z - spec.z - 0.5) <
      Math.hypot(a.x - spec.x - 0.5, a.z - spec.z - 0.5)
        ? b
        : a,
    )
  world.player.x = spec.x + 0.5
  world.player.z = spec.z + 0.5
  world.player.yaw = Math.atan2(-(inside.x - world.player.x), -(inside.z - world.player.z))
  return true
}

export interface RunOptions {
  player: PlayerName
  seed: number
  /** Start in the first fight's doorway rather than at the spawn. */
  doorway?: boolean
  script?: ScriptStep[]
  saltOnly?: boolean
  seconds?: number
  /** False plays the floor leaving every perk chest's choice untaken. */
  perks?: boolean
}

export interface Run extends Omit<Telemetry, 'sample'> {
  level: string
  player: PlayerName
  seed: number
  saltOnly: boolean
  end: Ending
  /** Seconds to the end. */
  t: number
  kills: number
  killsTotal: number
  damageTaken: number
  /** Perks held at the end. */
  perks: string[]
  problem: string | null
  /** What the rooms of a generated floor did, or null on a hand-built level. */
  floor: FloorRecord | null
}

export interface FloorRecord {
  rooms: number
  /** Rooms cleared by the end. */
  cleared: number
  /** Second waves that came out of their drains. */
  waves: number
  chestsOpened: number
  /** Seconds spent inside a locked room. */
  lockedSeconds: number
}

export function runLevel(source: LevelSource, options: RunOptions): Run {
  const { player, seed, script, saltOnly = false } = options
  const seconds =
    options.seconds ?? (player === 'still' || player === 'hold' ? STATIONARY_LIMIT : TIME_LIMIT)
  const world = createSim(parseLevel(source), seed)
  world.takesPerks = options.perks !== false
  arm(world, saltOnly)
  if (options.doorway && !standInFirstDoorway(world)) {
    throw new Error(`${source.id} has no doorway to stand in`)
  }
  const tester = createTester(player, script)
  const telemetry = createTelemetry(world)
  const floor: FloorRecord | null = world.rooms
    ? { rooms: world.rooms.state.length, cleared: 0, waves: 0, chestsOpened: 0, lockedSeconds: 0 }
    : null
  // A wave is one room's second wave, however many drains it used or creatures it sent.
  const waved = new Set<number>()
  const end = play(world, tester, seconds, () => {
    telemetry.sample()
    if (!floor || !world.rooms) return
    for (const event of world.roomEvents) {
      if (event.kind === 'chest') floor.chestsOpened++
      if (event.kind === 'bubble') waved.add(event.room)
    }
    if (world.rooms.fight >= 0) {
      floor.lockedSeconds += 1 / 60
    }
  })
  if (floor) floor.waves = waved.size
  if (floor && world.rooms) floor.cleared = world.rooms.state.filter((r) => r === 'cleared').length
  const { sample: _, ...record } = telemetry
  return {
    ...record,
    level: source.id,
    player,
    seed,
    saltOnly,
    end,
    t: world.t,
    kills: world.session.kills,
    killsTotal: world.session.killsTotal,
    damageTaken: world.damageTaken,
    perks: [...world.arsenal.perks],
    problem: tester.problem ?? null,
    floor,
  }
}
