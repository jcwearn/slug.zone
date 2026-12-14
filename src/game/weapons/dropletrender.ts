import * as THREE from 'three'
import type { Droplets } from './droplets.ts'

/** Brine droplets as one InstancedMesh, the same pooling as the acid globs. */
export class DropletRenderer {
  readonly mesh: THREE.InstancedMesh
  private readonly dummy = new THREE.Object3D()

  constructor(count: number) {
    const geo = new THREE.OctahedronGeometry(1, 0)
    const mat = new THREE.MeshBasicMaterial({ color: 0xa8f4ea, fog: false })
    this.mesh = new THREE.InstancedMesh(geo, mat, count)
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.frustumCulled = false
  }

  sync(droplets: Droplets): void {
    droplets.items.forEach((droplet, i) => {
      if (droplet.active) {
        this.dummy.position.set(droplet.x, droplet.y, droplet.z)
        // Drawn out along its flight, so a stream reads as liquid rather than
        // as a string of beads.
        this.dummy.scale.set(0.035, 0.035, 0.13)
        this.dummy.lookAt(droplet.x + droplet.vx, droplet.y + droplet.vy, droplet.z + droplet.vz)
      } else {
        this.dummy.scale.setScalar(0)
        this.dummy.position.set(0, 0, 0)
      }
      this.dummy.updateMatrix()
      this.mesh.setMatrixAt(i, this.dummy.matrix)
    })
    this.mesh.instanceMatrix.needsUpdate = true
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.mesh.dispose()
  }
}
