import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { Globs } from './projectiles.ts'
import { GlobRenderer } from './globrender.ts'

// Intent (the task's goal, item 4): a glob is a shaded drop with a short trail.

function scaleOf(mesh: THREE.InstancedMesh, i: number): number {
  const m = new THREE.Matrix4()
  mesh.getMatrixAt(i, m)
  return new THREE.Vector3().setFromMatrixScale(m).x
}

describe('glob renderer', () => {
  const globs = new Globs()
  const glob = globs.spawn(2, 2, 1, 8, 2, 1, 6, 5)!
  glob.age = 0.4
  const renderer = new GlobRenderer(globs.items.length)
  renderer.sync(globs, 2)
  const n = globs.items.length
  const index = globs.items.indexOf(glob)

  it('shades the drop in five flat greens, not one', () => {
    const colours = renderer.mesh.geometry.getAttribute('color')
    const seen = new Set<string>()
    for (let v = 0; v < colours.count; v++)
      seen.add([colours.getX(v), colours.getY(v), colours.getZ(v)].map((c) => c.toFixed(3)).join())
    expect(seen.size).toBe(5)
  })

  it('strings three smaller drops behind it, each smaller than the one before', () => {
    const sizes = [0, 1, 2, 3].map((k) => scaleOf(renderer.mesh, n * k + index))
    expect(sizes[1]).toBeLessThan(sizes[0])
    expect(sizes[2]).toBeLessThan(sizes[1])
    expect(sizes[3]).toBeLessThan(sizes[2])
    expect(sizes[3]).toBeGreaterThan(0)
    const head = new THREE.Matrix4()
    const tail = new THREE.Matrix4()
    renderer.mesh.getMatrixAt(index, head)
    renderer.mesh.getMatrixAt(n + index, tail)
    // The glob flies towards +x, so its trail lies at smaller x.
    expect(tail.elements[12]).toBeLessThan(head.elements[12])
  })

  it('draws nothing for a glob that is not flying', () => {
    const idle = (index + 1) % n
    expect([0, 1, 2, 3].map((k) => scaleOf(renderer.mesh, n * k + idle))).toEqual([0, 0, 0, 0])
  })
})
