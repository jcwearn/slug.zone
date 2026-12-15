import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { parseLevel } from '../world/level.ts'
import { generateLevelOne } from './generate.ts'
import { ChestViews } from './views.ts'

/** A review found opened chests leaving graphics memory behind on a floor rebuilt every run. */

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
