import { isAlive } from '../enemies/fsm.ts'
import { arm, play, standInFirstDoorway } from '../sim/run.ts'
import { createTester, type PlayerName } from '../sim/players.ts'
import { createSim } from '../sim/world.ts'
import { parseLevel } from '../world/level.ts'
import { generateLevelOne } from './generate.ts'
import { roomsAt } from './rooms.ts'

/**
 * Plays one generated floor and says whether the player was ever locked in a
 * fight with nothing left in it to kill, which no gate would ever lift on. A
 * helper for the tests beside it, which split the seeds so they run side by side.
 */

/** Seconds a locked fight may sit with nothing in it before the clear lands. */
const GRACE = 0.5

export function stuck(
  player: PlayerName,
  seed: number,
  seconds: number,
  doorway = false,
): string | null {
  const world = createSim(parseLevel(generateLevelOne(seed).source), seed)
  arm(world, false)
  if (doorway) standInFirstDoorway(world)
  const rooms = world.rooms!
  let idle = 0
  let problem: string | null = null
  play(world, createTester(player), seconds, () => {
    const here = rooms.here
    if (here < 0 || rooms.state[here] !== 'locked') {
      idle = 0
      return
    }
    const group = rooms.group[here]
    const alive = world.enemies.some(
      (e) =>
        isAlive(e.mind) &&
        roomsAt(rooms, e.x, e.z).some(
          (r) => rooms.group[r] === group && rooms.state[r] === 'locked',
        ),
    )
    const coming = rooms.due.some((d, r) => d >= 0 && rooms.group[r] === group)
    idle = alive || coming ? 0 : idle + 1 / 60
    if (idle > GRACE && !problem)
      problem = `seed ${seed}, ${player}: nothing to kill in room ${here} at ${world.t.toFixed(1)}s`
  })
  return problem
}
