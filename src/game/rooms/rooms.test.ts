import { describe, expect, it } from 'vitest'
import { brineEnemy, hitEnemy, spawnEnemy, type Enemy } from '../enemies/enemy.ts'
import { explode } from '../weapons/blast.ts'
import { cut } from '../weapons/melee.ts'
import { WEAPONS } from '../weapons/definitions.ts'
import { isUnaware } from '../enemies/fsm.ts'
import { createHealth } from '../player/health.ts'
import { createArsenal } from '../weapons/arsenal.ts'
import { PERKS } from '../weapons/perks.ts'
import { tickDoors, type Door } from '../world/doors.ts'
import { parseLevel } from '../world/level.ts'
import type { RoomPlan } from '../world/types.ts'
import { advance, createSim, roomsContext, shoot, type SimWorld } from '../sim/world.ts'
import type { Action } from '../engine/input.ts'

const NONE = new Set<Action>()
import { generateLevelOne } from './generate.ts'
import * as THREE from 'three'
import { ITEMS } from '../pickups/definitions.ts'
import { buildPickupView, posePickup } from '../pickups/render.ts'
import type { Spot } from '../world/types.ts'
import { ChestViews } from './views.ts'
import { reachableAlive } from './stuck.ts'
import {
  BUBBLE_SECONDS,
  CLEAR_OF_DOOR,
  WAVE_DISTANCE,
  blockedBy,
  chestFacing,
  chestSpots,
  creaturesLeft,
  hatchesHere,
  occupants,
  payout,
  shotFired,
  tickRooms,
  useful,
  type RoomEvent,
} from './rooms.ts'

/**
 * The room rules, one fact each, on a real generated floor. The tick is driven
 * by hand -- rooms, then doors -- so a creature or the player stays exactly
 * where the test put it.
 */

const DT = 1 / 60

function floor(seed: number): SimWorld {
  return createSim(parseLevel(generateLevelOne(seed).source), seed)
}

/** The first seed whose plan has a room that holds a second wave back. */
function waveFloor(): { world: SimWorld; room: RoomPlan } {
  for (let seed = 1; seed < 200; seed++) {
    const world = floor(seed)
    const room = world.level.plan!.rooms.find((r) => r.second.length > 0 && r.role === 'fight')
    if (room) return { world, room }
  }
  throw new Error('no generated floor holds a second wave back')
}

function tick(world: SimWorld, seconds: number): RoomEvent[] {
  const events: RoomEvent[] = []
  for (let t = 0; t < seconds; t += DT) {
    events.push(...tickRooms(world.rooms!, roomsContext(world), DT))
    tickDoors(world.doors, world.level, DT, blockedBy(world.enemies, world.player))
  }
  return events
}

const doorsOf = (world: SimWorld, room: RoomPlan): Door[] =>
  room.doors.map((i) => {
    const at = world.level.plan!.doors[i]
    return world.doors.find((d) => d.x === at.x && d.z === at.z)!
  })

const openAll = (doors: Door[]) => {
  for (const door of doors) {
    door.phase = 'open'
    door.openness = 1
  }
}

/** The floor cell of a room farthest from any of its doorways, as a point to stand on. */
function middleOf(world: SimWorld, room: RoomPlan): { x: number; z: number } {
  const { width } = world.level
  const plan = world.level.plan!
  let best = { x: 0, z: 0, clear: -1 }
  for (const cell of room.cells) {
    const x = (cell % width) + 0.5
    const z = Math.floor(cell / width) + 0.5
    const clear = Math.min(
      ...room.doors.map((i) => Math.hypot(plan.doors[i].x + 0.5 - x, plan.doors[i].z + 0.5 - z)),
    )
    if (clear > best.clear) best = { x, z, clear }
  }
  return best
}

const standIn = (world: SimWorld, room: RoomPlan) => {
  const at = middleOf(world, room)
  world.player.x = at.x
  world.player.z = at.z
}

const firstFight = (world: SimWorld) =>
  world.level.plan!.rooms.find((r) => r.role === 'fight' && r.onPath)!

/** Take every creature standing in the room off the board. */
function empty(world: SimWorld, room: number): void {
  for (const e of occupants(world.rooms!, world.enemies, room)) e.mind.state = 'dead'
}

describe('a room locks when the player is clear of its doorways', () => {
  it('shuts every door of it, and only then', () => {
    const world = floor(7)
    const room = firstFight(world)
    const doors = doorsOf(world, room)
    openAll(doors)

    // Just inside a doorway: nothing happens.
    const door = world.level.plan!.doors[room.doors[0]]
    const inside = middleOf(world, room)
    const toward = { x: door.x + 0.5 - inside.x, z: door.z + 0.5 - inside.z }
    const length = Math.hypot(toward.x, toward.z)
    world.player.x = door.x + 0.5 - (toward.x / length) * (CLEAR_OF_DOOR - 0.1)
    world.player.z = door.z + 0.5 - (toward.z / length) * (CLEAR_OF_DOOR - 0.1)
    tick(world, 1)
    expect(world.rooms!.state[room.id]).toBe('waiting')
    expect(doors.every((d) => d.openness === 1)).toBe(true)

    standIn(world, room)
    tick(world, 3)
    expect(world.rooms!.state[room.id]).toBe('locked')
    expect(doors.every((d) => d.gate && d.phase === 'closed')).toBe(true)
  })
})

describe('a gate never shuts on a body', () => {
  it('waits for a creature standing in the doorway, then shuts once it has gone', () => {
    const world = floor(7)
    const room = firstFight(world)
    const doors = doorsOf(world, room)
    openAll(doors)
    const spec = world.level.plan!.doors[room.doors[0]]
    const guest = world.enemies.find((e) => e.def.id === 'grub') ?? world.enemies[0]
    guest.x = spec.x + 0.5
    guest.z = spec.z + 0.5
    standIn(world, room)

    tick(world, 4)
    expect(world.rooms!.state[room.id]).toBe('locked')
    expect(doors[0].openness, 'the leaf came down on the creature').toBe(1)

    guest.x = middleOf(world, room).x
    guest.z = middleOf(world, room).z
    tick(world, 3)
    expect(doors[0].openness).toBe(0)
  })

  it('stops a falling gate when something steps into the doorway', () => {
    const world = floor(7)
    const room = firstFight(world)
    const doors = doorsOf(world, room)
    openAll(doors)
    standIn(world, room)
    tick(world, 0.3)
    const mid = doors[0].openness
    expect(mid, 'the gate should be on its way down').toBeLessThan(1)
    expect(mid).toBeGreaterThan(0)

    const spec = world.level.plan!.doors[room.doors[0]]
    const guest = world.enemies[0]
    guest.x = spec.x + 0.5
    guest.z = spec.z + 0.5
    tick(world, 2)
    expect(doors[0].openness).toBe(mid)
  })

  it('lifts its gates when the player is back in a room that is cleared, the fight still on', () => {
    const world = floor(7)
    const room = firstFight(world)
    const doors = doorsOf(world, room)
    openAll(doors)
    standIn(world, room)
    tick(world, 3)
    expect(doors.every((d) => d.gate)).toBe(true)

    const start = world.level.plan!.rooms.find((r) => r.role === 'start')!
    standIn(world, start)
    tick(world, 3)
    expect(world.rooms!.state[room.id]).toBe('locked')
    expect(doors.every((d) => !d.gate && d.phase === 'open')).toBe(true)
  })

  it('lifts its gates when the room is cleared', () => {
    const world = floor(7)
    const room = firstFight(world)
    const doors = doorsOf(world, room)
    openAll(doors)
    standIn(world, room)
    tick(world, 3)
    expect(doors.every((d) => d.gate)).toBe(true)

    empty(world, room.id)
    tick(world, 3)
    expect(world.rooms!.state[room.id]).toBe('cleared')
    expect(doors.every((d) => !d.gate && d.phase === 'open')).toBe(true)
  })
})

describe('a creature counts for the room it stands in', () => {
  it('keeps a room from clearing while a hatchling of its clutch lives in it', () => {
    const world = floor(7)
    const room = firstFight(world)
    openAll(doorsOf(world, room))
    standIn(world, room)
    tick(world, 1)
    empty(world, room.id)

    const at = middleOf(world, room)
    const hatchling = spawnEnemy('grub', at.x, at.z)
    hatchling.parent = world.enemies[0]
    world.enemies.push(hatchling)
    expect(creaturesLeft(world.rooms!, world.enemies)).toBeGreaterThan(0)
    tick(world, 1)
    expect(world.rooms!.state[room.id], 'cleared with a hatchling alive').toBe('locked')

    hatchling.mind.state = 'dead'
    tick(world, 1)
    expect(world.rooms!.state[room.id]).toBe('cleared')
  })

  it('counts a creature in a doorway for both rooms either side', () => {
    const world = floor(7)
    const spec = world.level.plan!.doors[0]
    const guest = world.enemies[0]
    guest.x = spec.x + 0.5
    guest.z = spec.z + 0.5
    expect(occupants(world.rooms!, world.enemies, spec.a)).toContain(guest)
    expect(occupants(world.rooms!, world.enemies, spec.b)).toContain(guest)
  })

  it('lets a hatchling out of its room count for the room it reached', () => {
    const world = floor(7)
    const room = firstFight(world)
    const spec = world.level.plan!.doors[room.doors[0]]
    const other = spec.a === room.id ? spec.b : spec.a
    const next = world.level.plan!.rooms[other]
    const hatchling = spawnEnemy('grub', middleOf(world, next).x, middleOf(world, next).z)
    hatchling.parent = world.enemies[0]
    world.enemies.push(hatchling)
    expect(occupants(world.rooms!, world.enemies, other)).toContain(hatchling)
    expect(occupants(world.rooms!, world.enemies, room.id)).not.toContain(hatchling)
  })
})

describe('shooting in from a doorway', () => {
  it('brings the room out and locks both rooms as one fight, leaving the door between them open', () => {
    const world = floor(7)
    const room = firstFight(world)
    const index = room.doors[0]
    const spec = world.level.plan!.doors[index]
    const door = world.doors.find((d) => d.x === spec.x && d.z === spec.z)!
    openAll([door])
    world.player.x = spec.x + 0.5
    world.player.z = spec.z + 0.5

    shotFired(world.rooms!, roomsContext(world))
    const { state, group } = world.rooms!
    expect(state[spec.a]).toBe('locked')
    expect(state[spec.b]).toBe('locked')
    expect(group[spec.a]).toBe(group[spec.b])
    for (const e of occupants(world.rooms!, world.enemies, room.id)) expect(e.area).toBeNull()

    // Back in the room, the gates round the two rooms fall, but not the door between them.
    standIn(world, room)
    tick(world, 3)
    expect(door.gate).toBe(false)
    expect(door.openness).toBe(1)
  })
})

describe('the second wave', () => {
  it('starts when one creature is left, bubbles 1.2 s, and climbs out at least 3.5 cells away', () => {
    const { world, room } = waveFloor()
    openAll(doorsOf(world, room))
    standIn(world, room)
    tick(world, 1)
    const inside = occupants(world.rooms!, world.enemies, room.id)
    expect(inside.length).toBe(room.first.length)

    for (const e of inside.slice(2)) e.mind.state = 'dead'
    const quiet = tick(world, 1)
    expect(
      quiet.filter((e) => e.kind === 'bubble'),
      'two left is too many',
    ).toEqual([])

    inside[1].mind.state = 'dead'
    const events = tick(world, BUBBLE_SECONDS - 0.1)
    const bubbles = events.filter((e) => e.kind === 'bubble')
    expect(bubbles.length).toBeGreaterThan(0)
    expect(
      events.filter((e) => e.kind === 'spawn'),
      'came out before the drain had bubbled',
    ).toEqual([])
    const far = room.drains.filter(
      (d) => Math.hypot(d.x + 0.5 - world.player.x, d.z + 0.5 - world.player.z) >= WAVE_DISTANCE,
    )
    for (const b of bubbles) {
      if (b.kind !== 'bubble') continue
      const fromPlayer = Math.hypot(b.x - world.player.x, b.z - world.player.z)
      if (far.length > 0) expect(fromPlayer).toBeGreaterThanOrEqual(WAVE_DISTANCE)
      else {
        const farthest = Math.max(
          ...room.drains.map((d) =>
            Math.hypot(d.x + 0.5 - world.player.x, d.z + 0.5 - world.player.z),
          ),
        )
        expect(fromPlayer).toBeCloseTo(farthest, 5)
      }
    }

    const after = tick(world, 0.3)
    const spawned = after.filter((e) => e.kind === 'spawn')
    expect(spawned.length).toBe(room.second.length)
  })

  it('keeps the room from clearing until the wave has come and been killed', () => {
    const { world, room } = waveFloor()
    openAll(doorsOf(world, room))
    standIn(world, room)
    tick(world, 1)
    empty(world, room.id)
    tick(world, BUBBLE_SECONDS / 2)
    expect(world.rooms!.state[room.id], 'cleared while the drains bubbled').toBe('locked')

    // The wave climbs out on a tick when nothing else lives; the room is not clear then.
    let arrived: RoomEvent[] = []
    for (let t = 0; t < BUBBLE_SECONDS * 60 && arrived.length === 0; t++) {
      arrived = tick(world, DT).filter((e) => e.kind === 'spawn')
    }
    expect(arrived.length).toBe(room.second.length)
    for (const e of arrived) if (e.kind === 'spawn') world.enemies.push(e.enemy)
    tick(world, 0.5)
    expect(world.rooms!.state[room.id], 'cleared as the wave arrived').toBe('locked')
    expect(world.doors.some((d) => d.gate)).toBe(true)

    empty(world, room.id)
    tick(world, 0.5)
    expect(world.rooms!.state[room.id]).toBe('cleared')
  })
})

/** The first generated floor with a room on the way that starts with three or more creatures that move. */
function crowdFloor(): { world: SimWorld; room: RoomPlan } {
  for (let seed = 1; seed < 200; seed++) {
    const world = floor(seed)
    const room = world.level.plan!.rooms.find(
      (r) =>
        r.role === 'fight' && r.onPath && r.first.filter((c) => c.type !== 'clutch').length >= 3,
    )
    if (room) return { world, room }
  }
  throw new Error('no generated floor has a crowded room on the way')
}

const none: ReadonlySet<never> = new Set()

const hunting = (e: Enemy) => !isUnaware(e.mind)

/** Put every creature of a room somewhere it would ignore the player. */
function dozing(world: SimWorld, room: number): void {
  const states = ['idle', 'search', 'return', 'watch'] as const
  occupants(world.rooms!, world.enemies, room).forEach((e, i) => {
    e.mind.state = states[i % states.length]
    e.mind.asleep = i % 2 === 0
    e.mind.contact = false
  })
}

describe('what a lock, a shot and the told rule do to the creatures', () => {
  it('sets every creature of a room hunting when its gates drop, whatever it was doing', () => {
    const { world, room } = crowdFloor()
    openAll(doorsOf(world, room))
    dozing(world, room.id)
    standIn(world, room)
    tick(world, DT * 2)
    const inside = occupants(world.rooms!, world.enemies, room.id).filter((e) => !e.def.rooted)
    expect(inside.length).toBeGreaterThan(1)
    for (const e of inside) {
      expect(hunting(e), `${e.def.id} in ${e.mind.state}`).toBe(true)
      expect(e.goalX).toBeCloseTo(world.player.x, 5)
    }
  })

  it('does not send a creature of a locked room home', () => {
    const { world, room } = crowdFloor()
    openAll(doorsOf(world, room))
    standIn(world, room)
    tick(world, DT * 2)
    const e = occupants(world.rooms!, world.enemies, room.id).find((c) => !c.def.rooted)!
    e.mind.state = 'return'
    for (let t = 0; t < 600; t++) {
      advance(world, none)
      expect(e.mind.state, 'went home inside a locked room').not.toBe('return')
    }
  })

  it('brings the whole room out for a shot from the doorway, however far and asleep', () => {
    const { world, room } = crowdFloor()
    const spec = world.level.plan!.doors[room.doors[0]]
    const door = world.doors.find((d) => d.x === spec.x && d.z === spec.z)!
    openAll([door])
    dozing(world, room.id)
    world.player.x = spec.x + 0.5
    world.player.z = spec.z + 0.5
    shotFired(world.rooms!, roomsContext(world))
    const inside = occupants(world.rooms!, world.enemies, room.id).filter((e) => !e.def.rooted)
    expect(inside.length).toBeGreaterThan(1)
    for (const e of inside) expect(hunting(e), `${e.def.id} in ${e.mind.state}`).toBe(true)
  })

  it('tells the last two where the player is, so none is left to hunt for', () => {
    const { world, room } = crowdFloor()
    openAll(doorsOf(world, room))
    standIn(world, room)
    tick(world, DT * 2)
    const live = occupants(world.rooms!, world.enemies, room.id).filter((e) => !e.def.rooted)
    for (const e of live.slice(2)) e.mind.state = 'dead'
    const last = live.slice(0, 2)
    for (const e of last) {
      e.mind.state = 'search'
      e.mind.asleep = true
      e.mind.contact = false
    }
    for (let t = 0; t < 7 * 60; t++) advance(world, none)
    for (const e of last) expect(hunting(e), `${e.def.id} in ${e.mind.state}`).toBe(true)
  })
})

describe('a fight across two rooms', () => {
  it('starts the second wave only when one creature is left in both rooms together', () => {
    const { world, room } = waveFloor()
    const index = room.doors[0]
    const spec = world.level.plan!.doors[index]
    const other = world.level.plan!.rooms[spec.a === room.id ? spec.b : spec.a]
    const door = world.doors.find((d) => d.x === spec.x && d.z === spec.z)!
    openAll([door])
    world.player.x = spec.x + 0.5
    world.player.z = spec.z + 0.5
    shotFired(world.rooms!, roomsContext(world))
    standIn(world, room)
    tick(world, DT * 2)

    const mine = occupants(world.rooms!, world.enemies, room.id)
    const at = middleOf(world, other)
    for (const e of mine.slice(1)) {
      e.x = at.x
      e.z = at.z
    }
    const quiet = tick(world, 1)
    expect(occupants(world.rooms!, world.enemies, room.id).length).toBe(1)
    expect(
      quiet.filter((e) => e.kind === 'bubble'),
      'a wave started with the first still alive next door',
    ).toEqual([])

    for (const e of mine.slice(1)) e.mind.state = 'dead'
    for (const e of occupants(world.rooms!, world.enemies, other.id)) e.mind.state = 'dead'
    const lit = tick(world, 1)
    expect(lit.filter((e) => e.kind === 'bubble').length).toBeGreaterThan(0)
  })
})

describe('standing in the doorway between the rooms of one fight', () => {
  it('keeps the outer gates down, the count up and the clutch hatching', () => {
    const { world, room } = waveFloor()
    const spec = world.level.plan!.doors[room.doors[0]]
    const other = world.level.plan!.rooms[spec.a === room.id ? spec.b : spec.a]
    const between = world.doors.find((d) => d.x === spec.x && d.z === spec.z)!
    for (const r of [room, other]) openAll(doorsOf(world, r))
    world.player.x = spec.x + 0.5
    world.player.z = spec.z + 0.5
    shotFired(world.rooms!, roomsContext(world))
    standIn(world, room)
    tick(world, 2)
    const outer = [...doorsOf(world, room), ...doorsOf(world, other)].filter((d) => d !== between)
    expect(outer.some((d) => d.gate)).toBe(true)
    const shut = outer.filter((d) => d.gate)

    world.player.x = spec.x + 0.5
    world.player.z = spec.z + 0.5
    tick(world, 1)
    expect(world.rooms!.here).toBe(-1)
    for (const d of shut) expect(d.gate, 'a gate lifted with the player in the doorway').toBe(true)
    expect(creaturesLeft(world.rooms!, world.enemies)).not.toBeNull()

    const nest = spawnEnemy('clutch', 0, 0)
    const at = middleOf(world, other)
    nest.x = at.x
    nest.z = at.z
    expect(hatchesHere(world.rooms!)(nest)).toBe(true)
  })
})

describe('the count under the arms', () => {
  it('shows nothing outside a fight and what is left, wave included, inside one', () => {
    const { world, room } = waveFloor()
    const start = world.level.plan!.rooms.find((r) => r.role === 'start')!
    standIn(world, start)
    tick(world, DT * 2)
    expect(creaturesLeft(world.rooms!, world.enemies)).toBeNull()

    openAll(doorsOf(world, room))
    standIn(world, room)
    tick(world, DT * 2)
    expect(creaturesLeft(world.rooms!, world.enemies)).toBe(room.first.length + room.second.length)
  })
})

describe('what a chest pays', () => {
  const kit = () => ({ health: createHealth(), arsenal: createArsenal() })

  it('never pays ammo the player cannot carry', () => {
    const { health, arsenal } = kit()
    arsenal.owned.add('grinder')
    arsenal.ammo.coarse = arsenal.ammoMax.coarse
    expect(payout('ammo', ['sprinkler'], 0, health, arsenal)).not.toEqual(['coarsebox'])
  })

  it('gives the next useful thing instead, and a shard when everything is full', () => {
    const { health, arsenal } = kit()
    arsenal.owned.add('grinder')
    arsenal.ammo.coarse = arsenal.ammoMax.coarse
    expect(payout('ammo', [], 0, health, arsenal)).toEqual(['armour'])

    health.armour = health.armourMax
    health.hp = 50
    expect(payout('ammo', [], 0, health, arsenal)).toEqual(['medkit'])

    health.hp = health.hpMax
    expect(payout('ammo', [], 0, health, arsenal)).toEqual(['armourshard'])
  })

  it('a weapon that takes no ammo is worth paying only until it is owned', () => {
    const { health, arsenal } = kit()
    arsenal.owned.delete('saltsaw')
    expect(useful('saltsaw', health, arsenal)).toBe(true)
    arsenal.owned.add('saltsaw')
    expect(useful('saltsaw', health, arsenal)).toBe(false)
  })

  it('pays the ammo of the gun held with the least left', () => {
    const { health, arsenal } = kit()
    arsenal.owned.add('grinder')
    arsenal.owned.add('sprinkler')
    arsenal.ammo.coarse = 50
    arsenal.ammo.fine = 10
    expect(payout('ammo', [], 0, health, arsenal)).toEqual(['finebag'])
  })

  it('pays the next weapon not yet owned', () => {
    const { health, arsenal } = kit()
    arsenal.owned.add('grinder')
    expect(payout('weapon', ['grinder', 'sprinkler', 'icemelter'], 0, health, arsenal)).toEqual([
      'sprinkler',
    ])
  })
})

describe('where an opened chest holds its items', () => {
  const level = parseLevel(generateLevelOne(7).source)
  const room = level.plan!.rooms.find((r) => r.chest)!
  const faces: Spot[] = [
    { x: 0, z: 1 },
    { x: 0, z: -1 },
    { x: 1, z: 0 },
    { x: -1, z: 0 },
  ]

  /**
   * The opened strongbox as drawn, around the chest's middle in world space: the bounds of each part of the
   * box and grate, and the surface points of the lid, which leans, so its bounds would claim empty corners.
   */
  function drawn(facing: Spot): { parts: THREE.Box3[]; lid: THREE.Vector3[] } {
    const chests = new ChestViews(level)
    chests.open(room.id, facing)
    // Opening adds the opened box last.
    const opened = chests.group.children[chests.group.children.length - 1]
    opened.updateMatrixWorld(true)
    const middle = new THREE.Vector3(-opened.position.x, 0, -opened.position.z)
    const parts: THREE.Box3[] = []
    const lid: THREE.Vector3[] = []
    opened.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      if (o.parent === opened) {
        parts.push(new THREE.Box3().setFromObject(o).translate(middle))
        return
      }
      const at = o.geometry.getAttribute('position')
      for (let i = 0; i < at.count; i++)
        lid.push(
          new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld).add(middle),
        )
    })
    return { parts, lid }
  }
  const boxParts = (facing: Spot): THREE.Box3[] => drawn(facing).parts

  /** The drawn body of an item hovering at a spot in cells from the chest's middle, at one moment of its spin and bob. */
  function bodyAt(id: string, spot: Spot, age: number): THREE.Box3 {
    const view = buildPickupView(ITEMS[id])
    const pickup = { def: ITEMS[id], x: spot.x, z: spot.z, taken: false, chest: room.id }
    posePickup(view, pickup, level.cellSize, level.wallHeight, age, { x: 0, z: 0 })
    view.group.updateMatrixWorld(true)
    return new THREE.Box3().setFromObject(view.body)
  }

  const payable = Object.keys(ITEMS).filter((id) => ITEMS[id].effect.kind !== 'key')

  it('holds every item an opened chest can pay clear of every drawn part of the box, turned to any side', () => {
    for (const facing of faces) {
      const { parts, lid } = drawn(facing)
      for (const count of [1, 2]) {
        const spots = chestSpots(facing, count, level.cellSize)
        // Only the salt lick is ever paid in a pair.
        for (const id of count === 2 ? ['lick'] : payable) {
          for (const spot of spots)
            for (let age = 0; age < 8; age += 1 / 6) {
              const body = bodyAt(id, spot, age)
              const at = `${id} of ${count} facing ${facing.x},${facing.z} at ${age.toFixed(2)}`
              for (const part of parts) expect(part.intersectsBox(body), at).toBe(false)
              expect(
                lid.filter((point) => body.containsPoint(point)),
                `${at} against the lid`,
              ).toEqual([])
            }
          const bodies = spots.map((spot) => bodyAt(id, spot, 0))
          if (bodies.length === 2)
            expect(bodies[0].intersectsBox(bodies[1]), `${id} pair`).toBe(false)
        }
      }
    }
  })

  it('holds every item over the box itself, inside its footprint, turned to any side', () => {
    for (const facing of faces) {
      // The box and its light, not the wider grate it stands on or the raised lid.
      const footprint = new THREE.Box3()
      for (const part of boxParts(facing))
        if (part.max.y > 0.2 && part.max.y < 1) footprint.union(part)
      for (const count of [1, 2])
        for (const spot of chestSpots(facing, count, level.cellSize)) {
          const x = spot.x * level.cellSize
          const z = spot.z * level.cellSize
          expect(x, `${count} facing ${facing.x},${facing.z} x`).toBeGreaterThan(footprint.min.x)
          expect(x).toBeLessThan(footprint.max.x)
          expect(z, `${count} facing ${facing.x},${facing.z} z`).toBeGreaterThan(footprint.min.z)
          expect(z).toBeLessThan(footprint.max.z)
        }
    }
  })

  it('hangs a single item as far past the front of the box as past the back', () => {
    for (const facing of faces) {
      const footprint = new THREE.Box3()
      for (const part of boxParts(facing))
        if (part.max.y > 0.2 && part.max.y < 1) footprint.union(part)
      const [spot] = chestSpots(facing, 1, level.cellSize)
      for (const id of payable) {
        const middle = bodyAt(id, spot, 0).getCenter(new THREE.Vector3())
        const box = footprint.getCenter(new THREE.Vector3())
        expect(middle.x, `${id} facing ${facing.x},${facing.z} x`).toBeCloseTo(box.x, 1)
        expect(middle.z, `${id} facing ${facing.x},${facing.z} z`).toBeCloseTo(box.z, 1)
      }
    }
  })

  it('holds a pair of salt licks within the width of the box, give or take a sliver', () => {
    for (const facing of faces) {
      const footprint = new THREE.Box3()
      for (const part of boxParts(facing))
        if (part.max.y > 0.2 && part.max.y < 1) footprint.union(part)
      for (const spot of chestSpots(facing, 2, level.cellSize))
        for (let age = 0; age < 8; age += 1 / 6) {
          const body = bodyAt('lick', spot, age)
          // Two licks are wider together than the box is, so a sliver of each may overhang an end.
          // Across the width is the axis the box is not facing along.
          const [lo, hi] = facing.x === 0 ? ['x', 'x'] : ['z', 'z']
          expect(body.min[lo as 'x' | 'z'], `facing ${facing.x},${facing.z}`).toBeGreaterThan(
            footprint.min[lo as 'x' | 'z'] - 0.1,
          )
          expect(body.max[hi as 'x' | 'z']).toBeLessThan(footprint.max[hi as 'x' | 'z'] + 0.1)
        }
    }
  })

  it('hovers what it paid above the open box, through every bob', () => {
    const parts = boxParts({ x: 0, z: 1 })
    const rim = Math.max(...parts.filter((p) => p.max.y < 1).map((p) => p.max.y))
    for (const id of payable) {
      const view = buildPickupView(ITEMS[id])
      const pickup = { def: ITEMS[id], x: 0, z: 0, taken: false, chest: room.id }
      for (let age = 0; age < 8; age += 1 / 30) {
        posePickup(view, pickup, level.cellSize, level.wallHeight, age, { x: 0, z: 0 })
        view.group.updateMatrixWorld(true)
        expect(new THREE.Box3().setFromObject(view.body).min.y, id).toBeGreaterThan(rim)
      }
    }
  })

  it('turns the box to the side the player stands on, from any side', () => {
    const chest = { x: 10, z: 10 }
    for (const facing of faces) {
      const player = { x: 10.5 + facing.x * 3, z: 10.5 + facing.z * 2.5 + facing.x * 0.7 }
      expect(chestFacing(chest, player)).toEqual(facing)
    }
  })

  it('turns the opened chest to the side the player stands on, and pays at the spots on it', () => {
    // Each side is written out by hand: the player's offset from the chest, and the way the box must face.
    const sides: [Spot, Spot][] = [
      [
        { x: 0, z: 1.5 },
        { x: 0, z: 1 },
      ],
      [
        { x: 0, z: -1.5 },
        { x: 0, z: -1 },
      ],
      [
        { x: 1.5, z: 0 },
        { x: 1, z: 0 },
      ],
      [
        { x: -1.5, z: 0 },
        { x: -1, z: 0 },
      ],
    ]
    for (const [offset, expected] of sides) {
      const world = floor(7)
      const target = world.level.plan!.rooms.find((r) => r.role === 'fight' && r.chest && r.reward)!
      openAll(doorsOf(world, target))
      standIn(world, target)
      tick(world, 3)
      world.player.x = target.chest!.x + 0.5 + offset.x
      world.player.z = target.chest!.z + 0.5 + offset.z
      empty(world, target.id)
      const event = tick(world, 3).find((e) => e.kind === 'chest')
      if (event?.kind !== 'chest') throw new Error('the room paid nothing')
      expect(event.facing).toEqual(expected)
      const spots = chestSpots(expected, event.items.length, world.level.cellSize)
      event.items.forEach((item, k) => {
        expect(item.x).toBeCloseTo(target.chest!.x + 0.5 + spots[k].x)
        expect(item.z).toBeCloseTo(target.chest!.z + 0.5 + spots[k].z)
      })
    }
  })
})

describe('a perk chest', () => {
  /** Clear the first room of seed 7 that pays a perk, with the player beside the chest. */
  function open(configure: (world: SimWorld) => void = () => {}) {
    const world = floor(7)
    const target = world.level.plan!.rooms.find(
      (r) => r.reward === 'perk' && r.chest && r.role === 'fight',
    )!
    configure(world)
    const before = world.pickups.filter((p) => p.def.id === 'perk').length
    openAll(doorsOf(world, target))
    standIn(world, target)
    tick(world, 3)
    world.player.x = target.chest!.x + 0.5
    world.player.z = target.chest!.z + 2.5
    empty(world, target.id)
    const events = tick(world, 3)
    return { world, target, events, before }
  }

  it('holds a perk item over the open box, like any other item a chest holds', () => {
    const { world, target, events } = open()
    const chest = events.find((e) => e.kind === 'chest')
    if (chest?.kind !== 'chest') throw new Error('the chest did not open')
    expect(chest.items.map((i) => i.def.id)).toEqual(['perk'])
    expect(world.pickups.filter((p) => p.def.id === 'perk' && p.chest === target.id)).toHaveLength(
      1,
    )
  })

  it('has nothing in the level that is a perk before the room is cleared', () => {
    expect(open().before).toBe(0)
  })

  it('gives no perk until the item is picked up, and the item waits however long that takes', () => {
    const { world, target } = open()
    const item = world.pickups.find((p) => p.def.id === 'perk')!
    for (let i = 0; i < 600; i++) advance(world, NONE)
    expect(item.taken).toBe(false)
    expect(world.arsenal.perks.size).toBe(0)
    // Out of the room and back again.
    const home = middleOf(world, world.level.plan!.rooms[world.level.plan!.start])
    world.player.x = home.x
    world.player.z = home.z
    for (let i = 0; i < 60; i++) advance(world, NONE)
    expect(item.taken).toBe(false)
    world.player.x = target.chest!.x + 0.5
    world.player.z = target.chest!.z + 0.5
    advance(world, NONE)
    expect(item.taken).toBe(true)
    expect(world.arsenal.perks.size).toBe(1)
  })

  it('pays an ordinary chest when every perk on offer is already held', () => {
    const { events } = open((world) => {
      for (const perk of PERKS) world.arsenal.perks.add(perk.id)
    })
    const chest = events.find((e) => e.kind === 'chest')
    if (chest?.kind !== 'chest') throw new Error('the chest did not open')
    expect(chest.items.some((i) => i.def.id === 'perk')).toBe(false)
  })
})

describe('a clutch', () => {
  it('hatches only for a player in its own room', () => {
    const world = floor(7)
    const rooms = world.rooms!
    const nest = spawnEnemy('clutch', 0, 0)
    const room = world.level.plan!.rooms.find((r) => r.role === 'fight')!
    const at = middleOf(world, room)
    nest.x = at.x
    nest.z = at.z
    const other = world.level.plan!.rooms.find((r) => r.id !== room.id)!

    rooms.here = room.id
    expect(hatchesHere(rooms)(nest)).toBe(true)
    rooms.here = other.id
    expect(hatchesHere(rooms)(nest)).toBe(false)
    rooms.here = -1
    expect(hatchesHere(rooms)(nest)).toBe(false)
  })
})

describe('a hit from outside the room', () => {
  /** A floor with a creature-holding room two doors from the start, and the room between. */
  function twoAway(): { world: SimWorld; far: RoomPlan; between: RoomPlan } {
    for (let seed = 1; seed < 200; seed++) {
      const world = floor(seed)
      const plan = world.level.plan!
      const start = plan.rooms.find((r) => r.role === 'start')!
      const next = (r: RoomPlan) =>
        r.doors.map((d) => (plan.doors[d].a === r.id ? plan.doors[d].b : plan.doors[d].a))
      for (const m of next(start)) {
        for (const f of next(plan.rooms[m])) {
          const far = plan.rooms[f]
          const direct = next(start).includes(f)
          if (
            f !== start.id &&
            !direct &&
            far.role === 'fight' &&
            occupants(world.rooms!, world.enemies, f).length > 0
          ) {
            return { world, far, between: plan.rooms[m] }
          }
        }
      }
    }
    throw new Error('no generated floor has a fight room two doors from the start')
  }

  const startOf = (world: SimWorld) => world.level.plan!.rooms.find((r) => r.role === 'start')!
  const target = (world: SimWorld, room: RoomPlan) =>
    occupants(world.rooms!, world.enemies, room.id).find((e) => !e.def.rooted)!
  const hurt = {
    bullet: (e: Enemy, w: SimWorld) => hitEnemy(e, 1, 0, w.player.x, w.player.z, w.rng),
    droplet: (e: Enemy, w: SimWorld) => brineEnemy(e, 1, w.player.x, w.player.z),
    block: (e: Enemy, w: SimWorld) => explode(WEAPONS.saltlick, w.level, e.x, e.z, [e], w.rng),
  }

  for (const [kind, hit] of Object.entries(hurt)) {
    it(`a ${kind} from the room next door starts the fight and locks both rooms`, () => {
      const { world, far, between } = twoAway()
      const rooms = world.rooms!
      standIn(world, between)
      openAll(doorsOf(world, between))
      openAll(doorsOf(world, far))
      dozing(world, far.id)
      const e = target(world, far)
      hit(e, world)
      tick(world, DT * 3)
      expect(rooms.state[far.id]).toBe('locked')
      expect(rooms.state[between.id]).toBe('locked')
      expect(rooms.group[far.id]).toBe(rooms.group[between.id])
      for (const o of occupants(rooms, world.enemies, far.id).filter((x) => !x.def.rooted)) {
        expect(hunting(o), `${o.def.id} in ${o.mind.state}`).toBe(true)
      }
    })
  }

  it('a hit from two rooms away locks the room between too, so no gate shuts the player in with nothing to kill', () => {
    const { world, far, between } = twoAway()
    const rooms = world.rooms!
    standIn(world, startOf(world))
    openAll(doorsOf(world, between))
    openAll(doorsOf(world, far))
    hitEnemy(target(world, far), 1, 0, world.player.x, world.player.z, world.rng)
    tick(world, DT * 3)
    expect(rooms.state[between.id]).toBe('locked')
    expect(rooms.state[far.id]).toBe('locked')
    expect(rooms.group[startOf(world).id]).toBe(rooms.group[far.id])
  })

  /** Put a creature of `far` just inside its door and the player facing it from `outside`'s side. */
  function faceAcross(world: SimWorld, far: RoomPlan, outside: RoomPlan): Enemy {
    const plan = world.level.plan!
    const spec = plan.doors.find(
      (d) => [d.a, d.b].includes(far.id) && [d.a, d.b].includes(outside.id),
    )!
    const at = (x: number, z: number) => world.rooms!.roomAt[z * world.level.width + x]
    const [dx, dz] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].find(([x, z]) => at(spec.x + x, spec.z + z) === far.id)!
    const e = target(world, far)
    e.x = spec.x + dx + 0.5
    e.z = spec.z + dz + 0.5
    world.player.x = spec.x - dx + 0.5
    world.player.z = spec.z - dz + 0.5
    world.player.yaw = Math.atan2(-dx, -dz)
    world.player.pitch = 0
    return e
  }

  it('a salt saw cut on a creature in a room not yet entered starts its fight, like any other hit', () => {
    const { world, far, between } = twoAway()
    faceAcross(world, far, between)
    openAll(doorsOf(world, between))
    openAll(doorsOf(world, far))
    const prey = target(world, far)
    const { player } = world
    // Doors open the grid's cells on a tick, and a cut needs a clear line through them.
    tick(world, DT)
    // Arm's length: the saw reaches one cell past the creature's own edge.
    player.x = prey.x - Math.sin(player.yaw) * -0.9
    player.z = prey.z - Math.cos(player.yaw) * -0.9
    const cuts = cut(
      WEAPONS.saltsaw,
      world.level,
      { x: player.x, z: player.z, yaw: player.yaw },
      world.enemies,
      world.rng,
    )
    expect(cuts.map((c) => c.enemy)).toContain(prey)
    tick(world, DT * 3)
    expect(world.rooms!.state[far.id]).toBe('locked')
  })

  it('a real droplet that lands ticks after it was thrown starts the fight in the headless tick', () => {
    const { world, far, between } = twoAway()
    faceAcross(world, far, between)
    openAll(doorsOf(world, between))
    openAll(doorsOf(world, far))
    world.arsenal.owned.add('icemelter')
    world.arsenal.ammo.brine = 100
    world.arsenal.current = 'icemelter'
    expect(shoot(world, { autoAim: true })).toBe(true)
    expect(world.rooms!.state[far.id]).toBe('waiting')
    for (let i = 0; i < 120 && world.rooms!.state[far.id] === 'waiting'; i++) advance(world, none)
    expect(world.rooms!.state[far.id]).toBe('locked')
  })

  it('a hit from a doorway between two cleared rooms locks both sides, so the outer gates drop and the count holds', () => {
    const { world, far, between } = twoAway()
    const rooms = world.rooms!
    const start = startOf(world)
    rooms.state[between.id] = 'cleared'
    const spec = world.level.plan!.doors.find(
      (d) => [d.a, d.b].includes(start.id) && [d.a, d.b].includes(between.id),
    )!
    openAll(doorsOf(world, start))
    openAll(doorsOf(world, between))
    openAll(doorsOf(world, far))
    world.player.x = spec.x + 0.5
    world.player.z = spec.z + 0.5
    hitEnemy(target(world, far), 1, 0, world.player.x, world.player.z, world.rng)
    tick(world, DT * 3)
    for (const r of [start.id, between.id, far.id]) expect(rooms.state[r]).toBe('locked')
    standIn(world, start)
    tick(world, 1)
    expect(rooms.fight).toBe(rooms.group[far.id])
    expect(creaturesLeft(rooms, world.enemies)).toBeGreaterThan(0)
    const shut = world.doors.filter((d) => d.gate)
    expect(shut.length).toBeGreaterThan(0)
  })

  it('does not follow a door that is shut, so a loop never wakes a room the shot did not cross', () => {
    const { world, far, between } = twoAway()
    const rooms = world.rooms!
    const start = startOf(world)
    const plan = world.level.plan!
    // Join the start straight to `far` through a door that stays shut.
    plan.doors.push({ ...plan.doors[0], a: start.id, b: far.id, x: -5, z: -5 })
    start.doors.push(plan.doors.length - 1)
    far.doors.push(plan.doors.length - 1)
    world.doors.push({
      ...world.doors[0],
      x: -5,
      z: -5,
      phase: 'closed',
      raise: false,
      gate: false,
    })
    standIn(world, start)
    openAll(doorsOf(world, between))
    openAll(doorsOf(world, far).filter((d) => d.x !== -5))
    hitEnemy(target(world, far), 1, 0, world.player.x, world.player.z, world.rng)
    tick(world, DT * 3)
    expect(rooms.state[between.id]).toBe('locked')
  })

  it('starts nothing when no open way leads to the hurt creature, and not later when a door opens', () => {
    const { world, between } = twoAway()
    const rooms = world.rooms!
    standIn(world, startOf(world))
    const e = target(world, between)
    hitEnemy(e, 1, 0, world.player.x, world.player.z, world.rng)
    tick(world, DT * 3)
    expect(rooms.state[between.id]).toBe('waiting')
    openAll(doorsOf(world, between))
    tick(world, DT * 3)
    expect(rooms.state[between.id], 'an old wound started the fight').toBe('waiting')
    hitEnemy(e, 1, 0, world.player.x, world.player.z, world.rng)
    tick(world, DT * 3)
    expect(rooms.state[between.id]).toBe('locked')
  })

  /** The player half a cell inside `room`, by its doorway to `other`. */
  function justInside(world: SimWorld, room: RoomPlan, other: RoomPlan): void {
    const spec = world.level.plan!.doors.find(
      (d) => [d.a, d.b].includes(room.id) && [d.a, d.b].includes(other.id),
    )!
    const at = (x: number, z: number) => world.rooms!.roomAt[z * world.level.width + x]
    const [dx, dz] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].find(([x, z]) => at(spec.x + x, spec.z + z) === room.id)!
    world.player.x = spec.x + 0.5 + dx * 0.6
    world.player.z = spec.z + 0.5 + dz * 0.6
  }

  it('a hit from just inside a doorway locks the room beyond it, when that door is open', () => {
    const { world, far, between } = twoAway()
    const start = startOf(world)
    openAll(doorsOf(world, between))
    justInside(world, between, start)
    hitEnemy(target(world, far), 1, 0, world.player.x, world.player.z, world.rng)
    tick(world, DT * 3)
    expect(world.rooms!.state[start.id]).toBe('locked')
  })

  it('a hit from beside a shut door leaves the room behind it alone', () => {
    const { world, far, between } = twoAway()
    const start = startOf(world)
    const toStart = world.level.plan!.doors.findIndex(
      (d) => [d.a, d.b].includes(start.id) && [d.a, d.b].includes(between.id),
    )
    openAll(doorsOf(world, between).filter((_, k) => between.doors[k] !== toStart))
    justInside(world, between, start)
    hitEnemy(target(world, far), 1, 0, world.player.x, world.player.z, world.rng)
    tick(world, DT * 3)
    expect(world.rooms!.state[far.id]).toBe('locked')
    expect(world.rooms!.state[start.id]).not.toBe('locked')
  })

  it('counts no creature the player cannot reach in a fight', () => {
    const { world, far } = twoAway()
    const rooms = world.rooms!
    const start = startOf(world)
    for (const r of [start, far]) {
      rooms.state[r.id] = 'locked'
      rooms.group[r.id] = 0
    }
    standIn(world, start)
    expect(occupants(rooms, world.enemies, far.id).length).toBeGreaterThan(0)
    expect(reachableAlive(world, 0)).toBe(0)
  })

  it('leaves a room alone that nothing has hurt', () => {
    const { world, far } = twoAway()
    standIn(world, startOf(world))
    tick(world, DT * 3)
    expect(world.rooms!.state[far.id]).toBe('waiting')
  })
})
