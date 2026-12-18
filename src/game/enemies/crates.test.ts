import { describe, expect, it } from 'vitest'
import { PLAYER_RADIUS } from '../engine/collision.ts'
import { mulberry32 } from '../engine/math.ts'
import { createHealth } from '../player/health.ts'
import { CRATE_SPAN } from '../world/crates.ts'
import { crateRoom } from '../world/crateroom.fixture.ts'
import { updateCreatures, type CreatureWorld } from './creatures.ts'
import { spawnEnemy, tell, type Enemy } from './enemy.ts'
import { isAlive, rouse } from './fsm.ts'
import { Globs } from './projectiles.ts'

// Asked for: creatures neither bumped into crates nor went round them, but walked straight through.

const STEP = 1 / 60

// Nine cells across and fifteen deep, the crate in the middle, (5.5, 8.5), on the line between
// where the creatures start and where the player stands.
const room = crateRoom(9, 15, { x: 5, z: 8 })
const crate = { x: 5.5, z: 8.5 }
const player = { x: 5.5, z: 14.5 }

function fight(enemies: Enemy[]): CreatureWorld {
  const health = createHealth()
  health.hp = 1e6
  for (const enemy of enemies) {
    enemy.facing = Math.atan2(-(player.x - enemy.x), -(player.z - enemy.z))
    tell(enemy, player.x, player.z)
    rouse(enemy.mind)
  }
  return {
    level: room,
    enemies,
    player: { ...player },
    playerRadius: PLAYER_RADIUS,
    health,
    globs: new Globs(),
    rng: mulberry32(1),
  }
}

describe('a creature with a crate between it and the player', () => {
  // Each that walks up to bite. Grubs in a pack spread round the player and a lone one runs, so
  // the Grub is one that has had its fright and fights alone.
  it.each(['grub', 'slimebloat', 'shellback', 'brute'])(
    '%s goes round it to reach the player, and never stands in it',
    (type) => {
      const walker = spawnEnemy(type, 5.5, 2.5)
      walker.braved = true
      const w = fight([walker])
      let reached = false
      for (let t = 0; t < 12 && !reached; t += STEP) {
        updateCreatures(w, STEP)
        expect(isAlive(walker.mind)).toBe(true)
        const off = Math.hypot(walker.x - crate.x, walker.z - crate.z)
        expect(off, `at ${walker.x.toFixed(2)},${walker.z.toFixed(2)}`).toBeGreaterThanOrEqual(
          CRATE_SPAN / room.cellSize + walker.def.radius - 1e-9,
        )
        reached = Math.hypot(walker.x - player.x, walker.z - player.z) <= walker.def.attackRange
      }
      expect(reached, `${type} got to the player`).toBe(true)
    },
  )
})
