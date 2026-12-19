import { describe, expect, it } from 'vitest'
import { PLAYER_RADIUS } from '../engine/collision.ts'
import { isAlive } from '../enemies/fsm.ts'
import { createRun } from '../run.ts'
import { CRATE_SPAN } from '../world/crates.ts'
import { levelFor } from '../world/episode.ts'
import { parseLevel } from '../world/level.ts'
import { LEVELS } from '../world/levels/index.ts'
import { createTester } from './players.ts'
import { arm, play } from './run.ts'
import { createSim } from './world.ts'

// Asked for: creatures walked straight through crates. Played on the floors the game deals, by the
// player that clears every room, every creature a level has, waves and arrivals included, is
// watched on every tick. Before crates were solid to creatures, these three runs walked sixteen of
// them into a crate's box.

const SEEDS = [1, 2, 3]

describe('creatures on the floors the game deals', () => {
  it.each(LEVELS.map((level, index) => [level.id, index] as const))(
    'never stand in a crate on %s',
    (_id, index) => {
      const inside: string[] = []
      for (const seed of SEEDS) {
        const level = parseLevel(levelFor(createRun(1, seed), index))
        const crates = level.plan!.rooms.flatMap((room) =>
          room.chest ? [{ x: room.chest.x + 0.5, z: room.chest.z + 0.5 }] : [],
        )
        expect(crates.length).toBeGreaterThan(0)
        const world = createSim(level, seed)
        arm(world, false)
        play(world, createTester('explore'), 240, () => {
          for (const enemy of world.enemies) {
            if (!isAlive(enemy.mind) || enemy.def.rooted) continue
            for (const crate of crates) {
              const into =
                CRATE_SPAN / level.cellSize +
                enemy.def.radius -
                Math.hypot(enemy.x - crate.x, enemy.z - crate.z)
              if (into > 1e-9)
                inside.push(
                  `seed ${seed} ${enemy.def.id} ${into.toFixed(2)} into the crate at ${crate.x},${crate.z}`,
                )
            }
          }
        })
      }
      expect([...new Set(inside)].slice(0, 5)).toEqual([])
    },
    60_000,
  )
})

// Asked for: the player walked straight through crates too. Played the same way, by the player that
// clears every room and by the one that goes straight for the way out, and watched on every tick,
// blows that throw the player and creatures pressing on them included. Before crates were solid to
// the player, every one of these runs stood the player in a crate's box.

describe('the player on the floors the game deals', () => {
  it.each(LEVELS.map((level, index) => [level.id, index] as const))(
    'never stands in a crate on %s',
    (_id, index) => {
      const inside: string[] = []
      for (const seed of SEEDS) {
        for (const who of ['explore', 'bot'] as const) {
          const level = parseLevel(levelFor(createRun(1, seed), index))
          const world = createSim(level, seed)
          arm(world, false)
          play(world, createTester(who), 240, () => {
            for (const crate of level.crates) {
              const { x, z } = world.player
              const into = crate.radius + PLAYER_RADIUS - Math.hypot(x - crate.x, z - crate.z)
              if (into > 1e-9)
                inside.push(
                  `seed ${seed} ${who} ${into.toFixed(2)} into the crate at ${crate.x},${crate.z}`,
                )
            }
          })
        }
      }
      expect([...new Set(inside)].slice(0, 5)).toEqual([])
    },
    60_000,
  )
})
