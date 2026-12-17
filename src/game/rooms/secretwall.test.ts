import { describe, expect, it } from 'vitest'
import { tickDoors, tryOpen, useHint } from '../world/doors.ts'
import { parseLevel } from '../world/level.ts'
import { createSim, roomsContext, type SimWorld } from '../sim/world.ts'
import { generateLevel } from './generate.ts'
import {
  chestsTotal,
  clearedCells,
  countsChest,
  crateReady,
  openCrate,
  roomDoor,
  secretWall,
  tickRooms,
  tradeCrate,
  tradePays,
} from './rooms.ts'

/**
 * SLZ-93, the approved plan "hidden walls that lead to a free crate": the wall shows no prompt,
 * answers CLEAR THE ROOM while the room it is found from is locked, opens once that room is
 * cleared, and its room holds a crate that pays and trades like any other and is not an item to
 * find.
 */

function hiding(): SimWorld {
  for (let seed = 1; seed < 60; seed++) {
    const level = parseLevel(generateLevel(0, seed).source)
    if (level.plan?.secret) return createSim(level, seed)
  }
  throw new Error('no generated floor hides a room')
}

const wallOf = (world: SimWorld) => world.level.plan!.secret!

describe('the hidden wall', () => {
  it('is told apart from every ordinary door by the room it is found from', () => {
    const world = hiding()
    const rooms = world.rooms!
    const at = wallOf(world)
    for (const door of world.level.plan!.doors) expect(secretWall(rooms, door)).toBeNull()
    expect(roomDoor(rooms, at, world.player)).not.toBe('enter')

    rooms.state[at.from] = 'waiting'
    expect(secretWall(rooms, at)).toBe('wait')
    rooms.state[at.from] = 'locked'
    expect(secretWall(rooms, at)).toBe('wait')
    rooms.state[at.from] = 'cleared'
    expect(secretWall(rooms, at)).toBe('open')
  })

  it('shows no prompt, whoever looks at it from in front', () => {
    const world = hiding()
    const at = wallOf(world)
    // From the floor in front of it, looking at it: -sin(yaw) = dx, -cos(yaw) = dz.
    const yaw = Math.atan2(-at.dx, -at.dz)
    const x = at.x - at.dx + 0.5
    const z = at.z - at.dz + 0.5
    expect(useHint(world.level, world.doors, x, z, yaw)).toEqual({ kind: 'none' })
  })

  it('lifts when used', () => {
    const world = hiding()
    const at = wallOf(world)
    expect(tryOpen(world.doors, at.x, at.z).outcome).toBe('opened')
    for (let t = 0; t < 3; t += 1 / 60) tickDoors(world.doors, world.level, 1 / 60)
    expect(world.level.cells[at.z * world.level.width + at.x].open).toBe(true)
  })
})

describe('the hidden room', () => {
  it('is never locked, and has nothing in it to clear', () => {
    const world = hiding()
    const at = wallOf(world)
    const room = world.level.plan!.rooms[at.room]
    expect(world.rooms!.state[at.room]).toBe('cleared')
    // Standing in the middle of it for a minute leaves it, and every other room, as it was.
    const cell = room.cells[0]
    world.player.x = (cell % world.level.width) + 0.5
    world.player.z = Math.floor(cell / world.level.width) + 0.5
    const before = [...world.rooms!.state]
    for (let t = 0; t < 60; t += 1 / 60) {
      expect(tickRooms(world.rooms!, roomsContext(world), 1 / 60)).toEqual([])
    }
    expect(world.rooms!.state).toEqual(before)
  })

  it('opens its crate at once, and the crate pays and trades like any other', () => {
    const world = hiding()
    const at = wallOf(world)
    const rooms = world.rooms!
    expect(crateReady(rooms, at.room)).toBe(true)
    const event = openCrate(rooms, at.room, roomsContext(world))
    expect(event?.kind).toBe('chest')
    expect(rooms.held[at.room].length).toBeGreaterThan(0)

    world.health.hp = 40
    expect(tradePays(world.health)).toBeGreaterThan(0)
    const before = world.health.hp
    const traded = tradeCrate(rooms, at.room, world.health)
    expect(traded.gained).toBeGreaterThan(0)
    expect(traded.counts).toBe(false)
    expect(world.health.hp).toBeGreaterThan(before)
  })

  it('is no item to find: its crate is left out of the level total and never counts', () => {
    const world = hiding()
    const at = wallOf(world)
    const rooms = world.rooms!
    const paying = world.level.plan!.rooms.filter((r) => r.reward && r.role !== 'secret').length
    expect(chestsTotal(world.level)).toBe(paying)
    expect(countsChest(rooms, at.room)).toBe(false)
    expect(countsChest(rooms, at.room)).toBe(false)
  })

  it('is not tinted on the map as a room that was cleared', () => {
    const world = hiding()
    const at = wallOf(world)
    const tinted = clearedCells(world.rooms!)
    for (const cell of world.level.plan!.rooms[at.room].cells) expect(tinted.has(cell)).toBe(false)
  })
})
