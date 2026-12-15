import { beforeAll, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { createArsenal } from './arsenal.ts'
import { WEAPONS } from './definitions.ts'
import { HUD_HEIGHT } from '../ui/hud.ts'

// The status bar is opaque, so a weapon posed below its top edge is a weapon
// the player cannot see in their own hands.

beforeAll(() => {
  // Only the crosshair paints a canvas here, and nothing reads it back.
  const ctx = { fillStyle: '', fillRect: () => {} }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) })
})

/** Screen rows from the top of the 320x200 picture to the weapon's highest point. */
function highestRow(scene: THREE.Scene, camera: THREE.Camera, crosshair: THREE.Object3D) {
  scene.updateMatrixWorld()
  camera.updateMatrixWorld()
  let row = Infinity
  scene.traverseVisible((object) => {
    if (!(object instanceof THREE.Mesh) || object === crosshair) return
    const position = object.geometry.attributes.position
    const point = new THREE.Vector3()
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(object.matrixWorld).project(camera)
      row = Math.min(row, ((1 - point.y) / 2) * 200)
    }
  })
  return row
}

describe('the weapon in hand', () => {
  it.each(Object.keys(WEAPONS))('shows the %s above the status bar', async (id) => {
    const { Viewmodel } = await import('./viewmodel.ts')
    const viewmodel = new Viewmodel()
    const arsenal = createArsenal()
    arsenal.current = id
    arsenal.ammo.licks = 1
    viewmodel.update(arsenal, 0, 0, false)

    const crosshair = (viewmodel as unknown as { crosshair: { mesh: THREE.Mesh } }).crosshair.mesh
    // Enough of it to know it by: posed against the bottom of the picture, as for
    // a see-through bar, little more than a tip would clear.
    expect(highestRow(viewmodel.scene, viewmodel.camera, crosshair)).toBeLessThan(
      200 - HUD_HEIGHT - 40,
    )
  })
})
