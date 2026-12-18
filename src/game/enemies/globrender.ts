import * as THREE from 'three'
import type { Globs } from './projectiles.ts'

/** Five flat greens, darkest underneath and a pale glint where the sky would catch it. */
const TONES = [0x2a6808, 0x3d8c0a, 0x54e508, 0x8af23a, 0xeaffc0].map((h) => new THREE.Color(h))
/** Drops strung out behind a glob, each smaller than the last. */
const TRAIL = 3

/** A drop shaded by which way each facet looks: lit from above and a little to one side. */
function blob(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 2)
  const p = geometry.getAttribute('position')
  const colours = new Float32Array(p.count * 3)
  for (let f = 0; f < p.count; f += 3) {
    const x = (p.getX(f) + p.getX(f + 1) + p.getX(f + 2)) / 3
    const y = (p.getY(f) + p.getY(f + 1) + p.getY(f + 2)) / 3
    const lit = y * 0.8 - x * 0.35
    const tone = lit > 0.72 ? 4 : lit > 0.35 ? 3 : lit > -0.15 ? 2 : lit > -0.5 ? 1 : 0
    for (let v = 0; v < 3; v++) TONES[tone].toArray(colours, (f + v) * 3)
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  return geometry
}

/**
 * Acid globs as one InstancedMesh, same reasoning as the salt tracers: a pool
 * of transforms rather than a stream of short-lived meshes.
 *
 * MeshBasicMaterial with `fog: false`, so a glob keeps its brightness at the
 * far end of a corridor. It is a warning, and a warning that fades into the
 * fog at exactly the distance you most need to see it is no use.
 */
export class GlobRenderer {
  readonly mesh: THREE.InstancedMesh
  private readonly dummy = new THREE.Object3D()

  /** Where the picture is taken from, set each frame. */
  readonly eye = new THREE.Vector3()

  constructor(count: number) {
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })
    this.mesh = new THREE.InstancedMesh(blob(), mat, count * (1 + TRAIL))
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.frustumCulled = false
  }

  sync(globs: Globs, cellSize: number): void {
    globs.items.forEach((glob, i) => {
      if (glob.active) {
        this.dummy.position.set(glob.x * cellSize, glob.worldY, glob.z * cellSize)
        // Wobble as it flies, so it reads as a thrown blob of something wet
        // rather than a bullet.
        const wobble = 1 + Math.sin(glob.age * 22) * 0.18
        this.dummy.scale.set(
          glob.radius * cellSize * wobble,
          glob.radius * cellSize * (2 - wobble),
          glob.radius * cellSize * wobble,
        )
        // Turned to face the eye, so the light stays on top however it flies.
        this.dummy.rotation.set(
          0,
          Math.atan2(this.eye.x - glob.x * cellSize, this.eye.z - glob.z * cellSize),
          0,
        )
      } else {
        this.dummy.scale.setScalar(0)
        this.dummy.position.set(0, 0, 0)
        this.dummy.rotation.set(0, 0, 0)
      }
      this.dummy.updateMatrix()
      this.mesh.setMatrixAt(i, this.dummy.matrix)
      for (let k = 1; k <= TRAIL; k++) {
        const back = 0.05 * k
        if (glob.active && glob.age > back) {
          this.dummy.position.set(
            (glob.x - glob.vx * back) * cellSize,
            glob.worldY + 0.02 * k * k,
            (glob.z - glob.vz * back) * cellSize,
          )
          this.dummy.scale.setScalar(glob.radius * cellSize * (0.62 - k * 0.14))
        } else this.dummy.scale.setScalar(0)
        this.dummy.updateMatrix()
        this.mesh.setMatrixAt(globs.items.length * k + i, this.dummy.matrix)
      }
    })
    this.mesh.instanceMatrix.needsUpdate = true
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.mesh.dispose()
  }
}
