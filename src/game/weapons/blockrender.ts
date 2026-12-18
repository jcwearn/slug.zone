import * as THREE from 'three'
import type { Droplets, Point } from './droplets.ts'

/**
 * Salt blocks in flight, and the flash where one goes off.
 *
 * The flash is a small bright core inside a faint ball that swells to the size
 * it is given and fades. One solid ball reads at this resolution as a flat disc
 * pasted over the creatures it is killing.
 */

const BLOCK_SIZE = 0.34
/** Radians a second it tumbles. */
const TUMBLE = 9
const FLASHES = 4
/** Places kept for blocks waiting on the floor. */
const MINES = 9
const FLASH_SECONDS = 0.28
/** The core's share of the flash's radius. */
const CORE = 0.4
const SHELL_OPACITY = 0.3
const CORE_OPACITY = 0.95

export class BlockRenderer {
  readonly group = new THREE.Group()
  private readonly blocks: THREE.InstancedMesh
  private readonly dummy = new THREE.Object3D()
  private readonly flashes: {
    shell: THREE.Mesh
    core: THREE.Mesh
    age: number
    size: number
  }[]
  private next = 0
  private spin = 0

  constructor(count: number) {
    this.blocks = new THREE.InstancedMesh(
      new THREE.BoxGeometry(BLOCK_SIZE, BLOCK_SIZE, BLOCK_SIZE),
      new THREE.MeshBasicMaterial({ color: 0xf0c4b4 }),
      count + MINES,
    )
    this.blocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.blocks.frustumCulled = false
    this.group.add(this.blocks)

    const ball = new THREE.IcosahedronGeometry(1, 1)
    const glow = (color: number) => {
      const mesh = new THREE.Mesh(
        ball,
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        }),
      )
      mesh.visible = false
      this.group.add(mesh)
      return mesh
    }
    this.flashes = Array.from({ length: FLASHES }, () => ({
      shell: glow(0xffb884),
      core: glow(0xfff2dc),
      age: FLASH_SECONDS,
      size: 0,
    }))
  }

  /** `size` is the world radius the ball swells to. */
  explode(at: Point, size: number): void {
    const flash = this.flashes[this.next]
    this.next = (this.next + 1) % FLASHES
    flash.age = 0
    flash.size = size
    flash.shell.position.set(at.x, at.y, at.z)
    flash.core.position.set(at.x, at.y, at.z)
  }

  clear(): void {
    for (const flash of this.flashes) {
      flash.age = FLASH_SECONDS
      flash.shell.visible = false
      flash.core.visible = false
    }
  }

  update(blocks: Droplets, dt: number): void {
    this.spin += TUMBLE * dt
    blocks.items.forEach((block, i) => {
      if (block.active) {
        this.dummy.position.set(block.x, block.y, block.z)
        this.dummy.rotation.set(this.spin, this.spin * 0.6, 0)
        this.dummy.scale.setScalar(1)
      } else {
        this.dummy.position.set(0, 0, 0)
        this.dummy.scale.setScalar(0)
      }
      this.dummy.updateMatrix()
      this.blocks.setMatrixAt(i, this.dummy.matrix)
    })
    for (let i = 0; i < MINES; i++) {
      const mine = blocks.mines[i]
      // It throbs from the moment it lies, so a waiting block is not taken for a dropped one.
      const size = mine ? (mine.piece ? 0.75 : 1.5) * (1 + 0.14 * Math.sin(mine.age * 9)) : 0
      this.dummy.position.set(mine?.x ?? 0, 0.2, mine?.z ?? 0)
      this.dummy.rotation.set(0, 0.5, 0)
      this.dummy.scale.setScalar(size)
      this.dummy.updateMatrix()
      this.blocks.setMatrixAt(blocks.items.length + i, this.dummy.matrix)
    }
    this.blocks.instanceMatrix.needsUpdate = true

    for (const flash of this.flashes) {
      flash.age += dt
      const live = flash.age < FLASH_SECONDS
      flash.shell.visible = live
      flash.core.visible = live
      if (!live) continue
      const t = flash.age / FLASH_SECONDS
      // Out fast and then easing, as a blast does.
      const size = flash.size * (0.35 + 0.65 * Math.sqrt(t))
      flash.shell.scale.setScalar(size)
      flash.core.scale.setScalar(size * CORE)
      ;(flash.shell.material as THREE.MeshBasicMaterial).opacity = SHELL_OPACITY * (1 - t)
      ;(flash.core.material as THREE.MeshBasicMaterial).opacity = CORE_OPACITY * (1 - t)
    }
  }
}
