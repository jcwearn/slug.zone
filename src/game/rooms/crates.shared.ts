import { arm, play } from '../sim/run.ts'
import { createTester, type PlayerName } from '../sim/players.ts'
import { createSim } from '../sim/world.ts'
import { parseLevel } from '../world/level.ts'
import { generateLevel } from './generate.ts'

/**
 * Play one generated floor with a test player and say what it did at the crates:
 * a crate in a cleared room that was never opened (a hidden room's only when `finds`), a crate opened and left, or a
 * player that ran out of time instead of finishing.
 */
export function atCrates(
  player: PlayerName,
  seed: number,
  seconds: number,
  finds = false,
): string | null {
  const world = createSim(parseLevel(generateLevel(0, seed).source), seed)
  world.findsSecrets = finds
  arm(world, false)
  const end = play(world, createTester(player), seconds)
  const at = `seed ${seed}, ${player}`
  if (end === 'time' || end === 'done')
    return `${at}: did not finish (${end}) at ${world.t.toFixed(0)}s`
  // A player killed in the second after a clear has not had time to walk to the crate.
  if (end === 'died') return null
  const rooms = world.rooms!
  for (const room of world.level.plan!.rooms) {
    if (!room.chest || rooms.state[room.id] !== 'cleared') continue
    // A hidden room is cleared from the start; its crate is for a player that opened the wall.
    if (room.role === 'secret' && !finds) continue
    if (!rooms.opened[room.id]) return `${at}: crate of room ${room.id} cleared and never opened`
    // Walking over an item takes nothing, so every open crate was worked to the end.
    // A plate is refused while armour is full, and this floor's vests fill it before the last crate.
    const left = rooms.held[room.id].filter((p) => !p.taken && p.def.id !== 'armourshard')
    if (left.length > 0 && world.health.hp < world.health.hpMax && world.cratesDone.has(room.id))
      return `${at}: crate of room ${room.id} left ${left.map((p) => p.def.id)} behind`
  }
  const { opened, taken, traded } = world.crates
  if (opened < taken + traded) return `${at}: ${taken + traded} worked from ${opened} opened`
  return null
}
