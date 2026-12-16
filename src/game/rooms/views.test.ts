import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { parseLevel } from '../world/level.ts'
import { generateLevelOne } from './generate.ts'
import { createRooms, WAVE_DISTANCE } from './rooms.ts'
import { ChestViews, DrainViews, LAMP_PULSE, LID_SECONDS } from './views.ts'

function disposals(group: THREE.Object3D) {
  const freed: THREE.BufferGeometry[] = []
  const all: THREE.BufferGeometry[] = []
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    all.push(o.geometry)
    o.geometry.addEventListener('dispose', () => freed.push(o.geometry))
  })
  return { all, freed }
}

describe('an ammo crate', () => {
  const level = parseLevel(generateLevelOne(7).source)
  const room = level.plan!.rooms.find((r) => r.chest)!

  it('frees everything it built with the level, glow and lamp included', () => {
    const chests = new ChestViews(level)
    chests.open(room.id, { x: 0, z: 1 })
    const { all, freed } = disposals(chests.group)
    const lights: THREE.Material[] = []
    chests.group.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial)
        lights.push(o.material)
    })
    let lightsFreed = 0
    for (const m of lights) m.addEventListener('dispose', () => lightsFreed++)
    chests.dispose()
    expect(lights.length, 'a lamp and a glow for each crate').toBeGreaterThan(0)
    expect(lightsFreed).toBe(lights.length)
    expect(freed.length).toBe(all.length)
  })

  /** The colour of the lamp of the crate in `room` after setting it for this moment. */
  function lampAt(state: 'waiting' | 'cleared', clock: number): THREE.Color {
    const rooms = createRooms(level)!
    rooms.state[room.id] = state
    const chests = new ChestViews(level)
    chests.sync(rooms, clock)
    let colour: THREE.Color | null = null
    chests.groupOf(room.id)!.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial && o.visible)
        if (o.geometry instanceof THREE.SphereGeometry) colour = o.material.color.clone()
    })
    if (!colour) throw new Error('no lamp is lit')
    return colour
  }

  it('has a red lamp while its room is held and a green one that pulses once it is clear', () => {
    const held = lampAt('waiting', 0)
    expect(held.r).toBeGreaterThan(held.g * 3)
    const dim = lampAt('cleared', 0)
    const bright = lampAt('cleared', LAMP_PULSE / 4)
    for (const lit of [dim, bright]) expect(lit.g).toBeGreaterThan(lit.r * 3)
    expect(bright.g, 'the green does not pulse').toBeGreaterThan(dim.g * 1.2)
  })

  it('puts its lamp out once it is open, and swings the lid back in 0.4 seconds', () => {
    const rooms = createRooms(level)!
    rooms.state[room.id] = 'cleared'
    const chests = new ChestViews(level)
    chests.open(room.id, { x: 0, z: 1 }, 10)
    const lid = (clock: number) => {
      chests.sync(rooms, clock)
      let angle = 0
      let lamp = false
      chests.groupOf(room.id)!.traverse((o) => {
        if (o instanceof THREE.Mesh && o.geometry instanceof THREE.SphereGeometry) lamp = o.visible
        if (o instanceof THREE.Group && o !== chests.groupOf(room.id)) angle = o.rotation.x || angle
      })
      return { angle, lamp }
    }
    expect(lid(10).angle).toBe(0)
    expect(Math.abs(lid(10 + LID_SECONDS / 2).angle)).toBeGreaterThan(0.5)
    const done = Math.abs(lid(10 + LID_SECONDS).angle)
    expect(Math.abs(lid(11).angle)).toBeCloseTo(done)
    expect(done).toBeGreaterThan(1.8)
    expect(lid(11).lamp).toBe(false)
  })
})

describe('a boiling drain', () => {
  const seed = Array.from({ length: 40 }, (_, i) => i + 1).find((n) =>
    parseLevel(generateLevelOne(n).source).plan!.rooms.some((r) => r.drains.length > 0),
  )!
  const level = parseLevel(generateLevelOne(seed).source)
  const room = level.plan!.rooms.find((r) => r.drains.length > 0)!

  // The picture is 200 rows for a 75 degree vertical view, so a body d across
  // at distance z covers d / z * 100 / tan(37.5 degrees) rows.
  const rows = (width: number, distance: number) =>
    ((width / distance) * 100) / Math.tan((37.5 * Math.PI) / 180)

  it('shows bubbles of at least four rows from where a wave is made to climb out', () => {
    const rooms = createRooms(level)!
    rooms.due[room.id] = 1
    rooms.bubbling[room.id] = [...room.drains]
    const drains = new DrainViews(level)
    let smallest = Infinity
    for (let clock = 0; clock < 1; clock += 0.05) {
      drains.sync(rooms, clock)
      drains.group.traverse((o) => {
        if (o instanceof THREE.Mesh && o.visible && o.geometry instanceof THREE.SphereGeometry)
          smallest = Math.min(smallest, o.scale.x * o.geometry.parameters.radius * 2)
      })
    }
    expect(rows(smallest, WAVE_DISTANCE * level.cellSize)).toBeGreaterThanOrEqual(4)
  })

  it('shows nothing until a drain is due', () => {
    const rooms = createRooms(level)!
    const drains = new DrainViews(level)
    drains.sync(rooms, 0.3)
    const shown: THREE.Object3D[] = []
    drains.group.traverse((o) => o instanceof THREE.Mesh && o.visible && shown.push(o))
    expect(shown).toEqual([])
  })
})
