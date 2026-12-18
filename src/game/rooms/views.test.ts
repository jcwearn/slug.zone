import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { parseLevel } from '../world/level.ts'
import { generateLevel } from './generate.ts'
import { createRooms, WAVE_DISTANCE } from './rooms.ts'
import type { Spot } from '../world/types.ts'
import { CRATE_BOX, ChestViews, DrainViews, LAMP_PULSE, LID_SECONDS } from './views.ts'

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
  const level = parseLevel(generateLevel(0, 7).source)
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

  /**
   * The crate of `room` opened from `side` with its lid all the way back, and, around the chest's
   * middle in world units: where its plate faces, its turn, points through the whole lid, and the
   * bounds of each visible part standing on the box, which is everything but the box and grate.
   */
  function opened(side: Spot | null) {
    const rooms = createRooms(level)!
    rooms.state[room.id] = 'cleared'
    const chests = new ChestViews(level)
    const crate = chests.groupOf(room.id)!
    const turn = crate.rotation.y
    if (side) chests.open(room.id, side, 0)
    chests.sync(rooms, LID_SECONDS)
    crate.updateMatrixWorld(true)
    const middle = new THREE.Vector3(crate.position.x, 0, crate.position.z)
    let plate = new THREE.Vector3()
    const lid: THREE.Vector3[] = []
    const parts: THREE.Box3[] = []
    const [w, , d] = CRATE_BOX
    crate.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !o.visible) return
      const g = o.geometry
      if (o.parent !== crate) {
        // The lid leans, so its bounds would claim empty corners: fill it with points instead.
        g.computeBoundingBox()
        const { min, max } = g.boundingBox!
        const n = 12
        for (let i = 0; i <= n; i++)
          for (let j = 0; j <= n; j++)
            for (let k = 0; k <= n; k++)
              lid.push(
                new THREE.Vector3(
                  min.x + ((max.x - min.x) * i) / n,
                  min.y + ((max.y - min.y) * j) / n,
                  min.z + ((max.z - min.z) * k) / n,
                )
                  .applyMatrix4(o.matrixWorld)
                  .sub(middle),
              )
        return
      }
      if (o.name === 'plate') plate = o.getWorldPosition(new THREE.Vector3()).sub(middle)
      const body =
        g instanceof THREE.CylinderGeometry ||
        (g instanceof THREE.BoxGeometry && g.parameters.width === w && g.parameters.depth === d)
      if (!body) parts.push(new THREE.Box3().setFromObject(o).translate(middle.clone().negate()))
    })
    return { turn, now: crate.rotation.y, plate, lid, parts }
  }

  /** The plate's side of the box and the other, as unit steps along an axis. */
  function sides(): Spot[] {
    const { plate } = opened(null)
    const front =
      Math.abs(plate.x) > Math.abs(plate.z)
        ? { x: Math.sign(plate.x), z: 0 }
        : { x: 0, z: Math.sign(plate.z) }
    return [front, { x: 0 - front.x, z: 0 - front.z }]
  }

  // Asked for: a crate that turned to face the player as it opened was jarring to watch, so it opens
  // instead from whichever of its two long sides the player is on.
  it('opens towards the side the player is on, front or back, without turning', () => {
    for (const side of sides()) {
      const { turn, now, lid } = opened(side)
      expect(now, `opened from ${side.x},${side.z}`).toBe(turn)
      const nearest = Math.max(...lid.map((p) => p.x * side.x + p.z * side.z))
      expect(nearest, `the lid lies back away from ${side.x},${side.z}`).toBeLessThan(0)
    }
  })

  it('lays its lid back clear of the lamp, latches and handles, opened from either side', () => {
    for (const side of sides()) {
      const { lid, parts } = opened(side)
      expect(parts.length).toBeGreaterThan(0)
      for (const part of parts)
        expect(
          lid.filter((p) => part.containsPoint(p)).length,
          `opened from ${side.x},${side.z}`,
        ).toBe(0)
    }
  })
})

describe('a boiling drain', () => {
  const seed = Array.from({ length: 40 }, (_, i) => i + 1).find((n) =>
    parseLevel(generateLevel(0, n).source).plan!.rooms.some((r) => r.drains.length > 0),
  )!
  const level = parseLevel(generateLevel(0, seed).source)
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
