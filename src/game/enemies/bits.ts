import * as THREE from 'three'

/**
 * A fixed pool of small drawn pieces, one instanced mesh each, for what a
 * death throws about: lumps, grains of salt, foam and the splats they leave.
 * Taking from a full pool recycles the oldest, so a long fight costs the same
 * as a short one and nothing is allocated mid-game.
 */

export const GRAVITY = 17

/** How long a piece takes to fade out at the end of its life, in seconds. */
const FADE = 0.6

export interface Bit {
  on: boolean
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  rx: number
  rz: number
  spin: number
  sx: number
  sy: number
  sz: number
  colour: THREE.Color
  /** The splat it leaves where it lands, as a radius; 0 leaves none. */
  splat: number
  splatColour: THREE.Color
  /** Where its middle rests while it flies: the most any turn of it can reach below. */
  floor: number
  age: number
  /** Seconds until it is gone. */
  stay: number
  rest: boolean
  bounced: boolean
  /** World units it may still travel sideways before a wall stops it. */
  room: number
}

export type Kind = 'fade' | 'grow'

export class Bits {
  readonly mesh: THREE.InstancedMesh
  readonly bits: Bit[]
  private next = 0
  private readonly dummy = new THREE.Object3D()

  /**
   * `fade` pieces shrink away over their last moments; `grow` pieces swell over
   * their whole life and are gone at the end of it, which is a bubble popping.
   * `settle` is told of a piece as it comes to rest, to lay it flat on the floor.
   */
  constructor(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    readonly count: number,
    private readonly kind: Kind = 'fade',
    private readonly settle: (bit: Bit) => void = () => {},
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, material, count)
    this.mesh.frustumCulled = false
    this.mesh.setColorAt(0, new THREE.Color())
    this.bits = Array.from({ length: count }, () => ({
      on: false,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      rz: 0,
      spin: 0,
      sx: 0,
      sy: 0,
      sz: 0,
      colour: new THREE.Color(),
      splat: 0,
      splatColour: new THREE.Color(),
      floor: 0,
      age: 0,
      stay: 0,
      rest: false,
      bounced: false,
      room: 0,
    }))
    this.sync()
  }

  /** The next free piece, reset. */
  take(): Bit {
    const bit = this.bits[this.next]
    this.next = (this.next + 1) % this.count
    Object.assign(bit, {
      on: true,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      rz: 0,
      spin: 0,
      splat: 0,
      floor: 0,
      age: 0,
      stay: 9,
      rest: false,
      bounced: false,
      room: Infinity,
    })
    return bit
  }

  get live(): number {
    return this.bits.reduce((n, bit) => n + (bit.on ? 1 : 0), 0)
  }

  clear(): void {
    for (const bit of this.bits) bit.on = false
    this.sync()
  }

  /**
   * Fly every piece for `dt`. `land` is told of each piece the moment it first
   * touches the floor; a piece lands twice, the second time to stay.
   */
  fly(dt: number, land: (bit: Bit) => void): void {
    for (const bit of this.bits) {
      if (!bit.on) continue
      bit.age += dt
      if (bit.age > bit.stay) {
        bit.on = false
        continue
      }
      if (bit.rest) continue
      bit.vy -= GRAVITY * dt
      bit.room -= Math.hypot(bit.vx, bit.vz) * dt
      if (bit.room <= 0) bit.vx = bit.vz = 0
      bit.x += bit.vx * dt
      bit.y += bit.vy * dt
      bit.z += bit.vz * dt
      bit.rx += bit.spin * dt
      bit.rz += bit.spin * 0.7 * dt
      if (bit.y > bit.floor) continue
      bit.y = bit.floor
      land(bit)
      if (!bit.bounced) {
        bit.bounced = true
        bit.splat *= 0.6
        bit.vy = Math.abs(bit.vy) * 0.28
        bit.vx *= 0.45
        bit.vz *= 0.45
        bit.spin *= 0.5
      } else {
        bit.rest = true
        bit.vx = bit.vy = bit.vz = 0
        this.settle(bit)
      }
    }
  }

  /** Write every piece to the GPU. */
  sync(): void {
    const d = this.dummy
    for (let i = 0; i < this.count; i++) {
      const bit = this.bits[i]
      if (bit.on) {
        const life = bit.age / bit.stay
        const size =
          this.kind === 'grow'
            ? 0.35 + 0.65 * (1 - (1 - Math.min(1, life)) ** 3)
            : Math.min(1, Math.max(0, (bit.stay - bit.age) / FADE))
        d.position.set(bit.x, bit.y, bit.z)
        d.rotation.set(bit.rx, bit.rz * 0.7, bit.rz)
        d.scale.set(bit.sx * size, bit.sy * size, bit.sz * size)
        this.mesh.setColorAt(i, bit.colour)
      } else {
        d.position.set(0, 0, 0)
        d.scale.setScalar(0)
      }
      d.updateMatrix()
      this.mesh.setMatrixAt(i, d.matrix)
    }
    this.mesh.instanceMatrix.needsUpdate = true
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
  }
}
