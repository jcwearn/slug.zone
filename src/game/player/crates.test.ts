import { describe, expect, it } from 'vitest'
import { PLAYER_RADIUS, type Disc } from '../engine/collision.ts'
import type { Action } from '../engine/input.ts'
import { ENEMIES } from '../enemies/definitions.ts'
import { crateAhead, crateReady, createRooms } from '../rooms/rooms.ts'
import { facing } from '../sim/world.ts'
import { CRATE_SPAN } from '../world/crates.ts'
import { crateRoom } from '../world/crateroom.fixture.ts'
import { createPlayer, pushPlayer, updatePlayer, type PlayerState } from './controller.ts'

// Asked for: the player walked straight through crates. They stop at a crate's edge and slide
// round it, as creatures do, without the crate being any harder to open.

// Seven cells square, the crate in the middle one, (4.5, 4.5).
const room = crateRoom(7, 7, { x: 4, z: 4 })
const crate = { x: 4.5, z: 4.5 }
const edge = CRATE_SPAN / room.cellSize + PLAYER_RADIUS
const TICK = 1 / 60

function holding(...actions: Action[]) {
  const held = new Set(actions)
  return { isDown: (a: Action) => held.has(a), consumeLook: () => ({ yaw: 0, pitch: 0 }) }
}

/** A player at (x, z) looking at (tx, tz). */
function standing(x: number, z: number, tx: number, tz: number): PlayerState {
  return { ...createPlayer(room), x, z, yaw: facing(x, z, tx, tz) }
}

/** Play `seconds` of ticks holding `actions`; the nearest the player came to the crate's middle. */
function play(
  player: PlayerState,
  seconds: number,
  actions: Action[] = [],
  creatures: Disc[] = [],
): number {
  let nearest = Infinity
  for (let t = 0; t < seconds; t += TICK) {
    updatePlayer(player, room, holding(...actions), TICK, creatures)
    nearest = Math.min(nearest, Math.hypot(player.x - crate.x, player.z - crate.z))
  }
  return nearest
}

describe('the player at a crate', () => {
  it('stops at the edge of a crate it walks straight at', () => {
    const player = standing(1.5, 4.5, crate.x, crate.z)
    const nearest = play(player, 3, ['forward'])
    expect(nearest).toBeGreaterThanOrEqual(edge - 1e-9)
    expect(player.x).toBeCloseTo(crate.x - edge, 3)
    expect(player.z).toBeCloseTo(crate.z, 6)
  })

  it('slides round a crate it walks into off centre and carries on past it', () => {
    const player = standing(1.5, 4.2, 7.5, 4.2)
    const nearest = play(player, 3, ['forward'])
    expect(nearest).toBeGreaterThanOrEqual(edge - 1e-9)
    expect(player.x, 'past the crate').toBeGreaterThan(crate.x + 1)
  })

  it('slides round it with a creature standing beside it, and is never pushed in', () => {
    // A Grub at the crate's corner, where the player sliding round meets it; a creature stops the
    // player by one axis of the step, which on the crate's round edge could end inside it.
    const grub = { x: 3.6, z: 3.6, radius: ENEMIES.grub.radius }
    for (const z of [4.1, 4.3, 4.5]) {
      const player = standing(1.6, z, 7.5, z)
      const nearest = play(player, 2, ['forward'], [grub])
      expect(nearest, `walking in at z ${z}`).toBeGreaterThanOrEqual(edge - 1e-9)
    }
  })

  it('is stopped at its edge when thrown into it', () => {
    const player = standing(2.5, 4.5, crate.x, crate.z)
    // Two cells east would land on the crate's middle.
    pushPlayer(player, 2, 0)
    const nearest = play(player, 0.5)
    expect(nearest).toBeGreaterThanOrEqual(edge - 1e-9)
    expect(player.x).toBeLessThan(crate.x)
  })

  it('can open the crate from wherever walking at it stopped, from every side', () => {
    const rooms = createRooms(room)!
    for (let k = 0; k < 16; k++) {
      const angle = (k / 16) * Math.PI * 2
      const from = { x: crate.x + 2.5 * Math.cos(angle), z: crate.z + 2.5 * Math.sin(angle) }
      const player = standing(from.x, from.z, crate.x, crate.z)
      play(player, 2, ['forward'])
      expect(
        crateAhead(rooms, player, (r) => crateReady(rooms, r)),
        `walking in from ${from.x.toFixed(2)},${from.z.toFixed(2)}, stopped at ${player.x.toFixed(2)},${player.z.toFixed(2)}`,
      ).toBe(0)
    }
  })
})
