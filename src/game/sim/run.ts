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

export interface RunOptions {
  player: PlayerName
  seed: number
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
}

export function runLevel(source: LevelSource, options: RunOptions): Run {
  const { player, seed, script, saltOnly = false } = options
  const seconds =
    options.seconds ?? (player === 'still' || player === 'hold' ? STATIONARY_LIMIT : TIME_LIMIT)
  const world = createSim(parseLevel(source), seed)
  arm(world, saltOnly)
  const tester = createTester(player, script)
  const telemetry = createTelemetry(world)
  const end = play(world, tester, seconds, () => telemetry.sample())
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
  }
}
