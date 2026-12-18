import { PERKS } from '../weapons/perks.ts'
import { isAlive, shrivelled } from '../enemies/fsm.ts'
import { cellOf, pathsFor } from '../enemies/paths.ts'
import { PLAYER_RADIUS, strips } from '../engine/collision.ts'
import { mulberry32 } from '../engine/math.ts'
import type { Action } from '../engine/input.ts'
import { arm, play } from '../sim/run.ts'
import { createTester, type PlayerName } from '../sim/players.ts'
import { advance, createSim, facing, openAhead, shoot, type SimWorld } from '../sim/world.ts'
import { parseLevel, type Level } from '../world/level.ts'
import { generateLevel } from './generate.ts'
import { reachableAlive } from './stuck.ts'
import { roomsAt } from './rooms.ts'

/**
 * Plays one generated floor and counts what the hallway doors must never allow, for the tests
 * beside it. A helper, like `stuck.ts`, so the seeds can be split and run side by side.
 */

export interface Audit {
  /** Ticks with the player overlapped by the bars or a door. */
  overlapped: number
  /** Doorways of a room not cleared with neither bars nor door shut, counted by tick. */
  bothOpen: number
  /** Ticks past a grace period locked in a fight with nothing reachable to kill. */
  trapped: number
  /** Ticks with a room locked and the player not in its fight. */
  outside: number
  /** Creatures first hurt while in a room not cleared and the player could walk away from it. */
  shotFromOutside: string[]
  /** The same, left out because a dying Slimebloat's burst, which passes through walls, hurt it. */
  excused: string[]
  /** The same, left out because a creature that dried up beside it spread Spreading rot, which reaches through walls. */
  rotted: string[]
  /** Rooms opened and creatures first hurt, to say the run did something. */
  opened: number
  hurt: number
  /** Simulated seconds. */
  seconds: number
}

/** Seconds a locked fight may sit with nothing in it before the clear lands. */
const GRACE = 0.5
/** How far from a dying Slimebloat a creature may be hurt by its burst, which passes through walls. */
const BURST = 3
const ROT_REACH = PERKS.find((p) => p.id === 'rot')!.over.mods!.rot!

/**
 * A player with no sense: random steps, turns toward doors and creatures, shots and use. It
 * cannot die, so it keeps trying the doorways in ways the bot and the explorer do not.
 */
function mash(world: SimWorld, seed: number): (tick: number) => ReadonlySet<Action> {
  const rng = mulberry32(seed * 7919)
  let held = new Set<Action>()
  let next = 0
  const plan = world.level.plan!
  return () => {
    world.health.hp = 100
    if (next-- <= 0) {
      next = 6 + Math.floor(rng() * 40)
      held = new Set<Action>()
      if (rng() < 0.75) held.add('forward')
      if (rng() < 0.2) held.add('back')
      if (rng() < 0.25) held.add('left')
      if (rng() < 0.25) held.add('right')
      if (rng() < 0.5) held.add('run')
      const r = rng()
      const { player } = world
      if (r < 0.55) {
        const d = plan.doors[Math.floor(rng() * plan.doors.length)]
        player.yaw = facing(player.x, player.z, d.x + 0.5, d.z + 0.5)
      } else if (r < 0.75) {
        const near = world.enemies
          .filter((e) => isAlive(e.mind))
          .sort(
            (a, b) =>
              Math.hypot(a.x - player.x, a.z - player.z) -
              Math.hypot(b.x - player.x, b.z - player.z),
          )[0]
        if (near) player.yaw = facing(player.x, player.z, near.x, near.z)
      } else player.yaw = rng() * Math.PI * 2
    }
    if (rng() < 0.3) shoot(world, { autoAim: true })
    openAhead(world)
    return held
  }
}

/** Whether the player could walk, right now, to floor outside `room`'s rooms. */
function couldWalkAway(world: SimWorld, rooms: readonly number[]): boolean {
  const { level, rooms: state, player } = world
  const steps = pathsFor(level).toward(cellOf(level, player.x, player.z))
  return state!.roomAt.some((r, i) => r >= 0 && !rooms.includes(r) && steps[i] >= 0)
}

/**
 * Whether a body at (x, z) is inside a hallway's shut door or bars, with a hair of tolerance.
 * Only those count: a wall corner beside the doorway is the collision's own slack.
 */
export function overlapsHall(level: Level, x: number, z: number): boolean {
  const reach = PLAYER_RADIUS - 0.005
  return level.cells.some(
    (c) =>
      c.hall &&
      strips(c).some(([x0, z0, x1, z1]) => {
        const dx = x - Math.min(Math.max(x, c.x + x0), c.x + x1)
        const dz = z - Math.min(Math.max(z, c.z + z0), c.z + z1)
        return dx * dx + dz * dz < reach * reach
      }),
  )
}

export function audit(who: PlayerName | 'mash', seed: number, seconds: number): Audit {
  const world = createSim(parseLevel(generateLevel(0, seed).source), seed)
  arm(world, false)
  const rooms = world.rooms!
  const plan = world.level.plan!
  const result: Audit = {
    overlapped: 0,
    bothOpen: 0,
    trapped: 0,
    outside: 0,
    shotFromOutside: [],
    excused: [],
    rotted: [],
    opened: 0,
    hurt: 0,
    seconds: 0,
  }
  const known = new Set<object>()
  let idle = 0
  const onTick = () => {
    for (const e of world.roomEvents) if (e.kind === 'lock') result.opened++
    // Only the hallway's own door and bars count: a body brushing a plain wall corner beside the
    // doorway can overlap it by a hair, as on any floor, and that is the collision's slack.
    const { x, z } = world.player
    const touching = overlapsHall(world.level, x, z)
    if (touching) result.overlapped++
    for (const c of world.level.cells) {
      const i = c.hall ? rooms.doorAt[c.z * world.level.width + c.x] : -1
      if (i < 0 || c.leafShut || c.gateShut) continue
      if ([plan.doors[i].a, plan.doors[i].b].some((r) => rooms.state[r] !== 'cleared')) {
        result.bothOpen++
      }
    }
    for (const e of world.enemies) {
      if (known.has(e) || e.def.rooted || !(e.mind.hp < e.def.hp || e.mind.brine > 0)) continue
      known.add(e)
      result.hurt++
      const at = roomsAt(rooms, e.x, e.z)
      if (at.includes(rooms.here) || at.every((r) => rooms.state[r] === 'cleared')) continue
      // A burst goes through walls and is no shot.
      const burst = world.enemies.some(
        (o) =>
          o.def.id === 'slimebloat' && !isAlive(o.mind) && Math.hypot(o.x - e.x, o.z - e.z) < BURST,
      )
      if (!couldWalkAway(world, at)) continue
      const line = `seed ${seed}, ${who}: ${e.def.id} at ${world.t.toFixed(1)}s`
      // The perk's reach is `mods.rot` cells from the edge of a creature that dried up.
      const rot = world.enemies.some(
        (o) => shrivelled(o.mind) && Math.hypot(o.x - e.x, o.z - e.z) - e.def.radius <= ROT_REACH,
      )
      if (burst) result.excused.push(line)
      else if (rot) result.rotted.push(line)
      else result.shotFromOutside.push(line)
    }
    const group = rooms.fight
    if (group < 0) {
      idle = 0
      if (rooms.state.includes('locked')) result.outside++
      return
    }
    const busy =
      reachableAlive(world, group) > 0 ||
      rooms.due.some((d, r) => d >= 0 && rooms.group[r] === group)
    idle = busy ? 0 : idle + 1 / 60
    if (idle > GRACE && idle < GRACE + 1 / 30) result.trapped++
  }
  if (who === 'mash') {
    const step = mash(world, seed)
    while (world.t < seconds) {
      advance(world, step(0))
      onTick()
    }
  } else {
    play(world, createTester(who), seconds, onTick)
  }
  result.seconds = world.t
  return result
}
