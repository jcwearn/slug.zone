import * as THREE from 'three'
import type { Source } from '../audio/placement.ts'
import type { Remains } from '../audio/cries.ts'
import { raycast } from '../engine/collision.ts'
import { mulberry32 } from '../engine/math.ts'
import { RAMPS } from '../data/palette.ts'
import type { Level } from '../world/level.ts'
import { lightMaterial } from '../world/lighting.ts'
import { worldSpace, type WorldSpace } from '../world/space.ts'
import { Bits, GRAVITY, type Bit } from './bits.ts'
import { lookFor, type DeathLook, type Kill } from './deathlook.ts'
import type { Enemy } from './enemy.ts'
import { activeDef } from './fsm.ts'
import { FLASH_TICKS, fitUnder, headroom, splashGeometry, type EnemyView } from './render.ts'

/**
 * What a creature does when it dies: melts into a pool, bursts, keels over,
 * sets to salt or withers, by `lookFor`. Picture only: nothing here reads or
 * writes a rule of the game, and everything random draws from this stage's own
 * stream, so a replay plays out as it did before.
 *
 * Every drawn piece comes from a fixed pool (`Bits`), and everything done to
 * the skin goes through the creature's own uniforms (`skin.ts`). The body and
 * its pool stay for the level; loose lumps go within `LUMP_SECONDS` and splats
 * within `SPLAT_SECONDS`.
 */

export const LUMP_SECONDS = 12
export const SPLAT_SECONDS = 20

/** The colour the slime trails are laid in, which each pool wears as a rim. */
const TRAIL = RAMPS.moss[4]

/** What each creature is full of: its pool, its lumps and its drops. */
const SLIME: Record<string, [number, number, number]> = {
  grub: [RAMPS.moss[5], RAMPS.moss[6], RAMPS.slug[6]],
  spitter: [RAMPS.flesh[4], RAMPS.flesh[6], RAMPS.flesh[5]],
  slimebloat: [RAMPS.lime[3], RAMPS.lime[5], RAMPS.lime[4]],
  brute: [RAMPS.banana[4], RAMPS.banana[6], RAMPS.banana[5]],
  shellback: [RAMPS.rust[4], RAMPS.rust[6], RAMPS.rust[5]],
  matriarch: [RAMPS.flesh[3], RAMPS.flesh[5], RAMPS.flesh[4]],
  clutch: [RAMPS.moss[6], RAMPS.salt[5], RAMPS.salt[4]],
}

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const out = (t: number) => 1 - (1 - t) ** 3
const smooth = (t: number) => t * t * (3 - 2 * t)
const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a))

interface Dying {
  view: EnemyView
  enemy: Enemy
  look: DeathLook
  age: number
  /** How long its death takes: bigger things take longer. */
  k: number
  /** Unit vector away from whatever killed it, in grid space. */
  ax: number
  az: number
  /** Cells to the player when it died. */
  gap: number
  side: 1 | -1
  /** Its height in world units, as it stood. */
  h: number
  slime: [number, number, number]
  /** Ruptures so far, for the Matriarch. */
  ruptures: number
  /** The one beat that marks the turn of its death has been played. */
  turned: boolean
  done: boolean
  /** Foam owed to the pool of pieces, fractions carried between frames. */
  owed: number
}

interface Ring {
  mesh: THREE.Mesh
  age: number
  size: number
}

const RING_SECONDS = 0.32

export class DeathStage {
  readonly group = new THREE.Group()
  /** Reduced motion: no shaking, no thrown lumps and no spreading ring. */
  still = false
  private readonly rng = mulberry32(0xdead)
  private readonly lumps: Bits
  private readonly salt: Bits
  private readonly foam: Bits
  private readonly splats: Bits
  private readonly rings: Ring[]
  private readonly dying = new Map<Enemy, Dying>()
  private readonly pools = new Map<string, THREE.Material>()
  private level: Level | null = null
  private space: WorldSpace | null = null
  private readonly v = new THREE.Vector3()
  private readonly c = new THREE.Color()
  /** The eyes of the dead: white and unlit-looking, with no glint. */
  private readonly deadEye = lightMaterial(
    new THREE.MeshPhongMaterial({ color: RAMPS.salt[6], emissive: 0x333028 }),
    'body',
  )

  constructor(private readonly beat: (beat: Remains, big: boolean, at: Source) => void = () => {}) {
    const lit = (extra: THREE.MeshPhongMaterialParameters) =>
      lightMaterial(new THREE.MeshPhongMaterial(extra), 'body')
    this.lumps = new Bits(
      new THREE.IcosahedronGeometry(1, 1),
      lit({ specular: 0x303030, shininess: 60 }),
      420,
      'fade',
      (bit) => {
        // Settled, it lies as a lump rather than a ball.
        bit.rx = bit.rz = 0
        bit.sy *= 0.8
        bit.y = bit.sy
      },
    )
    this.salt = new Bits(
      new THREE.BoxGeometry(1, 1, 1),
      lit({ flatShading: true }),
      520,
      'fade',
      (bit) => {
        // Flat on the floor, and no yaw either: the yaw is carried by `rz`.
        bit.rx = bit.rz = 0
        bit.y = bit.sy / 2
      },
    )
    this.foam = new Bits(
      new THREE.IcosahedronGeometry(1, 1),
      lit({ specular: 0x888888, shininess: 80, emissive: 0x2a2c26 }),
      320,
      'grow',
    )
    this.splats = new Bits(
      splashGeometry,
      lit({
        specular: 0x303030,
        shininess: 90,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
      260,
    )
    this.rings = Array.from({ length: 3 }, () => {
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          color: RAMPS.lime[5],
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      )
      mesh.visible = false
      mesh.position.y = 0.05
      return { mesh, age: Infinity, size: 0 }
    })
    this.group.add(
      this.lumps.mesh,
      this.salt.mesh,
      this.foam.mesh,
      this.splats.mesh,
      ...this.rings.map((r) => r.mesh),
    )
  }

  /** How the creature is dying, or undefined when it is not on the stage. */
  lookOf(enemy: Enemy): DeathLook | undefined {
    return this.dying.get(enemy)?.look
  }

  /** The loose pieces in the air or on the floor, by kind. */
  get pieces() {
    return {
      lumps: this.lumps.live,
      salt: this.salt.live,
      foam: this.foam.live,
      splats: this.splats.live,
    }
  }

  /** Every piece the stage owns, for the tests to measure. */
  get meshes(): THREE.InstancedMesh[] {
    return [this.lumps.mesh, this.salt.mesh, this.foam.mesh, this.splats.mesh]
  }

  /** Forget every death: a level is being rebuilt. */
  clear(): void {
    this.dying.clear()
    for (const bits of [this.lumps, this.salt, this.foam, this.splats]) bits.clear()
    for (const ring of this.rings) {
      ring.age = Infinity
      ring.mesh.visible = false
    }
  }

  /**
   * Start `enemy` dying, on the tick it died. Its eyes go white now, whatever
   * the body goes on to do.
   */
  begin(
    view: EnemyView,
    enemy: Enemy,
    kill: Kill,
    player: { x: number; z: number },
    level: Level,
  ): DeathLook {
    this.level = level
    this.space = worldSpace(level)
    const id = enemy.def.id
    const boss = id === 'matriarch'
    const look = lookFor(kill, enemy)
    const dx = enemy.x - kill.x
    const dz = enemy.z - kill.z
    const away = Math.hypot(dx, dz) || 1
    const dying: Dying = {
      view,
      enemy,
      look,
      age: 0,
      k: boss ? 1.9 : 0.62 + enemy.def.height * 0.8,
      ax: dx / away,
      az: dz / away,
      gap: Math.hypot(enemy.x - player.x, enemy.z - player.z),
      side: this.rng() < 0.5 ? 1 : -1,
      h: view.group.scale.x,
      slime: SLIME[id] ?? SLIME.grub,
      ruptures: 0,
      turned: false,
      done: false,
      owed: 0,
    }
    this.dying.set(enemy, dying)

    view.puddle.material = this.pool(id, dying.slime[0])
    // A rim of the slime it walked on, so a trail runs into the pool.
    const rim = new THREE.Mesh(view.puddle.geometry, this.pool('rim', TRAIL, 0.8))
    rim.name = 'rim'
    rim.scale.set(1.24, 1, 1.18)
    rim.rotation.y = 1.9
    rim.renderOrder = -1
    view.puddle.add(rim)

    for (const eyes of [view.calm, view.enraged]) {
      for (const part of eyes?.children ?? []) {
        if (part.name !== '' || !(part instanceof THREE.Mesh)) continue
        if (view.glints.includes(part)) part.visible = false
        else part.material = this.deadEye
      }
    }

    if (look === 'wither') this.beat('wither', false, enemy)
    else if (look === 'melt') this.beat('melt', boss, enemy)
    const burst = enemy.def.deathBurst
    if (burst && look !== 'wither') {
      const ring = this.rings.find((r) => r.age > RING_SECONDS) ?? this.rings[0]
      ring.age = 0
      ring.size = this.space.toWorldXZ(burst.radius)
      ring.mesh.position.set(this.space.toWorldXZ(enemy.x), 0.05, this.space.toWorldXZ(enemy.z))
      const colour = boss ? RAMPS.flesh[6] : RAMPS.lime[5]
      ;(ring.mesh.material as THREE.MeshBasicMaterial).color.setHex(colour)
      if (!this.still) this.spray(dying, boss ? 46 : 34, ring.size)
    }
    return look
  }

  update(dt: number): void {
    if (!this.level) return
    for (const d of this.dying.values()) {
      if (d.done) continue
      d.age += dt
      this.pose(d, dt)
    }
    const land = (bit: Bit) => this.land(bit)
    this.lumps.fly(dt, land)
    this.salt.fly(dt, land)
    this.foam.fly(dt, () => {})
    for (const bit of this.foam.bits) if (bit.on) bit.y += bit.vy * dt
    for (const bit of this.splats.bits) {
      if (!bit.on) continue
      bit.age += dt
      if (bit.age > bit.stay) bit.on = false
    }
    for (const bits of [this.lumps, this.salt, this.foam, this.splats]) bits.sync()
    for (const ring of this.rings) {
      ring.age += dt
      const t = ring.age / RING_SECONDS
      ring.mesh.visible = t < 1
      // Reduced motion: it appears at its full reach and only fades.
      ring.mesh.scale.setScalar(Math.max(0.01, ring.size * (this.still ? 1 : out(clamp(t)))))
      ;(ring.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - t)
    }
  }

  private pool(id: string, colour: number, opacity = 1): THREE.Material {
    let material = this.pools.get(id)
    if (!material) {
      material = lightMaterial(
        new THREE.MeshPhongMaterial({
          color: colour,
          specular: 0x404838,
          shininess: 90,
          transparent: true,
          opacity,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        }),
        'body',
      )
      this.pools.set(id, material)
    }
    return material
  }

  /** A lump has come down: it leaves a splat of what it was full of. */
  private land(bit: Bit): void {
    if (bit.splat <= 0) return
    const splat = this.splats.take()
    const r = bit.splat * (0.8 + this.rng() * 0.5)
    Object.assign(splat, {
      x: bit.x,
      y: 0.012 + this.rng() * 0.01,
      z: bit.z,
      sx: r,
      sy: 1,
      sz: r,
      stay: SPLAT_SECONDS - 6 + this.rng() * 6,
    })
    splat.colour.copy(bit.splatColour)
  }

  /** How far a thrown piece may go from (x, z) along (dx, dz) before a wall. */
  private room(x: number, z: number, dx: number, dz: number, far: number): number {
    const level = this.level!
    const hit = raycast(level, x, z, dx, dz, far / level.cellSize + 0.2)
    return hit ? Math.max(0.1, hit.distance * level.cellSize - 0.2) : Infinity
  }

  /** Drops flung out flat to exactly `reach`, so what a burst could hurt is what it wets. */
  private spray(d: Dying, count: number, reach: number): void {
    const space = this.space!
    const h = space.eyeY(d.enemy.def.height * 0.5)
    for (let i = 0; i < count; i++) {
      const a = ((i + this.rng() * 0.8) / count) * Math.PI * 2
      const far = reach * (i % 3 === 0 ? 0.55 : 0.82 + this.rng() * 0.16)
      const vy = 2.2 + this.rng() * 1.6
      const air = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * h)) / GRAVITY
      const size = 0.07 + this.rng() * 0.08
      const bit = this.lumps.take()
      Object.assign(bit, {
        x: space.toWorldXZ(d.enemy.x),
        y: h,
        z: space.toWorldXZ(d.enemy.z),
        vx: (Math.cos(a) * far) / air,
        vy,
        vz: (Math.sin(a) * far) / air,
        sx: size,
        sy: size,
        sz: size,
        splat: size * 2.6,
        floor: size,
        bounced: true,
        stay: 0.9 + air,
        room: this.room(d.enemy.x, d.enemy.z, Math.cos(a), Math.sin(a), far),
      })
      bit.colour.setHex(d.slime[1])
      bit.splatColour.setHex(d.slime[1])
    }
  }

  /** A random spot on the drawn body, in the world, and its colour there. */
  private spot(view: EnemyView): { x: number; y: number; z: number; colour: THREE.Color } {
    const look = view.enraged?.visible ? view.enraged : view.calm
    const parts = look.children.filter(
      (m): m is THREE.Mesh => m instanceof THREE.Mesh && m.name !== '' && m.visible,
    )
    const total = parts.reduce((n, m) => n + m.geometry.getAttribute('position').count, 0)
    let pick = Math.floor(this.rng() * total)
    let mesh = parts[0]
    for (const part of parts) {
      const n = part.geometry.getAttribute('position').count
      if (pick < n) {
        mesh = part
        break
      }
      pick -= n
    }
    const at = this.v.fromBufferAttribute(mesh.geometry.getAttribute('position'), pick)
    mesh.updateWorldMatrix(true, false)
    at.applyMatrix4(mesh.matrixWorld)
    const c = this.c
    const colours = mesh.geometry.getAttribute('color')
    const map = (mesh.material as THREE.MeshPhongMaterial).map as THREE.DataTexture | null
    if (map) {
      const uv = mesh.geometry.getAttribute('uv')
      const { data, width, height } = map.image as unknown as {
        data: Uint8Array
        width: number
        height: number
      }
      const tx = Math.floor((((uv.getX(pick) % 1) + 1) % 1) * width)
      const ty = Math.floor((((uv.getY(pick) % 1) + 1) % 1) * height)
      const i = (ty * width + tx) * 4
      c.setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, THREE.SRGBColorSpace)
    } else if (colours) c.setRGB(colours.getX(pick), colours.getY(pick), colours.getZ(pick))
    return { x: at.x, y: at.y, z: at.z, colour: c }
  }

  /** Throw `count` pieces of the body, from where they were on it. */
  private throwBits(
    d: Dying,
    kind: 'lump' | 'salt',
    count: number,
    size: number,
    speed: number,
    lift: number,
  ): void {
    const space = this.space!
    const ex = space.toWorldXZ(d.enemy.x)
    const ez = space.toWorldXZ(d.enemy.z)
    d.view.group.updateWorldMatrix(true, true)
    for (let i = 0; i < count; i++) {
      const at = this.spot(d.view)
      const bit = (kind === 'salt' ? this.salt : this.lumps).take()
      let hx = at.x - ex + d.ax * 0.7 + (this.rng() - 0.5) * 0.8
      let hz = at.z - ez + d.az * 0.7 + (this.rng() - 0.5) * 0.8
      const length = Math.hypot(hx, hz) || 1
      hx /= length
      hz /= length
      let v = speed * (0.35 + this.rng() * 0.85)
      // Towards the player it must not reach the eye, or it fills the view.
      if (-(hx * d.ax + hz * d.az) > 0.2) {
        v = Math.min(v, Math.max(0.6, (space.toWorldXZ(d.gap) - 1.6) * 0.8))
      }
      const f = size * (0.6 + this.rng() * 0.8)
      const sx = f * (0.8 + this.rng() * 0.6)
      const sy = kind === 'salt' ? f : f * (0.6 + this.rng() * 0.3)
      Object.assign(bit, {
        x: at.x,
        y: Math.max(0.1, at.y),
        z: at.z,
        vx: hx * v,
        vy: lift * (0.4 + this.rng() * 0.8),
        vz: hz * v,
        rx: this.rng() * 6,
        rz: this.rng() * 6,
        spin: (this.rng() - 0.5) * 18,
        sx: kind === 'salt' ? f : sx,
        sy,
        sz: f,
        splat: kind === 'salt' ? 0 : f * 1.5,
        stay: LUMP_SECONDS - 4 + this.rng() * 4,
        // The most any turn of the piece can reach below its middle.
        floor: kind === 'salt' ? f * 0.87 : Math.max(sx, sy, f),
        room: this.room(d.enemy.x, d.enemy.z, hx, hz, 8),
      })
      if (kind === 'salt') bit.colour.setHex(RAMPS.salt[4 + Math.floor(this.rng() * 4)])
      else bit.colour.copy(at.colour)
      bit.splatColour.setHex(d.slime[0])
    }
  }

  /** Foam rising off the body and popping. */
  private froth(d: Dying, count: number, size: number): void {
    if (this.still || count <= 0) return
    d.view.group.updateWorldMatrix(true, true)
    for (let i = 0; i < count; i++) {
      const at = this.spot(d.view)
      const bit = this.foam.take()
      const f = size * (0.5 + this.rng())
      Object.assign(bit, {
        x: at.x,
        // A bubble never sinks below the floor, however low the body is.
        y: Math.max(f, at.y),
        z: at.z,
        vy: 0.25 + this.rng() * 0.5,
        sx: f,
        sy: f,
        sz: f,
        stay: 0.22 + this.rng() * 0.3,
        rest: true,
      })
      bit.colour.setHex(this.rng() < 0.7 ? RAMPS.salt[7] : RAMPS.salt[5])
    }
  }

  /** Salt left lying in the pool. */
  private fleck(d: Dying, count: number): void {
    if (this.still) return
    const space = this.space!
    const reach = (d.view.puddle.userData.radius as number) * d.h
    for (let i = 0; i < count; i++) {
      const a = this.rng() * Math.PI * 2
      const r = Math.sqrt(this.rng()) * reach * 0.9
      const f = 0.03 + this.rng() * 0.035
      const bit = this.salt.take()
      Object.assign(bit, {
        x: space.toWorldXZ(d.enemy.x) + Math.cos(a) * r,
        y: f / 2,
        z: space.toWorldXZ(d.enemy.z) + Math.sin(a) * r,
        sx: f,
        sy: f,
        sz: f,
        rest: true,
        stay: LUMP_SECONDS,
      })
      bit.colour.setHex(RAMPS.salt[6])
    }
  }

  /**
   * Put the body back on the floor after it has been turned or squashed, so it
   * touches it and does not go through it. Eyes count: on its back, they are
   * what is lowest.
   */
  private seat(view: EnemyView): void {
    const body = view.body
    body.position.y = 0
    body.updateMatrix()
    const m = body.matrix.elements
    let low = Infinity
    for (const look of body.children) {
      if (!look.visible) continue
      for (const part of look.children) {
        if (!(part instanceof THREE.Mesh) || !part.visible) continue
        if (part.name === '') {
          // A sphere reaches its radius, times how far the body stretches it, below its middle.
          const p = part.position
          const stretch = Math.hypot(m[1], m[5], m[9]) * part.scale.x
          low = Math.min(low, m[1] * p.x + m[5] * p.y + m[9] * p.z - stretch)
          continue
        }
        const points = part.geometry.getAttribute('position')
        for (let i = 0; i < points.count; i++) {
          low = Math.min(low, m[1] * points.getX(i) + m[5] * points.getY(i) + m[9] * points.getZ(i))
        }
      }
    }
    body.position.y = -low
  }

  private shadow(view: EnemyView, on: boolean): void {
    view.group.getObjectByName('shadow')!.visible = on
  }

  /** Eyes out: the glints go and, with `all`, the eyes too. */
  private dim(view: EnemyView, all = false): void {
    for (const look of [view.calm, view.enraged]) {
      for (const part of look?.children ?? []) {
        if (part.name === '' && (all || view.glints.includes(part as THREE.Mesh))) {
          part.visible = false
        }
      }
    }
  }

  private pose(d: Dying, dt: number): void {
    const { view, enemy } = d
    const space = this.space!
    const skin = view.skin
    view.group.position.set(space.toWorldXZ(enemy.x), 0, space.toWorldXZ(enemy.z))
    view.group.rotation.y = enemy.facing
    view.group.scale.setScalar(d.h)
    if (view.enraged) {
      const phase = activeDef(enemy.mind, enemy.def) !== enemy.def
      view.enraged.visible = phase
      view.calm.visible = !phase
    }
    skin.skinGlow.value = 0
    skin.skinPale.value = 0
    skin.skinCrust.value = 0
    skin.skinTintAmount.value = enemy.hitAge <= FLASH_TICKS ? 1 : 0
    // Chilli oil: whatever killed it, a burning body chars.
    skin.skinChar.value = enemy.mind.burn > 0 ? 0.75 : 0
    view.body.visible = true
    view.body.rotation.set(0, 0, 0)
    view.body.position.y = 0
    view.puddle.visible = true

    if (d.look === 'wither') this.wither(d)
    else if (this.still) this.sink(d)
    else if (d.look === 'melt') this.melt(d, dt)
    else if (d.look === 'burst') this.burst(d)
    else if (d.look === 'keel') this.keel(d)
    else this.setToSalt(d)
    // A body rearing, keeling or swelling as it goes is held under the ceiling as a living one is.
    fitUnder(view, headroom(enemy.def, space.ceilingY))
  }

  /** Brine: it draws in on itself and leaves a dry husk. No pool, no pieces. */
  private wither(d: Dying): void {
    const { view, age: t } = d
    const u = smooth(clamp(t / (0.75 * d.k)))
    const jitter = this.still ? 0 : Math.sin(t * 60) * 0.05 * (1 - u)
    view.body.scale.set(1 - u * 0.5 + jitter, Math.max(0.2, 1.15 - u * 0.95), 1 - u * 0.5)
    view.body.rotation.y = u * 0.9 * d.side
    view.skin.skinPale.value = 0.45 + 0.25 * u
    view.skin.skinCrust.value = u * 0.8
    view.puddle.visible = false
    this.seat(view)
    this.dim(view)
    if (u >= 1) d.done = true
  }

  /**
   * Reduced motion: whatever the death, the body sinks into its pool, with no
   * shake and no pieces, and a burst's ring fades where it would have reached.
   */
  private sink(d: Dying): void {
    const { view, age: t } = d
    const boss = d.enemy.def.id === 'matriarch'
    const u = smooth(span(t, 0, (boss ? 1.1 : 0.7) * d.k))
    view.body.scale.set(lerp(1, 1.22, u), Math.max(0.04, lerp(1, 0.04, u)), lerp(1, 1.12, u))
    this.seat(view)
    view.skin.skinPale.value = 0.5 * u
    if (d.look === 'salt') view.skin.skinStone.value = u
    else view.skin.skinMelt.value = span(u, 0.18, 0.98)
    view.puddle.scale.setScalar(this.reach(d) * (0.2 + 0.8 * out(u)))
    this.shadow(view, u < 0.5)
    this.dim(view, u > 0.45)
    if (!d.turned) {
      d.turned = true
      this.beat(d.look === 'burst' ? 'pop' : d.look === 'keel' ? 'thud' : 'crumble', boss, d.enemy)
    }
    if (u >= 1) {
      view.body.visible = false
      this.shadow(view, false)
      d.done = true
    }
  }

  /** How far its pool spreads, in the body's own heights. */
  private reach(d: Dying): number {
    return (d.view.puddle.userData.radius as number) * 0.88
  }

  /** Salt foams over it, holes eat through the skin and it sinks into its pool. */
  private melt(d: Dying, dt: number): void {
    const { view, enemy, age: t, k } = d
    const boss = enemy.def.id === 'matriarch'
    const total = (boss ? 0.75 : 0.88) * k
    const a = span(t, 0, 0.1 * k)
    const u = span(t, 0.1 * k, total)
    const shake = (1 - u) * a
    const sag = smooth(u)
    const body = view.body
    body.scale.set(
      lerp(1 - 0.12 * a, 1.22, sag) + Math.sin(t * 41) * 0.07 * shake,
      Math.max(0.04, lerp(1 + 0.28 * a, 0.04, sag)),
      lerp(1 - 0.08 * a, 1.12, sag) + Math.sin(t * 33 + 1) * 0.06 * shake,
    )
    body.rotation.z = Math.sin(t * 29) * 0.16 * shake
    body.rotation.y = Math.sin(t * 23) * 0.2 * shake
    this.seat(view)
    view.skin.skinPale.value = 0.55 * u
    view.skin.skinMelt.value = span(u, 0.18, 0.98)
    view.puddle.scale.setScalar(this.reach(d) * (0.2 + 0.8 * out(u)))
    this.shadow(view, u < 0.5)
    this.dim(view, u > 0.45)
    d.owed += dt * (boss ? 190 : 60 + enemy.def.height * 90) * (u < 0.85 ? 1 : 0)
    const n = Math.floor(d.owed)
    d.owed -= n
    this.froth(d, n, 0.1 + d.h * 0.035)
    if (u >= 1) {
      body.visible = false
      this.shadow(view, false)
      this.fleck(d, boss ? 26 : 9)
      d.done = true
    }
  }

  /** It swells and flies apart into lumps, each leaving a splat. */
  private burst(d: Dying): void {
    const { view, enemy, age: t } = d
    const id = enemy.def.id
    const boss = id === 'matriarch'
    const harder = enemy.mind.gibbed ? 1.5 : 1
    const body = view.body
    const pre = boss ? 0.8 : 0.07 * d.k
    if (boss) {
      // She goes in three: two ruptures, then the rest of her.
      const at = [0.02, 0.42]
      while (d.ruptures < 2 && t >= at[d.ruptures]) {
        d.ruptures++
        this.throwBits(d, 'lump', 22, 0.26, 6, 7)
        this.beat('pop', true, enemy)
      }
    }
    if (t < pre) {
      const u = t / pre
      const jolt = boss ? Math.max(0, 1 - (t % 0.4) / 0.2) : u
      body.scale.setScalar(1 + (boss ? 0.22 : 0.28) * jolt)
      if (boss) body.scale.y *= 1 - 0.55 * smooth(u)
      body.rotation.z = boss ? Math.sin(t * 37) * 0.1 : 0
      this.seat(view)
      view.skin.skinTintAmount.value = Math.max(
        view.skin.skinTintAmount.value,
        boss ? (jolt > 0.85 ? 0.45 : 0) : 0.35 * u,
      )
      view.puddle.scale.setScalar(this.reach(d) * 0.4 * (boss ? 1 + u : 1))
      return
    }
    if (!d.turned) {
      d.turned = true
      const count = boss
        ? 46
        : id === 'clutch'
          ? 16
          : Math.round((16 + enemy.def.height * 20) * harder)
      const size = boss ? 0.34 : 0.12 + d.h * 0.048
      this.throwBits(
        d,
        'lump',
        count,
        size,
        4.2 * harder * (boss ? 1.5 : 1),
        6.2 * Math.sqrt(harder),
      )
      this.beat('pop', boss || harder > 1, enemy)
    }
    const u = clamp((t - pre) / 0.35)
    view.puddle.scale.setScalar(this.reach(d) * (0.35 + 0.45 * out(u)))
    this.shadow(view, false)
    const shell = (view.enraged?.visible ? view.enraged : view.calm).children.find(
      (m) => m.name === 'shell',
    )
    if (!shell || boss) {
      body.visible = false
      if (u >= 1) d.done = true
      return
    }
    // The one part that does not burst: it hops, rocks and lies there empty.
    for (const part of view.calm.children) part.visible = part === shell
    const v = clamp((t - pre) / 0.7)
    // It ends on its side and lower than it lived, so no one takes it for a Shellback.
    body.scale.set(1 - 0.22 * v, 0.8 - 0.22 * v, 1 - 0.22 * v)
    body.rotation.z = d.side * (1.95 * out(clamp(v * 1.6)) + Math.sin(v * 14) * 0.22 * (1 - v))
    this.seat(view)
    body.position.y += Math.max(0, Math.sin(clamp(v * 1.7) * Math.PI)) * 0.4
    if (v >= 1) d.done = true
  }

  /** It rears, flips onto its back, lands with a thud and salts over. */
  private keel(d: Dying): void {
    const { view, enemy, age: t, k } = d
    const boss = enemy.def.id === 'matriarch'
    const body = view.body
    const rear = span(t, 0, 0.16 * k)
    const flip = span(t, 0.16 * k, 0.5 * k)
    const land = span(t, 0.5 * k, 0.72 * k)
    const sink = smooth(span(t, 0.6 * k, 1.35 * k))
    const up = out(rear) * (1 - flip)
    body.rotation.set(0.55 * up, d.side * 0.5 * smooth(flip), d.side * 2.75 * smooth(flip))
    const squash = land > 0 && land < 1 ? Math.sin(land * Math.PI) * 0.3 : 0
    // One last shudder as it lies there, then nothing.
    const twitch = Math.sin(span(t, 0.8 * k, 0.95 * k) * Math.PI * 3) * 0.07 * (1 - sink)
    body.scale.set(
      (1 - 0.1 * up + squash * 0.6) * (1 + sink * 0.22),
      (1 + 0.3 * up - squash + twitch) * (1 - sink * 0.8),
      (1 - 0.1 * up + squash * 0.3) * (1 + sink * 0.08),
    )
    this.seat(view)
    body.position.y += Math.sin(flip * Math.PI) * 0.45
    if (flip >= 1 && !d.turned) {
      d.turned = true
      this.throwBits(d, 'lump', boss ? 20 : 7, 0.06 + d.h * 0.015, 2.6, 2.6)
      this.beat('thud', boss || enemy.def.height > 0.7, enemy)
    }
    view.skin.skinCrust.value = sink * 0.75
    view.skin.skinPale.value = sink * 0.3
    view.puddle.visible = flip >= 1
    view.puddle.scale.setScalar(this.reach(d) * (0.3 + 0.75 * out(sink)))
    this.dim(view)
    if (sink >= 1) d.done = true
  }

  /** It sets hard where it stands, and falls to grains. */
  private setToSalt(d: Dying): void {
    const { view, enemy, age: t, k } = d
    const boss = enemy.def.id === 'matriarch'
    const body = view.body
    const set = span(t, 0.05, 0.05 + 0.24 * k)
    const at = boss ? 1.15 : 0.16 + 0.42 * k
    if (t < at) {
      const a = out(span(t, 0, 0.14 * k))
      body.rotation.set(0.42 * a, 0.35 * a * d.side, 0.16 * a * d.side)
      body.scale.set(1 - 0.08 * a, 1 + 0.18 * a, 1 - 0.06 * a)
      // It shivers once just before it goes.
      const crack = span(t, at - 0.12, at)
      body.rotation.z += Math.sin(t * 120) * 0.035 * crack
      this.seat(view)
      view.skin.skinStone.value = set * 1.15
      view.puddle.visible = false
      this.dim(view, set > 0.8)
      if (set >= 1 && !d.turned) {
        d.turned = true
        this.beat('set', boss, enemy)
      }
      return
    }
    const count = boss ? 170 : Math.round(36 + enemy.def.height * 44)
    this.throwBits(d, 'salt', count, 0.05 + d.h * 0.022, 2.1, 2.2)
    this.beat('crumble', boss, enemy)
    body.visible = false
    this.shadow(view, false)
    view.puddle.material = this.pool('salt', RAMPS.salt[3])
    view.puddle.scale.setScalar(this.reach(d) * 0.9)
    d.done = true
  }
}
