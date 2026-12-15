import { hasLineOfSight, moveWithCollision } from '../engine/collision.ts'
import type { Level } from '../world/level.ts'
import type { AmbushSpec, Spot, Trigger } from '../world/types.ts'
import { spawnEnemy, tell, type Enemy } from './enemy.ts'
import { activeDef, isAlive, rouse } from './fsm.ts'
import { cellOf, pathsFor } from './paths.ts'

/**
 * Creatures that arrive during a level: hatched from a nest, laid by a mother,
 * or released at a vent by an ambush. All only report who arrived; the caller
 * adds them to its roster, which is what gives them a body to draw.
 */

/** A vent in line of sight and this near, in grid units, is one the player would see used. */
export const VENT_SIGHT = 12
/** A vent with a living creature this near it is still occupied. */
const VENT_CLEAR = 0.8

export interface Ambush {
  spec: AmbushSpec
  fired: boolean
  /** Creature types still to come out. */
  waiting: string[]
}

export function createAmbushes(level: Level): Ambush[] {
  return level.ambushes.map((spec) => ({ spec, fired: false, waiting: [] }))
}

interface Player {
  x: number
  z: number
}

/** A newcomer that already knows where the player is. */
function arrive(type: string, x: number, z: number, player: Player): Enemy {
  const enemy = spawnEnemy(type, x, z)
  tell(enemy, player.x, player.z)
  rouse(enemy.mind)
  return enemy
}

/**
 * One tick of a nest, or of a creature with a brood: whatever it produces now.
 * The clock runs only while it has cause and room, so one left alone owes no
 * backlog.
 */
export function hatch(
  nest: Enemy,
  level: Level,
  enemies: readonly Enemy[],
  player: Player,
  rng: () => number,
  dt: number,
): Enemy[] {
  const brood = activeDef(nest.mind, nest.def).brood
  if (!brood || !isAlive(nest.mind)) return []
  const room = brood.cap - enemies.filter((e) => e.parent === nest && isAlive(e.mind)).length
  if (room <= 0) return []

  if (!nest.def.rooted) {
    const distance = Math.hypot(player.x - nest.x, player.z - nest.z)
    if (!nest.mind.contact || distance > brood.reach) return []
  } else if (nest.mind.hp >= nest.def.hp) {
    if (!hasLineOfSight(level, nest.x, nest.z, player.x, player.z)) return []
    const away = pathsFor(level).toward(cellOf(level, player.x, player.z))[
      cellOf(level, nest.x, nest.z)
    ]
    if (away < 0 || away > brood.reach) return []
  }

  nest.hatchIn ??= brood.every + (rng() * 2 - 1) * brood.jitter
  nest.hatchIn -= dt
  if (nest.hatchIn > 0) return []
  nest.hatchIn = null

  const facing = Math.atan2(player.z - nest.z, player.x - nest.x)
  return Array.from({ length: Math.min(brood.count ?? 1, room) }, (_, i) => {
    const child = arrive(brood.type, nest.x, nest.z, player)
    // A nest drops them out on the player's side of it; a mother, to either
    // side of herself. Swept so a wall stops it.
    const bearing = nest.def.rooted
      ? facing + (rng() - 0.5) * 2
      : facing + (i % 2 === 0 ? 1 : -1) * (Math.PI / 2)
    const reach = nest.def.radius + child.def.radius + 0.05
    const out = moveWithCollision(
      level,
      nest.x,
      nest.z,
      Math.cos(bearing) * reach,
      Math.sin(bearing) * reach,
      child.def.radius,
    )
    child.x = child.postX = out.x
    child.z = child.postZ = out.z
    child.parent = nest
    return child
  })
}

function fires(on: Trigger, level: Level, player: Player, keys: ReadonlySet<string>): boolean {
  if ('key' in on) return keys.has(on.key)
  if ('door' in on) {
    const at = Math.floor(on.door.z) * level.width + Math.floor(on.door.x)
    return Boolean(level.cells[at]?.open)
  }
  const x = Math.floor(player.x)
  const z = Math.floor(player.z)
  return x >= on.room.x0 && x <= on.room.x1 && z >= on.room.z0 && z <= on.room.z1
}

/**
 * Set off whatever has been tripped and let out what can come out unseen. With
 * every vent in the player's sight the ambush waits for them to look away.
 */
export function releaseAmbushes(
  ambushes: Ambush[],
  level: Level,
  enemies: readonly Enemy[],
  player: Player,
  keys: ReadonlySet<string>,
  rng: () => number,
): Enemy[] {
  const out: Enemy[] = []
  const free = (vent: Spot) =>
    !(
      Math.hypot(vent.x - player.x, vent.z - player.z) <= VENT_SIGHT &&
      hasLineOfSight(level, player.x, player.z, vent.x, vent.z)
    ) &&
    ![...enemies, ...out].some(
      (e) => isAlive(e.mind) && Math.hypot(e.x - vent.x, e.z - vent.z) < VENT_CLEAR,
    )

  for (const ambush of ambushes) {
    if (!ambush.fired && fires(ambush.spec.on, level, player, keys)) {
      ambush.fired = true
      ambush.waiting = [...ambush.spec.creatures]
    }
    while (ambush.waiting.length > 0) {
      const open = ambush.spec.vents.filter(free)
      if (open.length === 0) break
      const vent = open[Math.floor(rng() * open.length)]
      out.push(arrive(ambush.waiting.shift()!, vent.x, vent.z, player))
    }
  }
  return out
}
