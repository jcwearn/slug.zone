import * as THREE from 'three'
import type { Enemy } from './enemy.ts'
import { PALE } from './definitions.ts'
import type { EnemyDef } from './types.ts'
import { lightMaterial } from '../world/lighting.ts'

/**
 * Low-poly slug bodies with a wet, flat-shaded look.
 *
 * Built from primitives in code rather than loaded as models: no assets to
 * host, and the shapes stay chunky enough to read at 320x200, where a detailed
 * mesh would just be mush.
 *
 * Geometries and materials are shared per enemy TYPE, not per instance -- a
 * room with a dozen Grubs should be a dozen transforms, not a dozen uploads.
 */

const shared = new Map<string, { geo: THREE.BufferGeometry[]; mats: THREE.Material[] }>()

const skinMaterial = (color: number) =>
  lightMaterial(new THREE.MeshLambertMaterial({ color, flatShading: true }), 'body')

function palette(def: EnemyDef) {
  let entry = shared.get(def.id)
  if (!entry) {
    entry = {
      geo: [
        new THREE.SphereGeometry(0.5, 7, 5),
        new THREE.SphereGeometry(0.115, 6, 5),
        new THREE.SphereGeometry(0.048, 5, 4),
        new THREE.CylinderGeometry(0.038, 0.048, 0.42, 5),
        // A faceted dome for the Shellback's plating, and a wedge for the
        // Brute's shoulders. Both low enough to read as chunks at 320x200.
        new THREE.SphereGeometry(0.5, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2),
        new THREE.BoxGeometry(1, 1, 1),
      ],
      mats: [
        skinMaterial(def.color),
        skinMaterial(def.darkColor),
        skinMaterial(PALE),
        skinMaterial(0xf4f0dc),
        new THREE.MeshBasicMaterial({ color: 0x120c08 }),
      ],
    }
    shared.set(def.id, entry)
  }
  return entry
}

export interface EnemyView {
  group: THREE.Group
  /** Squashes on pain and collapses on death. */
  body: THREE.Group
  /**
   * Every part that turns white when hit and pale in brine, with the material
   * it wears otherwise.
   */
  skin: { mesh: THREE.Mesh; material: THREE.Material }[]
  /** The two eyeballs, placed by each shape's `Head`; `pupils` pairs by index. */
  eyes: THREE.Mesh[]
  /** The two pupils, swung by the googly pendulum below. */
  pupils: THREE.Mesh[]
  /** Pendulum state: angle from straight-down, and its velocity. */
  googlyAngle: number
  googlyVelocity: number
  /** Previous position, to derive the lateral motion that drives the swing. */
  lastX: number
  lastZ: number
  /**
   * Whether lastX/lastZ hold a real previous position yet.
   *
   * They start at 0,0 and the enemy does not, so differencing against them on
   * the first frame reports a velocity of the enemy's whole distance from the
   * origin divided by one tick -- a few hundred cells per second, which
   * catapults the pupils. The flag is the difference between "has not moved"
   * and "has no history".
   */
  seeded: boolean
}

/** How much of its size a brined creature keeps. */
export const BRINED_SCALE = 0.9
/** What a brined creature's colours are bleached toward, and how far. */
const BRINE_PALE = new THREE.Color(0xe4fbf6)
const BRINE_MIX = 0.45

/** One bleached copy of each material, made the first time it is needed. */
const bleachedCopies = new Map<THREE.Material, THREE.Material>()

function bleached(material: THREE.Material): THREE.Material {
  let copy = bleachedCopies.get(material)
  if (!copy) {
    // A clone drops the shader hook that reads the level's lamps, so the copy
    // is taught it again or a brined creature goes dark under one.
    const lit = material.clone() as THREE.MeshLambertMaterial
    lit.color.lerp(BRINE_PALE, BRINE_MIX)
    copy = lightMaterial(lit, 'body')
    bleachedCopies.set(material, copy)
  }
  return copy
}

/** Ticks a creature stays white after a hit. */
export const FLASH_TICKS = 2
/** One for every type: it is the same white, and never disposed per level. */
const HIT_WHITE = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false })

/**
 * Googly-eye pendulum.
 *
 * A real googly eye is a disc that hangs at the bottom of its dome and swings
 * when you move it, so it is a damped pendulum driven by the creature's own
 * lateral acceleration -- not a wobble on a timer, which reads as a twitch
 * rather than as weight.
 *
 * GRAVITY sets how insistently the pupil returns to the bottom, DAMPING how
 * quickly the swing dies, and DRIVE how hard the slug's movement throws it.
 */
const GOOGLY_GRAVITY = 34
const GOOGLY_DAMPING = 2.6
const GOOGLY_DRIVE = 7
/** How far the pupil sits from the eyeball's centre. */
const PUPIL_ORBIT = 0.055
/**
 * How far the pupil may swing from straight-down, in radians.
 *
 * Past roughly this the pupil is climbing the side of the eyeball, and without
 * a limit a big enough impulse sends it right over the top and spinning, which
 * reads as broken rather than funny. Exported so the test asserts the actual
 * bound rather than a number copied from here.
 */
export const GOOGLY_LIMIT = 1.35

/**
 * The body, minus the eyes.
 *
 * A separate builder per shape rather than one slug rescaled, because scale
 * and colour alone make a big brown Grub and a small green one. What has to
 * differ is the outline: at 320x200 through fog, the silhouette is very nearly
 * all the player gets.
 *
 * Every shape returns where its eyes belong, because the eyes are the one
 * thing they all share -- they are the joke, and a slug without them is not
 * one.
 */
interface Head {
  /** Eye height and forward offset, in the body's own local units. */
  y: number
  z: number
  /** Half the distance between the two eyes. */
  spread: number
  scale: number
}

function buildBody(
  def: EnemyDef,
  body: THREE.Group,
  geo: THREE.BufferGeometry[],
  mats: THREE.Material[],
): Head {
  const [blobGeo, , , , domeGeo, boxGeo] = geo
  const [skin, dark] = mats

  switch (def.shape) {
    case 'bloat': {
      // Nearly spherical, and wider than it is tall. Reads as something you do
      // not want to be standing next to when it goes.
      const sac = new THREE.Mesh(blobGeo, skin)
      sac.scale.set(1.15, 1.0, 1.1)
      sac.position.y = 0.52
      body.add(sac)

      // Blisters, which is the only warning the player gets before the burst.
      for (const [bx, by, bz] of [
        [0.42, 0.75, -0.2],
        [-0.4, 0.62, 0.3],
        [0.1, 0.95, 0.35],
        [-0.2, 0.35, -0.45],
      ]) {
        const blister = new THREE.Mesh(blobGeo, dark)
        blister.scale.setScalar(0.3)
        blister.position.set(bx, by, bz)
        body.add(blister)
      }

      const foot = new THREE.Mesh(blobGeo, dark)
      foot.scale.set(1.1, 0.14, 1.05)
      foot.position.y = 0.07
      body.add(foot)
      return { y: 0.78, z: -0.72, spread: 0.2, scale: 1 }
    }

    case 'brute': {
      // Top-heavy: a hunched wedge of shoulders over a narrow foot, so it
      // reads as something that is about to come at you.
      const shoulders = new THREE.Mesh(boxGeo, skin)
      shoulders.scale.set(0.95, 0.6, 0.75)
      shoulders.position.set(0, 0.78, 0.08)
      shoulders.rotation.x = -0.18
      body.add(shoulders)

      const gut = new THREE.Mesh(blobGeo, dark)
      gut.scale.set(0.7, 0.55, 0.72)
      gut.position.y = 0.4
      body.add(gut)

      const snout = new THREE.Mesh(boxGeo, skin)
      snout.scale.set(0.5, 0.34, 0.5)
      snout.position.set(0, 0.72, -0.55)
      body.add(snout)

      // Stubby arms, because a charger needs something to charge with.
      for (const side of [-1, 1]) {
        const arm = new THREE.Mesh(boxGeo, dark)
        arm.scale.set(0.22, 0.5, 0.24)
        arm.position.set(side * 0.55, 0.6, -0.15)
        arm.rotation.z = side * 0.3
        body.add(arm)
      }

      const foot = new THREE.Mesh(blobGeo, dark)
      foot.scale.set(0.7, 0.12, 0.85)
      foot.position.y = 0.06
      body.add(foot)
      return { y: 0.95, z: -0.6, spread: 0.16, scale: 0.85 }
    }

    case 'matriarch': {
      // Read from the silhouette out. At 320x200 through fog the outline is
      // very nearly all the player gets, so the shape has to say "this one is
      // different" before any of the numbers do: a broad hooded plate over a
      // heavy body, wider at the shoulder than anything else in the game, on a
      // long low foot that puts the head high.
      const hood = new THREE.Mesh(domeGeo, dark)
      hood.scale.set(1.5, 1.05, 1.25)
      hood.position.set(0, 0.62, 0.16)
      body.add(hood)

      // A pale seam under the hood. It is the only bright line on her, so it
      // is what the eye follows round when the player is working out which way
      // she is facing -- which is the whole fight while the plating holds.
      const seam = new THREE.Mesh(blobGeo, skin)
      seam.scale.set(1.42, 0.14, 1.16)
      seam.position.set(0, 0.56, 0.16)
      body.add(seam)

      const shoulder = new THREE.Mesh(blobGeo, dark)
      shoulder.scale.set(1.28, 0.5, 1.0)
      shoulder.position.set(0, 0.4, 0.1)
      body.add(shoulder)

      // Sits high enough that the squash in `poseEnemy` cannot push it through
      // the floor. `render.test.ts` sweeps every state and every frame of the
      // death animation for exactly this, and caught it at -0.037.
      const foot = new THREE.Mesh(blobGeo, skin)
      foot.scale.set(1.05, 0.3, 1.5)
      foot.position.set(0, 0.22, -0.1)
      body.add(foot)

      const head = new THREE.Mesh(blobGeo, skin)
      head.scale.set(0.62, 0.5, 0.62)
      head.position.set(0, 0.6, -0.78)
      body.add(head)

      return { y: 0.78, z: -0.98, spread: 0.2, scale: 1.25 }
    }

    case 'shell': {
      // A snail. The dome IS the armour, and it faces the same way the
      // creature does -- so what you can see of the shell is exactly what is
      // protected, and the way round it is visible from across the room.
      const dome = new THREE.Mesh(domeGeo, dark)
      dome.scale.set(1.05, 1.15, 1.0)
      dome.position.set(0, 0.42, 0.1)
      body.add(dome)

      // A pale rim so the dome does not merge into the body in the dark.
      const rim = new THREE.Mesh(blobGeo, skin)
      rim.scale.set(1.0, 0.16, 0.95)
      rim.position.set(0, 0.4, 0.1)
      body.add(rim)

      const foot = new THREE.Mesh(blobGeo, skin)
      foot.scale.set(0.66, 0.3, 1.2)
      foot.position.set(0, 0.2, -0.15)
      body.add(foot)

      const neck = new THREE.Mesh(blobGeo, skin)
      neck.scale.set(0.4, 0.34, 0.5)
      neck.position.set(0, 0.34, -0.72)
      body.add(neck)
      return { y: 0.6, z: -0.86, spread: 0.13, scale: 0.85 }
    }

    default: {
      // An elongated blob rather than a sphere: slugs are longer than they are
      // wide, and the taper is what tells you which end is the head.
      const trunk = new THREE.Mesh(blobGeo, skin)
      trunk.scale.set(0.75, 0.62, 1.25)
      trunk.position.y = 0.45
      body.add(trunk)

      const hump = new THREE.Mesh(blobGeo, dark)
      hump.scale.set(0.56, 0.5, 0.6)
      hump.position.set(0, 0.62, 0.12)
      body.add(hump)

      const head = new THREE.Mesh(blobGeo, skin)
      head.scale.set(0.5, 0.44, 0.5)
      head.position.set(0, 0.44, -0.6)
      body.add(head)

      const foot = new THREE.Mesh(blobGeo, dark)
      foot.scale.set(0.8, 0.12, 1.3)
      foot.position.y = 0.08
      body.add(foot)
      return { y: 0.9, z: -0.66, spread: 0.155, scale: 1 }
    }
  }
}

export function buildEnemyView(def: EnemyDef): EnemyView {
  const { geo, mats } = palette(def)
  const [, eyeGeo, pupilGeo, stalkGeo] = geo
  const [, , pale, sclera, pupil] = mats

  const group = new THREE.Group()
  const body = new THREE.Group()
  group.add(body)
  const eyes: THREE.Mesh[] = []
  const pupils: THREE.Mesh[] = []

  const head = buildBody(def, body, geo, mats)

  // Eyestalks. Facing is -z, matching the player's forward convention.
  for (const side of [-1, 1]) {
    const stalk = new THREE.Mesh(stalkGeo, pale)
    stalk.position.set(side * (head.spread - 0.015), head.y - 0.2, head.z + 0.01)
    stalk.rotation.z = side * 0.22
    stalk.scale.setScalar(head.scale)
    body.add(stalk)

    // Big white eyeball with a loose dark pupil -- googly eyes.
    //
    // The originals were solid black spheres of radius 0.16 against a head of
    // radius 0.25, which read as two balloons stuck to a slug. Making them
    // white with a smaller pupil is what turns them into eyes, and letting the
    // pupil hang and swing is what makes them funny.
    const eye = new THREE.Mesh(eyeGeo, sclera)
    eye.position.set(side * head.spread, head.y, head.z)
    eye.scale.setScalar(head.scale)
    body.add(eye)
    eyes.push(eye)

    const iris = new THREE.Mesh(pupilGeo, pupil)
    // Parked at the eyeball's centre; poseEnemy swings it each frame. Slightly
    // forward of the eyeball so it never sinks inside it.
    iris.position.set(side * head.spread, head.y, head.z - 0.095 * head.scale)
    iris.scale.setScalar(head.scale)
    body.add(iris)
    pupils.push(iris)
  }

  // Not the pupils: two dark dots are what keep a white shape a face.
  const skin: EnemyView['skin'] = []
  body.traverse((part) => {
    if (part instanceof THREE.Mesh && !pupils.includes(part)) {
      skin.push({ mesh: part, material: part.material as THREE.Material })
    }
  })

  return {
    group,
    body,
    skin,
    eyes,
    pupils,
    googlyAngle: 0,
    googlyVelocity: 0,
    lastX: 0,
    lastZ: 0,
    seeded: false,
  }
}

/**
 * Pose the mesh for the enemy's current state.
 *
 * Slugs move by peristalsis, so the idle animation is a travelling squash
 * rather than a walk cycle -- there are no legs to swing.
 */
export function poseEnemy(
  view: EnemyView,
  enemy: Enemy,
  cellSize: number,
  roomHeight: number,
  dt = 0,
) {
  swingPupils(view, enemy, dt)

  const { def, mind } = enemy
  const scale = def.height * roomHeight

  view.group.position.set(enemy.x * cellSize, 0, enemy.z * cellSize)
  view.group.rotation.y = enemy.facing
  const brined = mind.brine > 0
  view.group.scale.setScalar(brined ? scale * BRINED_SCALE : scale)

  const lit = enemy.hitAge <= FLASH_TICKS
  for (const part of view.skin) {
    part.mesh.material = lit ? HIT_WHITE : brined ? bleached(part.material) : part.material
  }

  if (mind.state === 'dying' || mind.state === 'dead') {
    // Deflate into a puddle. `timer` counts down through dyingTime, so this
    // runs 0 -> 1 and then stays put once dead.
    //
    // Explicitly NO roll on Z. Rolling a flattened body about its own base
    // tips one end below y=0, and since the floor is a plane at exactly 0 the
    // corpse slices diagonally through it. Salted slugs shrivel rather than
    // topple anyway, so spreading outward while collapsing downward is both
    // the correct look and the one that cannot clip.
    const t =
      mind.state === 'dead' ? 1 : 1 - Math.max(0, mind.timer) / Math.max(def.dyingTime, 1e-6)
    // Brined ones draw in on themselves instead of spreading.
    const spread = brined ? 1 - t * 0.45 : 1 + t * 0.8
    view.body.scale.set(spread, Math.max(0.1, 1 - t * 0.9), spread * 1.1)
    view.body.rotation.z = 0
    view.body.position.y = 0
    return
  }

  view.body.rotation.z = 0

  if (enemy.shoveTime > 0) {
    // Flattened against the blow while it slides.
    view.body.scale.set(1.3, 0.72, 0.8)
    return
  }

  if (mind.state === 'pain') {
    // A hard flinch, so a hit reads even when it does not kill.
    view.body.scale.set(1.22, 0.78, 1.1)
    return
  }

  if (mind.state === 'attack') {
    // Rear up through the windup, which is the telegraph.
    const t = 1 - Math.max(0, mind.timer) / Math.max(def.attackWindup, 1e-6)
    view.body.scale.set(1 - t * 0.15, 1 + t * 0.35, 1 - t * 0.2)
    return
  }

  const moving = mind.state === 'chase'
  const speed = moving ? 7 : 2
  const amount = moving ? 0.12 : 0.045
  const wave = Math.sin(enemy.age * speed)
  view.body.scale.set(1 - wave * amount * 0.5, 1 + wave * amount, 1 + wave * amount * 0.4)
}

export function disposeEnemyMeshes() {
  for (const { geo, mats } of shared.values()) {
    for (const g of geo) g.dispose()
    for (const m of mats) m.dispose()
  }
  shared.clear()
  for (const m of bleachedCopies.values()) m.dispose()
  bleachedCopies.clear()
}

/**
 * Advance the googly pendulum and place the pupils.
 *
 * Driven by the slug's own lateral movement: `lateral` is its velocity
 * projected onto its right vector, so turning and strafing throw the pupils
 * sideways while charging straight at you barely moves them. That difference
 * is the whole joke.
 *
 * The first call only records the position: with no previous frame to
 * difference against there is no velocity, and inventing one from the origin
 * launches the pupils across the eyeball.
 */
function swingPupils(view: EnemyView, enemy: Enemy, dt: number): void {
  if (dt > 0 && view.seeded) {
    const vx = (enemy.x - view.lastX) / dt
    const vz = (enemy.z - view.lastZ) / dt

    // Right vector for the shared facing convention, forward = (-sin, -cos).
    const rightX = Math.cos(enemy.facing)
    const rightZ = -Math.sin(enemy.facing)
    const lateral = vx * rightX + vz * rightZ

    const acceleration =
      -GOOGLY_GRAVITY * Math.sin(view.googlyAngle) -
      GOOGLY_DAMPING * view.googlyVelocity -
      lateral * GOOGLY_DRIVE

    view.googlyVelocity += acceleration * dt
    view.googlyAngle += view.googlyVelocity * dt

    if (view.googlyAngle > GOOGLY_LIMIT) {
      view.googlyAngle = GOOGLY_LIMIT
      view.googlyVelocity = Math.min(0, view.googlyVelocity)
    } else if (view.googlyAngle < -GOOGLY_LIMIT) {
      view.googlyAngle = -GOOGLY_LIMIT
      view.googlyVelocity = Math.max(0, view.googlyVelocity)
    }
  }

  view.lastX = enemy.x
  view.lastZ = enemy.z
  view.seeded = true

  const offsetX = Math.sin(view.googlyAngle) * PUPIL_ORBIT
  const offsetY = -Math.cos(view.googlyAngle) * PUPIL_ORBIT

  for (let i = 0; i < view.pupils.length; i++) {
    const side = i === 0 ? -1 : 1
    const eye = view.eyes[i]
    const pupil = view.pupils[i]
    // A touch of phase difference between the two, so they do not move as one
    // rigid unit. Googly eyes never quite agree with each other.
    const skew = 1 + side * 0.12
    // Orbit scales with the eyeball, or a small eye's pupil swings out of it.
    pupil.position.x = eye.position.x + offsetX * skew * eye.scale.x
    pupil.position.y = eye.position.y + offsetY * eye.scale.x
  }
}
