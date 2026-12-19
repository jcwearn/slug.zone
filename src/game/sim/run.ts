import { parseLevel } from '../world/level.ts'
import type { LevelSource } from '../world/types.ts'
import { LEVELS } from '../world/levels/index.ts'
import { createTester, type PlayerName, type ScriptStep, type Tester } from './players.ts'
import { createTelemetry, type Telemetry } from './telemetry.ts'
import { STEP, advance, createSim, openAhead, type SimWorld } from './world.ts'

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
 * Arrive at a level played alone holding one more chest weapon for each level
 * before it, in a fixed order: the Grinder from the second level on, the
 * Sprinkler from the third, the Ice Melter from the fourth and the Salt Lick on
 * the fifth. A real run is dealt three of the four (`chestWeapons`), so on the
 * fifth this holds one more than any run can. `saltOnly` arrives with the
 * starting arsenal alone, which only a run's first level is played from; it
 * clears any weapon lying on the floor, which a generated floor has none of, so
 * the level's crates still pay one.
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
 * looking in, and press use after `wait` seconds spent standing there with the door shut.
 * False on a hand-built level.
 */
export function standInFirstDoorway(world: SimWorld, wait = 0): boolean {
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
  for (let t = 0; t < wait; t += STEP) advance(world, new Set())
  if (!openAhead(world)) throw new Error('the first doorway did not open')
  return true
}

export interface RunOptions {
  player: PlayerName
  seed: number
  /** Start in the first fight's doorway rather than at the spawn. */
  doorway?: boolean
  /** Seconds to wait in that doorway, door shut, before opening it. */
  wait?: number
  script?: ScriptStep[]
  saltOnly?: boolean
  seconds?: number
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
  /** Crates the player opened, took from and gave up, and the health the giving up paid. */
  chestsOpened: number
  cratesTaken: number
  cratesTraded: number
  healthGained: number
  /** Seconds spent inside a locked room. */
  lockedSeconds: number
}

export function runLevel(source: LevelSource, options: RunOptions): Run {
  const { player, seed, script, saltOnly = false } = options
  const seconds =
    options.seconds ?? (player === 'still' || player === 'hold' ? STATIONARY_LIMIT : TIME_LIMIT)
  const world = createSim(parseLevel(source), seed)
  arm(world, saltOnly)
  if (options.doorway && !standInFirstDoorway(world, options.wait)) {
    throw new Error(`${source.id} has no doorway to stand in`)
  }
  const tester = createTester(player, script)
  const telemetry = createTelemetry(world)
  const floor: FloorRecord | null = world.rooms
    ? {
        rooms: world.rooms.state.length,
        cleared: 0,
        waves: 0,
        chestsOpened: 0,
        cratesTaken: 0,
        cratesTraded: 0,
        healthGained: 0,
        lockedSeconds: 0,
      }
    : null
  // A wave is one room's second wave, however many drains it used or creatures it sent.
  const waved = new Set<number>()
  const end = play(world, tester, seconds, () => {
    telemetry.sample()
    if (!floor || !world.rooms) return
    for (const event of world.roomEvents) {
      if (event.kind === 'bubble') waved.add(event.room)
    }
    if (world.rooms.fight >= 0) {
      floor.lockedSeconds += 1 / 60
    }
  })
  if (floor) {
    floor.waves = waved.size
    floor.chestsOpened = world.crates.opened
    floor.cratesTaken = world.crates.taken
    floor.cratesTraded = world.crates.traded
    floor.healthGained = world.crates.gained
  }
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
    problem: tester.problem ?? null,
    floor,
  }
}
