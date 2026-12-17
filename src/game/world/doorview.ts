import * as THREE from 'three'
import { SECRET, texture } from '../engine/textures.ts'
import { GATE, LEAF } from '../engine/collision.ts'
import type { Door } from './doors.ts'
import type { Level } from './level.ts'
import { lightMaterial } from './lighting.ts'
import { textureFor } from './themes.ts'

/**
 * The moving half of a door: one box per leaf, lifted out of the doorway.
 *
 * Separate meshes rather than faces in `geometry.ts`'s merged batches, because
 * a merged face cannot move. A floor has a dozen leaves or so, so nothing here is worth
 * culling or instancing.
 *
 * Leaves rise into the ceiling, Doom-style, rather than sliding sideways: a
 * leaf sliding aside would stand in a walkable cell as an unexplained block.
 */

/**
 * Extra travel past the ceiling.
 *
 * At exactly `wallHeight` the leaf's underside is coplanar with the ceiling
 * quads and z-fights with them, which flickers in the one spot the player is
 * looking at while walking through.
 */
const CLEARANCE = 0.06

/** Bars across a gateway, and how wide each is as a fraction of a cell. */
const BARS = 7
const BAR_WIDTH = 0.07
const IRON = 0x4a4f57

export class DoorViews {
  readonly group = new THREE.Group()
  private readonly meshes: THREE.Mesh[] = []
  /** The iron bars of a room's gate, for the doors of a generated floor; null on the rest. */
  private readonly bars: (THREE.Group | null)[] = []
  private iron: THREE.Material | null = null
  private readonly barGeometry: THREE.BufferGeometry[] = []
  private readonly geometry: THREE.BoxGeometry
  private readonly materials = new Map<string, THREE.Material>()

  constructor(doors: Door[], level: Level) {
    const s = level.cellSize
    // Y is the room's height directly, NOT scaled by cellSize -- the leaf has
    // to exactly fill a doorway that geometry.ts built from 0 to wallHeight.
    this.geometry = new THREE.BoxGeometry(s, level.wallHeight, s)

    for (const door of doors) {
      const mesh = new THREE.Mesh(this.geometry, this.materialFor(door, level.id))
      mesh.position.set((door.x + 0.5) * s, level.wallHeight / 2, (door.z + 0.5) * s)
      this.group.add(mesh)
      this.meshes.push(mesh)
      this.bars.push(level.plan && !door.seal && !door.secret ? this.gateFor(door, level) : null)
    }
  }

  /** A gateway of iron bars standing where the leaf does, hidden until a gate drops. */
  private gateFor(door: Door, level: Level): THREE.Group {
    const s = level.cellSize
    const h = level.wallHeight
    const iron = (this.iron ??= lightMaterial(
      new THREE.MeshLambertMaterial({ color: IRON }),
      'body',
    ))
    const bar = new THREE.BoxGeometry(BAR_WIDTH * s, h, BAR_WIDTH * s)
    const rail = new THREE.BoxGeometry(s, 0.14, 0.12 * s)
    this.barGeometry.push(bar, rail)
    const g = new THREE.Group()
    for (let i = 0; i < BARS; i++) {
      const b = new THREE.Mesh(bar, iron)
      b.position.set(((i + 0.5) / BARS - 0.5) * s, 0, 0)
      g.add(b)
    }
    for (const y of [-0.3, 0.3]) {
      const r = new THREE.Mesh(rail, iron)
      r.position.y = y * h
      g.add(r)
    }
    // A door in a wall that runs along z is crossed along x, so the bars turn to span z.
    const floor = (x: number, z: number) => level.cells[z * level.width + x]?.floor === true
    g.rotation.y = floor(door.x, door.z - 1) || floor(door.x, door.z + 1) ? 0 : Math.PI / 2
    g.position.set((door.x + 0.5) * s, h / 2, (door.z + 0.5) * s)
    g.visible = false
    this.group.add(g)
    return g
  }

  private materialFor(door: Door, levelId: string): THREE.Material {
    const themed = textureFor(levelId, 'wall', door.texture)
    const key = door.secret ? SECRET + themed : themed
    const cacheKey = key

    let material = this.materials.get(cacheKey)
    if (!material) {
      material = lightMaterial(
        new THREE.MeshLambertMaterial({
          map: texture(key),
          color: 0xffffff,
        }),
        'surface',
      )
      this.materials.set(cacheKey, material)
    }
    return material
  }

  /** Lift every leaf to match its openness. */
  sync(doors: Door[], level: Level): void {
    const h = level.wallHeight
    for (let i = 0; i < doors.length; i++) {
      const door = doors[i]
      const lift = door.openness * (h + CLEARANCE)
      this.meshes[i].position.y = h / 2 + lift
      const bars = this.bars[i]
      const hall = level.cells[door.z * level.width + door.x].hall
      if (hall) {
        // A hallway: the door is a thin leaf at the far end and the bars stand at the near one.
        const s = level.cellSize
        const turn = hall.dx !== 0 ? Math.PI / 2 : 0
        const mesh = this.meshes[i]
        mesh.scale.z = LEAF
        mesh.rotation.y = turn
        mesh.position.x = (door.x + 0.5 + hall.dx * (0.5 - LEAF / 2)) * s
        mesh.position.z = (door.z + 0.5 + hall.dz * (0.5 - LEAF / 2)) * s
        if (bars) {
          bars.rotation.y = turn
          bars.position.x = (door.x + 0.5 - hall.dx * (0.5 - GATE / 2)) * s
          bars.position.z = (door.z + 0.5 - hall.dz * (0.5 - GATE / 2)) * s
          bars.position.y = h / 2 + (1 - door.bars) * (h + CLEARANCE)
          bars.visible = door.bars > 0
        }
      }
    }
  }

  dispose(): void {
    this.geometry.dispose()
    for (const g of this.barGeometry) g.dispose()
    this.iron?.dispose()
    for (const material of this.materials.values()) material.dispose()
    this.materials.clear()
  }
}
