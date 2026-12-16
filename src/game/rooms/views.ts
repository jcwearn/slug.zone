import * as THREE from 'three'
import { skinTexture } from '../engine/textures.ts'
import { lightMaterial } from '../world/lighting.ts'
import type { Level } from '../world/level.ts'
import type { Spot } from '../world/types.ts'
import { chestFacing, type Rooms } from './rooms.ts'

/**
 * What a generated floor adds to the picture: a crate on a grate in every
 * room that pays, and bubbles over the drains a wave climbs out of. Doors say
 * nothing of what lies behind them, so entering a room stays a risk taken for
 * a reward unseen. Picture only; the state is `rooms.ts`'s.
 */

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

/** The grate a crate stands on, in world units. */
const GRATE_HEIGHT = 0.08
/** The box, in world units: width across the front, height, depth. */
export const CRATE_BOX: readonly [number, number, number] = [1.7, 0.8, 0.95]
const BOX = CRATE_BOX
/** Seconds the lid takes to swing back. */
export const LID_SECONDS = 0.4
const LID_OPEN = -2.0

/** The lamp's colours while the room is held and once it is clear, and out. */
const LAMP_RED = 0xe02a1a
const LAMP_GREEN = 0x3cf068
/** Seconds a green lamp takes to swell and fade once. */
export const LAMP_PULSE = 2.4

export interface CrateParts {
  group: THREE.Group
  lid: THREE.Group
  lamp: THREE.Mesh
  lampLight: THREE.MeshBasicMaterial
  mouth: THREE.Mesh
}

/**
 * A white steel ammo box on the drain grate it was winched up through, shut,
 * with one caged lamp on a post at its front corner. Nothing about it is the
 * shape or colour of a creature: square edges, flat white, a stencilled plate.
 */
function ammoBox(): CrateParts {
  const g = new THREE.Group()
  const grate = new THREE.Mesh(
    new THREE.CylinderGeometry(1.15, 1.15, GRATE_HEIGHT, 14),
    skin('holes'),
  )
  grate.position.y = GRATE_HEIGHT / 2
  g.add(grate)

  const [w, h, d] = BOX
  const base = GRATE_HEIGHT
  box(g, [w, h, d], 'ammobox', [0, base + h / 2, 0], 0.5)
  box(g, [0.6, 0.38, 0.04], 'ammolabel', [0, base + h * 0.5, d / 2 + 0.02], 0.55)
  // Two latches across the lid's front edge.
  for (const x of [-0.5, 0.5])
    box(g, [0.16, 0.2, 0.08], 'chrome', [x, base + h - 0.1, d / 2 + 0.04])
  // Carrying handles at the ends.
  for (const x of [-1, 1])
    box(g, [0.06, 0.1, 0.4], 'chrome', [x * (w / 2 + 0.03), base + h * 0.6, 0])

  const lid = new THREE.Group()
  lid.position.set(0, base + h, -d / 2)
  g.add(lid)
  const cover = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.04, 0.14, d + 0.04),
    skin('ammobox', 0.5),
  )
  cover.position.set(0, 0.07, d / 2)
  lid.add(cover)
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.1), skin('chrome'))
  handle.position.set(0, 0.17, d / 2)
  lid.add(handle)

  // The lamp: a post, three bars of cage and one bulb, in front of the right-hand end.
  const lx = w / 2 - 0.1
  const lz = d / 2 + 0.3
  box(g, [0.1, 0.45, 0.1], 'iron', [lx, base + 0.225, lz])
  const bulbMaterial = new THREE.MeshBasicMaterial({ color: LAMP_RED, fog: false })
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), bulbMaterial)
  lamp.position.set(lx, base + 0.62, lz)
  g.add(lamp)
  for (const [ox, oz] of [
    [-0.2, 0],
    [0.2, 0],
    [0, -0.2],
    [0, 0.2],
  ]) {
    box(g, [oz === 0 ? 0.04 : 0.4, 0.4, oz === 0 ? 0.4 : 0.04], 'iron', [
      lx + ox * 0.001,
      base + 0.62,
      lz,
    ])
  }
  box(g, [0.34, 0.05, 0.34], 'iron', [lx, base + 0.84, lz])

  // The light that comes up out of an opened box, off until it is.
  const mouth = new THREE.Mesh(
    new THREE.PlaneGeometry(w - 0.2, d - 0.2),
    new THREE.MeshBasicMaterial({ color: GLOW, side: THREE.DoubleSide, fog: false }),
  )
  mouth.rotation.x = -Math.PI / 2
  mouth.position.y = base + h + 0.01
  mouth.visible = false
  g.add(mouth)
  return { group: g, lid, lamp, lampLight: bulbMaterial, mouth }
}

/** The turn that faces a crate's front towards `facing`, a unit step along an axis. */
const turnTo = (facing: Spot): number => Math.atan2(facing.x, facing.z)

interface Crate extends CrateParts {
  /** The clock the lid began to swing at, or null while shut. */
  openedAt: number | null
}

export class ChestViews {
  readonly group = new THREE.Group()
  private readonly crates = new Map<number, Crate>()

  constructor(level: Level) {
    const s = level.cellSize
    for (const room of level.plan?.rooms ?? []) {
      if (!room.chest) continue
      const parts = ammoBox()
      parts.group.position.set((room.chest.x + 0.5) * s, 0, (room.chest.z + 0.5) * s)
      // Shut, its front faces the way into the room, so the plate is what a player sees on entering.
      const door = level.plan!.doors[room.doors[0]]
      if (door) {
        parts.group.rotation.y = turnTo(
          chestFacing(room.chest, { x: door.x + 0.5, z: door.z + 0.5 }),
        )
      }
      this.group.add(parts.group)
      this.crates.set(room.id, { ...parts, openedAt: null })
    }
  }

  /** The drawn crate of a room, for the tests that measure it. */
  groupOf(room: number): THREE.Group | undefined {
    return this.crates.get(room)?.group
  }

  /** Swing the lid back, turned to the player so the items hover over its open face. */
  open(room: number, facing: Spot, clock = 0): void {
    const crate = this.crates.get(room)
    if (!crate || crate.openedAt !== null) return
    crate.openedAt = clock
    crate.group.rotation.y = turnTo(facing)
    crate.mouth.visible = true
  }

  /**
   * Set the lamps and lids for this moment. A held room's lamp is steady red, a clear room's a
   * green that swells and fades, and an open crate's is out. `clock` is in seconds.
   */
  sync(rooms: Rooms, clock: number): void {
    for (const [id, crate] of this.crates) {
      if (crate.openedAt !== null) {
        const t = Math.min(1, Math.max(0, (clock - crate.openedAt) / LID_SECONDS))
        crate.lid.rotation.x = LID_OPEN * (1 - (1 - t) ** 2)
        crate.lamp.visible = false
        continue
      }
      crate.lid.rotation.x = 0
      crate.lamp.visible = true
      if (rooms.state[id] === 'cleared') {
        const swell = 0.5 + 0.5 * Math.sin((clock / LAMP_PULSE) * Math.PI * 2)
        crate.lampLight.color.setHex(LAMP_GREEN).multiplyScalar(0.55 + 0.45 * swell)
        crate.lamp.scale.setScalar(0.85 + 0.25 * swell)
      } else {
        crate.lampLight.color.setHex(LAMP_RED)
        crate.lamp.scale.setScalar(1)
      }
    }
  }

  dispose(): void {
    for (const crate of this.crates.values()) free(crate.group)
  }
}

/** Free what a crate owns: its geometry, and any material that is not one of the shared skins. */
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
 * is made to climb out.
 */
const BUBBLE_RADIUS = 0.35
/** A bubble shrinks to this share of its size as it rises. */
const BUBBLE_SMALLEST = 0.7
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
