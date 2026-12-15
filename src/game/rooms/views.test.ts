import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { parseLevel } from '../world/level.ts'
import { generateLevelOne } from './generate.ts'
import { createRooms, WAVE_DISTANCE } from './rooms.ts'
import { BUBBLE_RADIUS, BUBBLE_SMALLEST, ChestViews, DrainViews } from './views.ts'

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

describe('a strongbox', () => {
  const level = parseLevel(generateLevelOne(7).source)
  const room = level.plan!.rooms.find((r) => r.chest)!

  it('frees the closed box when the lid comes up, and the open one with the level', () => {
    const chests = new ChestViews(level)
    const closed = disposals(chests.group)
    chests.open(room.id)
    expect(closed.freed.length, 'closed box left behind').toBeGreaterThan(0)

    const opened = disposals(chests.group)
    const glows: THREE.Material[] = []
    chests.group.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial)
        glows.push(o.material)
    })
    let glowFreed = 0
    for (const g of glows) g.addEventListener('dispose', () => glowFreed++)
    chests.dispose()
    expect(glowFreed, 'glow material left behind').toBe(glows.length)
    expect(glows.length).toBeGreaterThan(0)
    expect(opened.freed.length).toBeGreaterThan(0)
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
          smallest = Math.min(smallest, o.scale.x * BUBBLE_RADIUS * 2)
      })
    }
    expect(smallest).toBeCloseTo(BUBBLE_SMALLEST * BUBBLE_RADIUS * 2, 1)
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
