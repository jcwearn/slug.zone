import { isAlive } from '../enemies/fsm.ts'
import { arm, play, standInFirstDoorway } from '../sim/run.ts'
import { createTester, type PlayerName } from '../sim/players.ts'
import { createSim, type SimWorld } from '../sim/world.ts'
import { parseLevel } from '../world/level.ts'
import { generateLevel } from './generate.ts'
import { roomsAt } from './rooms.ts'

/**
 * Plays one generated floor and says whether the player was ever locked in a
 * fight with nothing left in it to kill, which no gate would ever lift on. A
 * helper for the tests beside it, which split the seeds so they run side by side.
 */

/**
 * Creatures of a locked fight the player can get to: through doors between its
 * own rooms that no gate holds. One behind a wall cannot be killed, so it must
 * not keep a trapped player looking busy.
 */
export function reachableAlive(world: SimWorld, group: number): number {
  const rooms = world.rooms!
  const plan = world.level.plan!
  const reach = new Set(roomsAt(rooms, world.player.x, world.player.z))
  const queue = [...reach]
  for (let i = 0; i < queue.length; i++) {
    for (const d of plan.rooms[queue[i]].doors) {
      const { a, b, x, z } = plan.doors[d]
      const next = a === queue[i] ? b : a
      const gate = world.doors.find((o) => o.x === x && o.z === z)
      if (reach.has(next) || rooms.group[next] !== group || gate?.gate) continue
      reach.add(next)
      queue.push(next)
    }
  }
  return world.enemies.filter(
    (e) =>
      isAlive(e.mind) &&
      roomsAt(rooms, e.x, e.z).some((r) => reach.has(r) && rooms.state[r] === 'locked'),
  ).length
}

/** Seconds a locked fight may sit with nothing in it before the clear lands. */
const GRACE = 0.5

export function stuck(
  player: PlayerName,
  seed: number,
  seconds: number,
  doorway = false,
  finds = false,
): string | null {
  const world = createSim(parseLevel(generateLevel(0, seed).source), seed)
  world.findsSecrets = finds
  arm(world, false)
  if (doorway) standInFirstDoorway(world)
  const rooms = world.rooms!
  let idle = 0
  let problem: string | null = null
  play(world, createTester(player), seconds, () => {
    const group = rooms.fight
    if (group < 0) {
      idle = 0
      return
    }
    const alive = reachableAlive(world, group) > 0
    const coming = rooms.due.some((d, r) => d >= 0 && rooms.group[r] === group)
    idle = alive || coming ? 0 : idle + 1 / 60
    if (idle > GRACE && !problem)
      problem = `seed ${seed}, ${player}: nothing to kill in the fight at ${world.t.toFixed(1)}s`
  })
  return problem
}
