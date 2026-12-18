import * as THREE from 'three'
import { hasLineOfSight, moveWithCollision } from '../engine/collision.ts'
import { targetable, type Enemy } from '../enemies/enemy.ts'
import type { Level } from '../world/level.ts'

/**
 * Salt on the floor, which no slug will cross: what the Sprinkler's Salt line
 * perk pours where its stream meets the ground. A creature that comes to it is
 * turned back at its edge. A charge, and anything as wide as the Matriarch,
 * breaks through and scatters it.
 *
 * Grid units, like creatures. Pure of drawing.
 */

/** Cells from the middle of a patch to its edge. */
export const PATCH_RADIUS = 0.4
/** Salt this close to an old patch freshens it instead of making another. */
const MERGE = 0.3
export const MAX_PATCHES = 48
/** How fast a creature standing in it is put out, cells a second. */
const TURN_BACK = 6
/** A body this wide or wider breaks a line. */
const BREAKS = 0.6

export interface Patch {
  x: number
  z: number
  life: number
}

export class SaltLines {
  readonly items: Patch[] = []

  add(x: number, z: number, seconds: number): void {
    const near = this.items.find((p) => Math.hypot(p.x - x, p.z - z) < MERGE)
    if (near) {
      near.life = seconds
      return
    }
    if (this.items.length >= MAX_PATCHES) this.items.shift()
    this.items.push({ x, z, life: seconds })
  }

  /** Dry them a tick and turn back whoever has walked onto one. Returns those turned. */
  step(level: Level, dt: number, enemies: Enemy[]): Enemy[] {
    for (const patch of this.items) patch.life -= dt
    this.drop((p) => p.life <= 0)
    const turned: Enemy[] = []
    if (this.items.length === 0) return turned
    for (const enemy of targetable(enemies)) {
      if (enemy.def.rooted) continue
      const reach = PATCH_RADIUS + enemy.def.radius * 0.6
      const on = (p: Patch) =>
        Math.hypot(p.x - enemy.x, p.z - enemy.z) < reach &&
        hasLineOfSight(level, p.x, p.z, enemy.x, enemy.z)
      if (!this.items.some(on)) continue
      if (enemy.mind.state === 'charge' || enemy.def.radius >= BREAKS) {
        this.drop(on)
        continue
      }
      for (const patch of this.items) {
        if (!on(patch)) continue
        const dx = enemy.x - patch.x
        const dz = enemy.z - patch.z
        const away = Math.hypot(dx, dz) || 1
        const push = Math.min(reach - away, TURN_BACK * dt)
        const moved = moveWithCollision(
          level,
          enemy.x,
          enemy.z,
          (dx / away) * push,
          (dz / away) * push,
          enemy.def.radius,
        )
        enemy.x = moved.x
        enemy.z = moved.z
      }
      turned.push(enemy)
    }
    return turned
  }

  private drop(gone: (p: Patch) => boolean): void {
    for (let i = this.items.length - 1; i >= 0; i--)
      if (gone(this.items[i])) this.items.splice(i, 1)
  }

  clear(): void {
    this.items.length = 0
  }
}

/** Grains drawn to a patch. */
const GRAINS = 14

/** Loose white grains on the floor, thinning as a patch wears out. */
export class SaltLineViews {
  readonly mesh: THREE.InstancedMesh
  private readonly dummy = new THREE.Object3D()

  constructor() {
    this.mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 0.35, 1),
      new THREE.MeshBasicMaterial({ color: 0xf4efe2 }),
      MAX_PATCHES * GRAINS,
    )
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.frustumCulled = false
  }

  sync(lines: SaltLines, s: number): void {
    let n = 0
    for (let i = 0; i < MAX_PATCHES; i++) {
      const patch = lines.items[i]
      for (let g = 0; g < GRAINS; g++) {
        // Fixed by the patch's own spot, so a line does not crawl as others are added.
        const seed = patch ? Math.sin(patch.x * 91.7 + patch.z * 47.3 + g * 12.9) * 43758.5 : 0
        const a = (seed - Math.floor(seed)) * Math.PI * 2
        const r = PATCH_RADIUS * Math.sqrt((g + 0.5) / GRAINS) * s
        const left = patch ? Math.min(1, patch.life / 1.5) : 0
        this.dummy.position.set(
          (patch?.x ?? 0) * s + Math.cos(a + g) * r,
          0.04,
          (patch?.z ?? 0) * s + Math.sin(a + g) * r,
        )
        this.dummy.rotation.y = a
        this.dummy.scale.setScalar(
          patch && g / GRAINS < left ? 0.16 + 0.14 * ((g * 7) % 5) * 0.25 : 0,
        )
        this.dummy.updateMatrix()
        this.mesh.setMatrixAt(n++, this.dummy.matrix)
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true
  }
}
