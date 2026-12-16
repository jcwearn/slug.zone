import * as THREE from 'three'
import type { Pickup } from './pickups.ts'
import type { ItemDef } from './types.ts'
import { itemModel } from './models.ts'
import { KEY_COLOURS, LIME, RAMPS } from '../data/palette.ts'

/**
 * An item on the floor: its painted model, spinning and bobbing over a glow in
 * its kind's colour. A keycard instead faces the player with a slow sway and
 * stands in a shaft of its colour, so it reads from down a corridor.
 *
 * The model is authored in a local space one unit tall sitting on y=0, and the
 * group is scaled by `def.height * roomHeight`. X and Z scale by cellSize and Y
 * does not -- the split `world/space.ts` exists to enforce.
 */

/** How far an item rises and falls, as a fraction of its own height. */
const BOB_HEIGHT = 0.22
const BOB_SPEED = 2.2
const SPIN_SPEED = 1.4
const SWAY = 0.45
const SWAY_SPEED = 1.3

/** Glow and shaft sizes, in world units. */
const GLOW_SIZE = 2
const GLOW_LIFT = 0.02
/** How far above the floor an opened chest holds what it paid, so the lowest point of a bob is clear of the box's rim. */
export const CHEST_HOVER = 1.15
/** Seconds an item takes to rise out of a crate as its lid opens. */
export const RISE_SECONDS = 0.4
const SHAFT_WIDTH = 0.8
const SHAFT_HEIGHT = 2.6

/** The colour under an item, which says what kind of thing it is. */
export function glowColour(def: ItemDef): number {
  switch (def.effect.kind) {
    case 'health':
      return KEY_COLOURS.red
    case 'armour':
      return KEY_COLOURS.blue
    case 'ammo':
      return RAMPS.salt[6]
    case 'weapon':
      return LIME
    case 'key':
      return KEY_COLOURS[def.effect.key]
    case 'perk':
      return RAMPS.lamp[5]
  }
}

/** White with its alpha falling away from 1 where `strength` says. */
function falloff(size: number, strength: (u: number, v: number) => number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const a = Math.max(0, Math.min(1, strength((x + 0.5) / size, (y + 0.5) / size)))
      data.set([255, 255, 255, Math.round(a * 255)], (y * size + x) * 4)
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}

const glowMap = falloff(32, (u, v) => (1 - Math.hypot(u - 0.5, v - 0.5) * 2) ** 1.4)
// Fades out towards the top.
const shaftMap = falloff(32, (_u, v) => (1 - v) ** 1.2)

const floorPlane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
const shaftTube = new THREE.CylinderGeometry(0.5, 0.5, 1, 12, 1, true).translate(0, 0.5, 0)

const lights = new Map<string, THREE.Material>()

/** Additive light of one colour, shaped by `map`. */
function light(colour: number, map: THREE.Texture, opacity: number): THREE.Material {
  const key = `${colour}:${map.id}:${opacity}`
  let material = lights.get(key)
  if (!material) {
    material = new THREE.MeshBasicMaterial({
      color: colour,
      map,
      opacity,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      // Fog would add its own green to the light, and the glow is what has to
      // be seen from down the corridor.
      fog: false,
    })
    lights.set(key, material)
  }
  return material
}

export interface PickupView {
  group: THREE.Group
  /** Spun and bobbed; the group itself carries the world position. */
  body: THREE.Group
  /** Lift that puts the body's lowest vertex on y=0. */
  restY: number
  glow: THREE.Mesh
  /** Keycards only. */
  shaft: THREE.Mesh | null
}

export function buildPickupView(def: ItemDef): PickupView {
  const group = new THREE.Group()
  const body = new THREE.Group()
  body.add(itemModel(def.id))
  group.add(body)

  // Lift measured from the geometry rather than guessed per item, so the
  // lowest vertex lands exactly on y=0. The floor is a plane at exactly 0 and
  // anything below it visibly slices through the ground.
  //
  // Measured once at build: rotating about Y cannot change a Y extent, so the
  // spin never invalidates it.
  body.updateMatrixWorld(true)
  const restY = -new THREE.Box3().setFromObject(body).min.y
  body.position.y = restY

  const colour = glowColour(def)
  const glow = new THREE.Mesh(floorPlane, light(colour, glowMap, 0.6))
  group.add(glow)

  let shaft: THREE.Mesh | null = null
  if (def.effect.kind === 'key') {
    shaft = new THREE.Mesh(shaftTube, light(colour, shaftMap, 0.42))
    group.add(shaft)
  }

  return { group, body, restY, glow, shaft }
}

/**
 * Spin or face the viewer, bob, and hide what has been collected.
 *
 * `age` rather than accumulated dt so two identical items dropped in the same
 * room stay in phase with each other and the whole floor pulses together.
 * `viewer` is the player, in grid units like the pickup.
 */
export function posePickup(
  view: PickupView,
  pickup: Pickup,
  cellSize: number,
  roomHeight: number,
  age: number,
  viewer: { x: number; z: number },
): void {
  view.group.visible = !pickup.taken
  if (pickup.taken) return

  const scale = pickup.def.height * roomHeight
  view.group.position.set(pickup.x * cellSize, 0, pickup.z * cellSize)
  view.group.scale.setScalar(scale)

  // Sizes in world units, so a tall item does not throw a bigger light.
  view.glow.scale.setScalar(GLOW_SIZE / scale)
  // Under a hovering item the floor disc would show as a coloured wedge across the open box.
  view.glow.visible = pickup.chest === undefined
  let plinth = pickup.chest === undefined ? 0 : CHEST_HOVER
  if (pickup.chest !== undefined && pickup.riseFrom !== undefined) {
    const t = Math.min(1, Math.max(0, (age - pickup.riseFrom) / RISE_SECONDS))
    plinth *= 1 - (1 - t) ** 2
  }
  view.glow.position.y = GLOW_LIFT / scale
  view.shaft?.scale.set(SHAFT_WIDTH / scale, SHAFT_HEIGHT / scale, SHAFT_WIDTH / scale)

  view.body.rotation.y =
    pickup.def.effect.kind === 'key'
      ? Math.atan2(viewer.x - pickup.x, viewer.z - pickup.z) + Math.sin(age * SWAY_SPEED) * SWAY
      : age * SPIN_SPEED
  // Shifted sine, so the trough of the bob is the resting height rather than
  // half a bob below it. A centred sine sinks every item into the floor for
  // half of every cycle.
  view.body.position.y =
    view.restY + plinth / scale + (Math.sin(age * BOB_SPEED) * 0.5 + 0.5) * BOB_HEIGHT
}
