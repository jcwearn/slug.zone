import * as THREE from 'three'
import { skinTexture } from '../engine/textures.ts'
import { canvasQuad } from '../ui/canvas.ts'
import { plate, PLATES, PLATE_HEIGHT, type PlateStyle } from '../ui/paint.ts'
import { lightMaterial } from '../world/lighting.ts'
import type { Door } from '../world/doors.ts'
import type { Level } from '../world/level.ts'
import type { Reward } from '../world/types.ts'
import type { Rooms } from './rooms.ts'

/**
 * What a generated floor adds to the picture: a strongbox on a drain grate in
 * every room that pays, and a plate on both faces of a door naming what the
 * room beyond it holds. Picture only; the state is `rooms.ts`'s.
 */

const NAMES: Record<Reward, string> = {
  weapon: 'WEAPON',
  ammo: 'AMMO',
  health: 'HEALTH',
  armour: 'ARMOUR',
}
const STYLES: Record<Reward, PlateStyle> = {
  weapon: PLATES.gold,
  ammo: PLATES.salt,
  health: PLATES.red,
  armour: PLATES.green,
}
/** The glow that comes up out of an opened chest. */
const GLOW = 0xf8c860

const materials = new Map<string, THREE.Material>()
function skin(key: string, lit = 0.3): THREE.Material {
  const id = `${key}:${lit}`
  let material = materials.get(id)
  if (!material) {
    const map = skinTexture(key)
    material = lightMaterial(
      new THREE.MeshLambertMaterial({
        map,
        emissiveMap: map,
        emissive: new THREE.Color(0xffffff).multiplyScalar(lit),
        side: THREE.DoubleSide,
      }),
      'body',
    )
    materials.set(id, material)
  }
  return material
}

function box(
  g: THREE.Object3D,
  size: [number, number, number],
  key: string,
  at: [number, number, number],
  lit?: number,
): void {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), skin(key, lit))
  mesh.position.set(...at)
  g.add(mesh)
}

/** A chained strongbox on the grate it was winched up through. */
function strongbox(open: boolean): THREE.Group {
  const g = new THREE.Group()
  const grate = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.08, 14), skin('holes'))
  grate.position.y = 0.04
  g.add(grate)
  box(g, [1.7, 0.75, 1.0], 'metal', [0, 0.47, 0], 0.45)
  for (const x of [-0.62, 0, 0.62]) box(g, [0.14, 0.8, 1.06], 'iron', [x, 0.47, 0])

  const lid = new THREE.Group()
  lid.position.set(0, 0.86, -0.5)
  g.add(lid)
  const top = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.5, 1.7, 10, 1, false, 0, Math.PI),
    skin('metal'),
  )
  top.rotation.z = Math.PI / 2
  top.scale.set(0.55, 1, 1)
  top.position.set(0, 0, 0.5)
  lid.add(top)
  for (const x of [-0.62, 0, 0.62]) {
    const strap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.53, 0.53, 0.14, 10, 1, false, 0, Math.PI),
      skin('iron'),
    )
    strap.rotation.z = Math.PI / 2
    strap.scale.set(0.57, 1, 1)
    strap.position.set(x, 0, 0.5)
    lid.add(strap)
  }

  if (open) {
    lid.rotation.x = -1.75
    const light = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 0.8),
      new THREE.MeshBasicMaterial({ color: GLOW, side: THREE.DoubleSide, fog: false }),
    )
    light.rotation.x = -Math.PI / 2
    light.position.y = 0.87
    g.add(light)
  } else {
    box(g, [0.3, 0.34, 0.1], 'brass', [0, 0.72, 0.56])
    // A chain over the front, one link to a side at each step down.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 9; i++) {
        const link = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.035, 5, 8), skin('chrome'))
        link.position.set(side * (0.34 + i * 0.1), 0.98 - i * 0.1, 0.62)
        link.rotation.y = i % 2 ? Math.PI / 2 : 0
        g.add(link)
      }
    }
  }
  return g
}

export class ChestViews {
  readonly group = new THREE.Group()
  private readonly shut = new Map<number, THREE.Group>()
  private readonly opened = new Map<number, THREE.Group>()

  constructor(level: Level) {
    const s = level.cellSize
    for (const room of level.plan?.rooms ?? []) {
      if (!room.chest) continue
      const at = new THREE.Vector3((room.chest.x + 0.5) * s, 0, (room.chest.z + 0.5) * s)
      const closed = strongbox(false)
      closed.position.copy(at)
      this.group.add(closed)
      this.shut.set(room.id, closed)
    }
  }

  /** Lift the lid. */
  open(room: number): void {
    const closed = this.shut.get(room)
    if (!closed) return
    this.group.remove(closed)
    free(closed)
    this.shut.delete(room)
    const lid = strongbox(true)
    lid.position.copy(closed.position)
    this.group.add(lid)
    this.opened.set(room, lid)
  }

  dispose(): void {
    for (const group of [...this.shut.values(), ...this.opened.values()]) free(group)
  }
}

/** Free what a strongbox owns: its geometry, and any material that is not one of the shared skins. */
function free(group: THREE.Object3D): void {
  const shared = new Set<THREE.Material>(materials.values())
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    o.geometry.dispose()
    if (!shared.has(o.material)) (o.material as THREE.Material).dispose()
  })
}

/** Seconds a bubble takes to rise and burst. */
const BUBBLE_RISE = 0.6
const BUBBLES = 4
/**
 * A bubble's radius in world units. Sized so the smallest one a drain shows is
 * a few pixels across at the 320x200 picture from `WAVE_DISTANCE`, where a wave
 * is made to climb out: the first sphere, 0.08, was a speck there.
 */
export const BUBBLE_RADIUS = 0.35
/** A bubble shrinks to this share of its size as it rises. */
export const BUBBLE_SMALLEST = 0.7
/** The glow over a boiling grate, in world units across. */
const GLOW_WIDTH = 1.6

/**
 * Bubbles over the drains a wave is about to climb out of, which `decor.ts`
 * draws as grates. While a wave is due the ones it will use boil: the warning
 * the player gets before anything arrives.
 */
export class DrainViews {
  readonly group = new THREE.Group()
  private readonly drains: {
    room: number
    x: number
    z: number
    bubbles: THREE.Mesh[]
    glow: THREE.Mesh
  }[] = []
  private readonly geometry = new THREE.SphereGeometry(BUBBLE_RADIUS, 6, 5)
  private readonly glowGeometry = new THREE.CircleGeometry(GLOW_WIDTH / 2, 16).rotateX(-Math.PI / 2)
  private readonly glowMaterial = new THREE.MeshBasicMaterial({
    color: 0x7fd8a0,
    fog: false,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  })
  private readonly material = new THREE.MeshBasicMaterial({ color: 0x7fd8a0, fog: false })

  constructor(level: Level) {
    const s = level.cellSize
    for (const room of level.plan?.rooms ?? []) {
      for (const at of room.drains) {
        const bubbles = Array.from({ length: BUBBLES }, () => {
          const bubble = new THREE.Mesh(this.geometry, this.material)
          bubble.visible = false
          this.group.add(bubble)
          return bubble
        })
        const glow = new THREE.Mesh(this.glowGeometry, this.glowMaterial)
        glow.visible = false
        glow.position.set((at.x + 0.5) * s, 0.05, (at.z + 0.5) * s)
        this.group.add(glow)
        this.drains.push({ room: room.id, x: (at.x + 0.5) * s, z: (at.z + 0.5) * s, bubbles, glow })
      }
    }
  }

  /** Boil the grates a wave is about to use; `clock` is the rooms' own seconds. */
  sync(rooms: Rooms, clock: number): void {
    for (const d of this.drains) {
      const boiling =
        rooms.due[d.room] >= 0 &&
        rooms.bubbling[d.room].some(
          (b) =>
            (b.x + 0.5) * rooms.level.cellSize === d.x &&
            (b.z + 0.5) * rooms.level.cellSize === d.z,
        )
      d.glow.visible = boiling
      d.bubbles.forEach((bubble, k) => {
        bubble.visible = boiling
        if (!boiling) return
        const phase = (clock / BUBBLE_RISE + k / BUBBLES) % 1
        const angle = k * 2.4
        bubble.position.set(
          d.x + Math.cos(angle) * 0.5 * (1 - phase),
          BUBBLE_RADIUS + phase * 0.9,
          d.z + Math.sin(angle) * 0.5 * (1 - phase),
        )
        bubble.scale.setScalar(1 - phase * (1 - BUBBLE_SMALLEST))
      })
    }
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
    this.glowGeometry.dispose()
    this.glowMaterial.dispose()
  }
}

/** A plate's width, as a fraction of a cell. */
const PLATE_WIDTH = 0.5
/** Out from the leaf's face, so the plate does not fight it for the depth. */
const STAND_OFF = 0.03
const PLATE_PIXELS = { w: 56, h: PLATE_HEIGHT }

/**
 * A plate on each face of each door, naming what is in the room that face
 * leads to. It lifts with the leaf, and goes once that chest is open.
 */
export class PlateViews {
  readonly group = new THREE.Group()
  private readonly plates: { mesh: THREE.Mesh; door: number; beyond: number }[] = []
  private readonly disposers: (() => void)[] = []

  constructor(
    private readonly rooms: Rooms,
    doors: Door[],
  ) {
    const level = rooms.level
    const s = level.cellSize
    const plan = level.plan!
    plan.doors.forEach((spec) => {
      const index = doors.findIndex((d) => d.x === spec.x && d.z === spec.z)
      if (index < 0) return
      const floor = (x: number, z: number) => level.cells[z * level.width + x]?.floor === true
      // A door in a wall that runs along x is crossed along z, and the other way about.
      const alongZ = !floor(spec.x - 1, spec.z) && !floor(spec.x + 1, spec.z)
      const sides: [number, number][] = alongZ
        ? [
            [0, -1],
            [0, 1],
          ]
        : [
            [-1, 0],
            [1, 0],
          ]
      for (const [dx, dz] of sides) {
        // The face on this side is read by someone standing there, who is about to enter the other.
        const near = rooms.roomAt[(spec.z + dz) * level.width + spec.x + dx]
        const beyond = near === spec.a ? spec.b : spec.a
        const reward = plan.rooms[beyond].reward
        if (!reward || !plan.rooms[beyond].chest) continue
        const quad = canvasQuad(PLATE_PIXELS.w, PLATE_PIXELS.h)
        const text = NAMES[reward]
        plate(quad.ctx, text, PLATE_PIXELS.w / 2, 0, STYLES[reward])
        quad.texture.needsUpdate = true
        const mesh = new THREE.Mesh(
          new THREE.PlaneGeometry(
            PLATE_WIDTH * s,
            (PLATE_WIDTH * s * PLATE_PIXELS.h) / PLATE_PIXELS.w,
          ),
          new THREE.MeshBasicMaterial({ map: quad.texture, transparent: true, fog: false }),
        )
        mesh.position.set(
          (spec.x + 0.5 + dx * 0.5) * s + dx * STAND_OFF,
          0,
          (spec.z + 0.5 + dz * 0.5) * s + dz * STAND_OFF,
        )
        mesh.rotation.y = Math.atan2(dx, dz)
        this.group.add(mesh)
        this.plates.push({ mesh, door: index, beyond })
        this.disposers.push(() => {
          mesh.geometry.dispose()
          ;(mesh.material as THREE.Material).dispose()
          quad.dispose()
        })
      }
    })
  }

  sync(doors: Door[], level: Level, barred: (door: number) => boolean): void {
    const rise = level.wallHeight * 0.58
    for (const { mesh, door, beyond } of this.plates) {
      // The leaf is away while its gate's bars stand, and the plate with it.
      mesh.visible = !this.rooms.opened[beyond] && !barred(door)
      mesh.position.y = rise + doors[door].openness * (level.wallHeight + 0.06)
    }
  }

  dispose(): void {
    for (const dispose of this.disposers) dispose()
  }
}
