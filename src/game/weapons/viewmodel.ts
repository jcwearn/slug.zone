import { SPRINT_CARRY, SPRINT_LIFT, SPRINT_SWAY } from '../player/sprint.ts'
import * as THREE from 'three'
import { definition, LOWER_TIME, weaponOf, type Arsenal } from './arsenal.ts'
import type { WeaponDef } from './types.ts'
import { Crosshair } from '../ui/crosshair.ts'
import { UNQUANTISED_LAYER } from '../engine/renderer.ts'
import { skinTexture } from '../engine/textures.ts'
import { bursts, BURSTS } from './shotlight.ts'
import { buildHand, type Grip } from './hand.ts'
import {
  buildGrinder,
  buildLobber,
  buildMelter,
  buildSaw,
  buildShaker,
  buildSprinkler,
  TOOTH_PITCH,
  type Skin,
} from './models.ts'

/**
 * The weapon in the player's hand, plus the muzzle flash.
 *
 * Drawn in its own scene with its own camera rather than parented to the world
 * camera. Two reasons, both of which bite the parented approach: world fog
 * would tint the weapon as though it were metres away, and a weapon close
 * enough to fill the corner of the screen clips through walls the moment you
 * stand next to one.
 */

export class Viewmodel {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(60, 320 / 200, 0.01, 10)

  private readonly root = new THREE.Group()
  private readonly shaker: THREE.Group
  private readonly grinder: THREE.Group
  private readonly sprinkler: THREE.Group
  private readonly head: THREE.Group
  private readonly melter: THREE.Group
  private readonly lobber: THREE.Group
  private readonly saw: THREE.Group
  private readonly chain: THREE.Group
  private chainSpeed = 0
  private chainPhase = 0
  private buzz = 0
  /** The block sitting in the lobber's cradle, gone while it reloads. */
  private readonly loaded: THREE.Mesh
  private headSpeed = 0
  private readonly flash: THREE.Mesh
  private readonly crosshair = new Crosshair()
  private flashTimer = 0
  private kick = 0
  private recover = 0
  private readonly crank: THREE.Group

  private readonly ambient = new THREE.AmbientLight(0xffffff, 1.4)
  private readonly key = new THREE.DirectionalLight(0xffffff, 1.8)
  /** The lamp light under the player the hand has settled to, so a step into a pool is not a cut. */
  private seen: [number, number, number] = [0.5, 0.5, 0.5]

  /**
   * The hand stands in the light of the floor under the player: `lamps` is what the baked grid
   * holds there, per channel. Picture only; it eases over about a tenth of a second.
   */
  lightFrom(lamps: readonly [number, number, number]): void {
    const [r, g, b] = lamps.map((c, i) => (this.seen[i] += (c - this.seen[i]) * 0.12))
    const lift = (c: number) => 0.5 + 0.55 * Math.min(1.25, c)
    this.key.color.setRGB(lift(r), lift(g), lift(b))
    const warm = (c: number) => 0.62 + 0.3 * Math.min(1, c)
    this.ambient.color.setRGB(warm(r), warm(g), warm(b))
  }

  constructor() {
    this.camera.position.set(0, 0, 0)
    this.scene.add(this.ambient)
    const key = this.key
    key.position.set(-0.5, 1, 1)
    this.scene.add(key)

    const skin = skins()
    this.shaker = buildShaker(skin)
    const grinder = buildGrinder(skin)
    this.grinder = grinder.group
    this.crank = grinder.crank
    this.grinder.visible = false
    const sprinkler = buildSprinkler(skin)
    this.sprinkler = sprinkler.group
    this.head = sprinkler.head
    this.sprinkler.visible = false
    this.melter = buildMelter(skin)
    this.melter.visible = false
    const lobber = buildLobber(skin)
    this.lobber = lobber.group
    this.loaded = lobber.block
    this.lobber.visible = false
    const saw = buildSaw(skin)
    this.saw = saw.group
    this.chain = saw.chain
    this.saw.visible = false
    // Longer than any gun, so smaller than its model, or the bar fills the view.
    this.saw.scale.setScalar(0.62)
    const weapons = [this.shaker, this.grinder, this.sprinkler, this.melter, this.lobber, this.saw]
    // How far each is tipped, and lifted where its grip would sit under the bar
    // or its head would show edge-on.
    const tilts = [-0.35, -0.35, 0.55, 0.3, 0.12, 0.8]
    const lifts = [0, 0, -0.02, -0.012, 0.05, -0.03]
    // The saw is turned so its bar leans in towards the middle, as a chainsaw
    // held low is seen from behind; every gun is turned the other way by the root.
    const yaws = [0, 0, 0, 0, 0, 0.3]
    const ids = ['saltshaker', 'grinder', 'sprinkler', 'icemelter', 'saltlick', 'saltsaw']
    weapons.forEach((weapon, i) => {
      weapon.rotation.x = tilts[i]
      weapon.rotation.y = yaws[i]
      weapon.position.y = lifts[i]
      if (ids[i] === 'saltsaw') weapon.position.x = -0.08
      weapon.add(buildHand(GRIPS[ids[i]], skin))
      if (ids[i] === 'saltsaw') {
        // The right hand's shape mirrored into a left hand, rolled so its forearm
        // comes in from the left, and laid over the top handle's bar.
        const left = buildHand(GRIPS.saltsawLeft, skin)
        left.scale.x = -1
        left.rotation.z = -0.6
        left.position.set(-0.06, -0.022, -0.05)
        weapon.add(left)
      }
    })
    this.root.add(...weapons)

    // Bottom-right, angled in. The offsets are eyeballed against the 320x200
    // target -- at this resolution a few pixels is a large move.
    this.root.position.set(ROOT_X, ROOT_Y, ROOT_Z)
    this.root.rotation.set(0, -0.22, 0.06)
    this.scene.add(this.root)

    // Small, additive, and depth-tested rather than forced on top.
    //
    // The first version was a 0.12 opaque cream quad with depthTest off --
    // most of the weapon's own height -- so every shot painted a big pale
    // diamond straight over the gun instead of flashing at its muzzle.
    // Normal blending: the painted burst is three flat tones, and added to the
    // picture they would wash to white instead of keeping the weapon's colour.
    // One unit across, so the weapon's flash size is the scale.
    this.flash = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
    )
    this.flash.visible = false
    this.flash.layers.set(UNQUANTISED_LAYER)
    // Parented to a weapon so it sits at that weapon's muzzle and rides the
    // recoil, instead of floating in front of both.
    this.shaker.add(this.flash)

    // Added to the scene, not to `root` -- the crosshair must stay dead centre
    // while the weapon sways, bobs and kicks around it.
    this.crosshair.mesh.layers.set(UNQUANTISED_LAYER)
    this.scene.add(this.crosshair.mesh)
  }

  /** The weapon and crosshair belong to play, not to a screen drawn over it. */
  showInPlay(visible: boolean): void {
    this.root.visible = visible
    this.crosshair.mesh.visible = visible
  }

  /** The painted bursts of each weapon, built the first time it fires. */
  private readonly painted = new Map<string, THREE.DataTexture[]>()
  private burst = 0
  private readonly facing = new THREE.Quaternion()

  onFire(def: WeaponDef): void {
    // The next of four bursts each shot, and the quad turned a step as well,
    // so no two in a row match. Counted, not drawn at random.
    this.burst++
    let set = this.painted.get(def.id)
    if (!set) this.painted.set(def.id, (set = bursts(def)))
    const material = this.flash.material as THREE.MeshBasicMaterial
    material.map = set[this.burst % BURSTS]
    material.needsUpdate = true
    // A weapon with no flash throws something else off instead.
    this.flashTimer = def.flash.size > 0 ? FLASH_TIME : 0
    this.kick = def.recoil.kick
    this.recover = def.recoil.recover
  }

  private muzzleOf(id: string): [THREE.Object3D, THREE.Vector3] {
    return id === 'grinder'
      ? [this.grinder, GRINDER_MUZZLE]
      : id === 'sprinkler'
        ? [this.sprinkler, SPRINKLER_MUZZLE]
        : id === 'icemelter'
          ? [this.melter, MELTER_MUZZLE]
          : id === 'saltlick'
            ? [this.lobber, LOBBER_MUZZLE]
            : [this.shaker, SHAKER_MUZZLE]
  }

  private readonly sightPoint = new THREE.Vector3()

  /**
   * Where the muzzle of the weapon in hand is in the WORLD scene: the point
   * `depth` ahead of `camera` that lies on the same screen spot. A shot's
   * grains start here so they leave the barrel the flash is drawn at, rather
   * than somewhere else on the screen. Picture only: the shot's own line, and
   * what it hits, start where they always did.
   */
  sight(
    arsenal: Arsenal,
    camera: THREE.PerspectiveCamera,
    depth: number,
    out: THREE.Vector3,
  ): THREE.Vector3 {
    const [host, muzzle] = this.muzzleOf(arsenal.current)
    host.updateWorldMatrix(true, false)
    this.camera.updateMatrixWorld()
    camera.updateMatrixWorld()
    this.sightPoint.copy(muzzle).applyMatrix4(host.matrixWorld).project(this.camera)
    out.set(this.sightPoint.x, this.sightPoint.y, 0.5).unproject(camera)
    return out.sub(camera.position).setLength(depth).add(camera.position)
  }

  update(arsenal: Arsenal, dt: number, bobPhase: number, moving: boolean, stride = 0): void {
    this.shaker.visible = arsenal.current === 'saltshaker'
    this.grinder.visible = arsenal.current === 'grinder'
    this.sprinkler.visible = arsenal.current === 'sprinkler'
    this.melter.visible = arsenal.current === 'icemelter'
    this.lobber.visible = arsenal.current === 'saltlick'
    this.saw.visible = arsenal.current === 'saltsaw'
    // Back in the cradle halfway through the cooldown, if there is one left.
    this.loaded.visible =
      arsenal.ammo.licks > 0 && arsenal.cooldown < weaponOf(arsenal, 'saltlick').cooldown / 2

    // The head winds up with the trigger and coasts down after it, so the
    // spin-up is seen as well as waited for.
    if (arsenal.current === 'sprinkler' && arsenal.spin > 0) {
      this.headSpeed =
        HEAD_SPEED * Math.min(1, arsenal.spin / weaponOf(arsenal, 'sprinkler').spinUp)
    } else {
      this.headSpeed *= Math.exp(-HEAD_DRAG * dt)
    }
    this.head.rotation.y += this.headSpeed * dt

    // The chain idles at a crawl, comes up with the trigger and drops back to the crawl when it is let go.
    if (arsenal.current === 'saltsaw') {
      const revs =
        arsenal.spin > 0 ? Math.min(1, arsenal.spin / weaponOf(arsenal, 'saltsaw').spinUp) : 0
      this.chainSpeed = CHAIN_IDLE + (CHAIN_SPEED - CHAIN_IDLE) * revs
    }
    this.chainPhase = (this.chainPhase + this.chainSpeed * dt) % TOOTH_PITCH
    this.chain.position.z = this.chainPhase

    this.flashTimer = Math.max(0, this.flashTimer - dt)
    this.flash.visible = this.flashTimer > 0
    if (this.flash.visible) {
      // Follow whichever weapon is up, to that weapon's own muzzle.
      const [host, muzzle] = this.muzzleOf(arsenal.current)
      if (this.flash.parent !== host) host.add(this.flash)
      this.flash.position.copy(muzzle)

      // Fade out across the flash's life rather than blinking off, and vary
      // the size so repeated fire is not one sprite pulsing.
      const t = this.flashTimer / FLASH_TIME
      const mat = this.flash.material as THREE.MeshBasicMaterial
      const def = definition(arsenal)
      // Held at full for the first part of its life, then a step down: three flat tones
      // should not fade through all the shades between them.
      mat.opacity = t > 0.4 ? 1 : 0.6
      this.flash.scale.setScalar(
        def.flash.size * (def.automatic ? 2.6 : 3.1) * (0.8 + (1 - t) * 0.35),
      )
      // Face the camera whatever the weapon's pose, then turn by the burst's own step.
      host.getWorldQuaternion(this.facing).invert()
      this.flash.quaternion.copy(this.facing)
      this.flash.rotateZ(this.burst * 1.1)
    }

    // Exponential, so a heavy kick snaps back fast at first and then settles.
    this.kick *= Math.exp(-this.recover * dt)

    const def = definition(arsenal)
    // One full turn over the cooldown, coming to rest as the weapon is ready.
    this.crank.rotation.y = def.crank ? (arsenal.cooldown / def.cooldown) * Math.PI * 2 : 0

    // Lowered fully at the bottom of a switch, back up when ready.
    let switchDrop = 0
    if (arsenal.phase === 'lowering') {
      switchDrop = 1 - Math.max(0, arsenal.timer) / LOWER_TIME
    } else if (arsenal.phase === 'raising') {
      const raise = definition(arsenal).raiseTime
      switchDrop = Math.max(0, arsenal.timer) / raise
    }

    // A sprint swings the weapon wider and slower than the walk, at half its beat, and carries it lower.
    const walkSway = Math.sin(bobPhase) * 0.012
    const walkBounce = Math.abs(Math.cos(bobPhase)) * 0.008
    const sprintSway = Math.sin(bobPhase / 2) * SPRINT_SWAY
    const sprintBounce = Math.abs(Math.cos(bobPhase / 2)) * SPRINT_LIFT - SPRINT_CARRY
    const sway = moving ? walkSway + (sprintSway - walkSway) * stride : 0
    const bounce = moving ? walkBounce + (sprintBounce - walkBounce) * stride : 0

    // The engine shakes the whole saw, more as it revs. Picture only.
    this.buzz += dt * 70
    const shake =
      arsenal.current === 'saltsaw'
        ? (0.0015 + 0.004 * ((this.chainSpeed - CHAIN_IDLE) / (CHAIN_SPEED - CHAIN_IDLE))) *
          Math.sin(this.buzz)
        : 0
    this.root.position.x = ROOT_X + sway + shake
    this.root.position.y = ROOT_Y - switchDrop * 0.4 + bounce - this.kick * 0.02 - shake * 0.7
    this.root.position.z = ROOT_Z + this.kick * 0.05
    this.root.rotation.x = this.kick * 0.16
  }

  dispose(): void {
    this.crosshair.dispose()
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose()
        const mat = obj.material
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
        else mat.dispose()
      }
    })
  }
}

const FLASH_TIME = 0.085
/** Where the weapon is held: high enough that the hand stands on the status bar. */
const ROOT_X = 0.165
const ROOT_Y = -0.045
const ROOT_Z = -0.42
/** Muzzle points in each weapon group's own local space. */
const SHAKER_MUZZLE = new THREE.Vector3(0, 0.14, 0)
const GRINDER_MUZZLE = new THREE.Vector3(0, 0.16, 0)
const SPRINKLER_MUZZLE = new THREE.Vector3(0, 0.12, -0.03)
const MELTER_MUZZLE = new THREE.Vector3(0, 0.122, -0.18)
const LOBBER_MUZZLE = new THREE.Vector3(0, 0.1, -0.08)
/** How fast the saw's chain runs along its bar, model units a second. */
/** A step of a quarter pitch a frame or less, or the teeth strobe instead of travelling. */
const CHAIN_IDLE = 0.08
const CHAIN_SPEED = 0.55
/** Radians a second at full spin, short of a turn per frame so it reads as turning. */
const HEAD_SPEED = 17
/** How fast the head loses that once the trigger is let go, per second. */
const HEAD_DRAG = 3

function skins(): Skin {
  const cache = new Map<string, THREE.Material>()
  return (key) => {
    let material = cache.get(key)
    if (!material) {
      material = new THREE.MeshLambertMaterial({ map: skinTexture(key) })
      cache.set(key, material)
    }
    return material
  }
}

/** Where the hand closes on each weapon. */
export const GRIPS: Record<string, Grip> = {
  saltshaker: { x: 0, y: -0.065, z: 0, radius: 0.059 },
  grinder: { x: 0, y: -0.085, z: 0, radius: 0.064 },
  sprinkler: { x: 0, y: -0.06, z: 0, radius: 0.022 },
  icemelter: { x: 0, y: -0.07, z: 0.01, radius: 0.062 },
  saltlick: { x: 0, y: -0.12, z: 0.062, radius: 0.028 },
  /** The saw's rear handle, held by the right hand. */
  saltsaw: { x: 0.1, y: -0.3, z: 0.2, radius: 0.026 },
  /** The left hand's grip, at the origin: the hand is then moved onto the top handle. */
  saltsawLeft: { x: 0, y: 0, z: 0, radius: 0.024 },
}
