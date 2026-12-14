import * as THREE from 'three'
import { LIME } from '../data/palette.ts'
import type { Arsenal } from './arsenal.ts'
import { LOWER_TIME } from './arsenal.ts'
import { WEAPONS } from './definitions.ts'
import type { WeaponDef } from './types.ts'
import { Crosshair } from '../ui/crosshair.ts'

/**
 * The weapon in the player's hands, plus the muzzle flash.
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
  /** The block sitting in the lobber's cradle, gone while it reloads. */
  private readonly loaded: THREE.Mesh
  private headSpeed = 0
  private readonly flash: THREE.Mesh
  private readonly crosshair = new Crosshair()
  private flashTimer = 0
  private kick = 0
  private recover = 0
  private readonly crank: THREE.Group

  constructor() {
    this.camera.position.set(0, 0, 0)
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.9))
    const key = new THREE.DirectionalLight(0xffffff, 1.1)
    key.position.set(-0.5, 1, 1)
    this.scene.add(key)

    this.shaker = buildSaltShaker()
    const grinder = buildGrinder()
    this.grinder = grinder.group
    this.crank = grinder.crank
    this.grinder.visible = false
    const sprinkler = buildSprinkler()
    this.sprinkler = sprinkler.group
    this.head = sprinkler.head
    this.sprinkler.visible = false
    this.melter = buildIceMelter()
    this.melter.visible = false
    const lobber = buildLobber()
    this.lobber = lobber.group
    this.loaded = lobber.block
    this.lobber.visible = false
    this.root.add(this.shaker, this.grinder, this.sprinkler, this.melter, this.lobber)

    // Bottom-right, angled in. The offsets are eyeballed against the 320x200
    // target -- at this resolution a few pixels is a large move.
    this.root.position.set(0.17, -0.2, -0.42)
    this.root.rotation.set(0, -0.22, 0.06)
    this.scene.add(this.root)

    // Small, additive, and depth-written rather than forced on top.
    //
    // The first version was a 0.12 opaque cream quad with depthTest off --
    // most of the weapon's own height -- so every shot painted a big pale
    // diamond straight over the gun instead of flashing at its muzzle.
    // Additive blending is what makes it read as light rather than a card.
    // One unit across, so the weapon's flash size is the scale.
    this.flash = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    )
    this.flash.visible = false
    // Parented to a weapon so it sits at that weapon's muzzle and rides the
    // recoil, instead of floating in front of both.
    this.shaker.add(this.flash)

    // Added to the scene, not to `root` -- the crosshair must stay dead centre
    // while the weapon sways, bobs and kicks around it.
    this.scene.add(this.crosshair.mesh)
  }

  onFire(def: WeaponDef): void {
    this.flashTimer = FLASH_TIME
    this.kick = def.recoil.kick
    this.recover = def.recoil.recover
    ;(this.flash.material as THREE.MeshBasicMaterial).color.setHex(def.flash.colour)
  }

  update(arsenal: Arsenal, dt: number, bobPhase: number, moving: boolean): void {
    this.shaker.visible = arsenal.current === 'saltshaker'
    this.grinder.visible = arsenal.current === 'grinder'
    this.sprinkler.visible = arsenal.current === 'sprinkler'
    this.melter.visible = arsenal.current === 'icemelter'
    this.lobber.visible = arsenal.current === 'saltlick'
    // Back in the cradle halfway through the cooldown, if there is one left.
    this.loaded.visible = arsenal.ammo.licks > 0 && arsenal.cooldown < WEAPONS.saltlick.cooldown / 2

    // The head winds up with the trigger and coasts down after it, so the
    // spin-up is seen as well as waited for.
    if (arsenal.current === 'sprinkler' && arsenal.spin > 0) {
      this.headSpeed = HEAD_SPEED * Math.min(1, arsenal.spin / WEAPONS.sprinkler.spinUp)
    } else {
      this.headSpeed *= Math.exp(-HEAD_DRAG * dt)
    }
    this.head.rotation.y += this.headSpeed * dt

    this.flashTimer = Math.max(0, this.flashTimer - dt)
    this.flash.visible = this.flashTimer > 0
    if (this.flash.visible) {
      // Follow whichever weapon is up, to that weapon's own muzzle.
      const [host, muzzle] =
        arsenal.current === 'grinder'
          ? [this.grinder, GRINDER_MUZZLE]
          : arsenal.current === 'sprinkler'
            ? [this.sprinkler, SPRINKLER_MUZZLE]
            : arsenal.current === 'icemelter'
              ? [this.melter, MELTER_MUZZLE]
              : arsenal.current === 'saltlick'
                ? [this.lobber, LOBBER_MUZZLE]
                : [this.shaker, SHAKER_MUZZLE]
      if (this.flash.parent !== host) host.add(this.flash)
      this.flash.position.copy(muzzle)

      // Fade out across the flash's life rather than blinking off, and vary
      // the size so repeated fire is not one sprite pulsing.
      const t = this.flashTimer / FLASH_TIME
      const mat = this.flash.material as THREE.MeshBasicMaterial
      mat.opacity = 0.9 * t
      const size = WEAPONS[arsenal.current].flash.size
      this.flash.scale.setScalar(size * (0.7 + (1 - t) * 0.6 + Math.random() * 0.25))
    }

    // Exponential, so a heavy kick snaps back fast at first and then settles.
    this.kick *= Math.exp(-this.recover * dt)

    const def = WEAPONS[arsenal.current]
    // One full turn over the cooldown, coming to rest as the weapon is ready.
    this.crank.rotation.y = def.crank ? (arsenal.cooldown / def.cooldown) * Math.PI * 2 : 0

    // Lowered fully at the bottom of a switch, back up when ready.
    let switchDrop = 0
    if (arsenal.phase === 'lowering') {
      switchDrop = 1 - Math.max(0, arsenal.timer) / LOWER_TIME
    } else if (arsenal.phase === 'raising') {
      const raise = WEAPONS[arsenal.current].raiseTime
      switchDrop = Math.max(0, arsenal.timer) / raise
    }

    const sway = moving ? Math.sin(bobPhase) * 0.012 : 0
    const bounce = moving ? Math.abs(Math.cos(bobPhase)) * 0.008 : 0

    this.root.position.x = 0.17 + sway
    this.root.position.y = -0.2 - switchDrop * 0.35 + bounce - this.kick * 0.02
    this.root.position.z = -0.42 + this.kick * 0.05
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

const FLASH_TIME = 0.06
/** Muzzle points in each weapon group's own local space. */
const SHAKER_MUZZLE = new THREE.Vector3(0, 0.14, 0)
const GRINDER_MUZZLE = new THREE.Vector3(0, 0.16, 0)
const SPRINKLER_MUZZLE = new THREE.Vector3(0, 0.12, -0.03)
const MELTER_MUZZLE = new THREE.Vector3(0, 0.1, -0.17)
const LOBBER_MUZZLE = new THREE.Vector3(0, 0.1, -0.08)
/** Radians a second at full spin, short of a turn per frame so it reads as turning. */
const HEAD_SPEED = 17
/** How fast the head loses that once the trigger is let go, per second. */
const HEAD_DRAG = 3

const metal = (color: number) => new THREE.MeshLambertMaterial({ color, flatShading: true })

/** A salt shaker: tapered body, domed perforated cap. */
function buildSaltShaker(): THREE.Group {
  const group = new THREE.Group()

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.19, 8), metal(0xe8e4d8))
  body.position.set(0, -0.02, 0)
  group.add(body)

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.05, 8), metal(0xb0b4bc))
  cap.position.set(0, 0.095, 0)
  group.add(cap)

  // Perforations, which are what make it read as a shaker rather than a bottle.
  const holeGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.012, 5)
  const holeMat = metal(0x2a2a2e)
  for (const [hx, hz] of [
    [0, 0],
    [0.02, 0.012],
    [-0.02, 0.012],
    [0.02, -0.012],
    [-0.02, -0.012],
  ]) {
    const hole = new THREE.Mesh(holeGeo, holeMat)
    hole.position.set(hx, 0.12, hz)
    group.add(hole)
  }

  group.rotation.x = -0.35
  return group
}

/** The Grinder: a twin-barrel pepper mill. */
function buildGrinder(): { group: THREE.Group; crank: THREE.Group } {
  const group = new THREE.Group()

  const wood = metal(0x6b4a2a)
  const left = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.26, 8), wood)
  left.position.set(-0.035, 0, 0)
  const right = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.26, 8), wood)
  right.position.set(0.035, 0, 0)
  group.add(left, right)

  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.035, 0.075), metal(0x8a8f98))
  collar.position.set(0, -0.06, 0)
  group.add(collar)

  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6), metal(0x3a3a40))
  knob.position.set(0, 0.15, 0)
  group.add(knob)

  // The arm is what makes a turn visible: a round knob spinning on its own
  // axis looks exactly like a still one.
  const crank = new THREE.Group()
  crank.position.set(0, 0.17, 0)
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.012, 0.014), metal(0x8a8f98))
  arm.position.set(0.04, 0, 0)
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.035, 0.02), metal(0xd8d0c0))
  handle.position.set(0.085, 0.016, 0)
  crank.add(arm, handle)
  group.add(crank)

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.09, 0.05), metal(0x4a3220))
  grip.position.set(0, -0.13, 0.02)
  grip.rotation.x = 0.25
  group.add(grip)

  group.rotation.x = -0.35
  return { group, crank }
}

/** The Sprinkler: a garden head with three bent arms on a brass pipe. */
function buildSprinkler(): { group: THREE.Group; head: THREE.Group } {
  const group = new THREE.Group()
  const brass = metal(0xc8a04a)
  const steel = metal(0x8a8f98)

  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.2, 8), brass)
  pipe.position.set(0, -0.01, 0)
  group.add(pipe)

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 8), steel)
  collar.position.set(0, 0.075, 0)
  group.add(collar)

  const hose = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.055), metal(0x2f7a3a))
  hose.position.set(0, -0.13, 0.015)
  hose.rotation.x = 0.25
  group.add(hose)

  const head = new THREE.Group()
  head.position.set(0, 0.11, 0)
  group.add(head)

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.035, 8), brass)
  head.add(hub)

  const armGeo = new THREE.BoxGeometry(0.075, 0.014, 0.016)
  const nozzleGeo = new THREE.BoxGeometry(0.018, 0.022, 0.034)
  const blue = metal(0x6fb8d8)
  for (let i = 0; i < 3; i++) {
    const arm = new THREE.Group()
    arm.rotation.y = (i * Math.PI * 2) / 3
    const bar = new THREE.Mesh(armGeo, steel)
    bar.position.set(0.05, 0, 0)
    // Bent across the arm, which is what makes a turn read as a turn.
    const nozzle = new THREE.Mesh(nozzleGeo, blue)
    nozzle.position.set(0.09, 0.003, -0.012)
    arm.add(bar, nozzle)
    head.add(arm)
  }

  // Tipped toward the eye far enough to see the arms go round, not edge-on.
  group.rotation.x = 0.2
  return { group, head }
}

/** The Ice Melter: a pump sprayer, a squat jug with a long wand. */
function buildIceMelter(): THREE.Group {
  const group = new THREE.Group()
  const jug = metal(0x2fb8aa)
  const steel = metal(0x8a8f98)

  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.13, 10), jug)
  tank.position.set(0, -0.045, 0.01)
  group.add(tank)

  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.028, 10), metal(0xe4fbf6))
  band.position.set(0, -0.045, 0.01)
  group.add(band)

  const pump = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.07, 6), steel)
  pump.position.set(0, 0.05, 0.03)
  group.add(pump)
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.016, 0.022), metal(0x1d4a46))
  handle.position.set(0, 0.088, 0.03)
  group.add(handle)

  // Points away from the eye, which is what no other weapon's outline does.
  const wand = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 0.17), steel)
  wand.position.set(0, 0.095, -0.07)
  group.add(wand)
  const nozzle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.032, 0.035), jug)
  nozzle.position.set(0, 0.097, -0.165)
  group.add(nozzle)

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.07, 0.05), metal(0x1d4a46))
  grip.position.set(0, -0.14, 0.015)
  grip.rotation.x = 0.25
  group.add(grip)

  group.rotation.x = 0.08
  return group
}

/** The lick lobber: a block of salt in an iron cradle on a short wooden stock. */
function buildLobber(): { group: THREE.Group; block: THREE.Mesh } {
  const group = new THREE.Group()
  const iron = metal(0x55585f)
  const wood = metal(0x6b4a2a)

  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.22), wood)
  stock.position.set(0, -0.03, 0.01)
  group.add(stock)

  // Two cheeks holding the block, which is what no other weapon's outline has.
  const cheekGeo = new THREE.BoxGeometry(0.018, 0.085, 0.13)
  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(cheekGeo, iron)
    cheek.position.set(side * 0.068, 0.02, -0.04)
    group.add(cheek)
  }

  const block = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.095, 0.095), metal(0xf0c4b4))
  block.position.set(0, 0.055, -0.05)
  block.rotation.y = 0.12
  group.add(block)

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.09, 0.05), metal(0x4a3220))
  grip.position.set(0, -0.11, 0.05)
  grip.rotation.x = 0.25
  group.add(grip)

  group.rotation.x = 0.12
  return { group, block }
}

export const VIEWMODEL_ACCENT = LIME
