import * as THREE from 'three'
import { SKIN } from '../data/palette.ts'
import { dataTexture } from '../engine/textures.ts'
import { mulberry32 } from '../engine/math.ts'
import type { Skin } from './models.ts'

/**
 * The bare right hand holding a weapon: four fingers of three segments wrapped
 * round the grip, a two-part thumb with a nail across the near face, the back
 * of the hand, a wrist and a forearm in a shirt cuff.
 *
 * Built round an upright cylinder, the grip, so each weapon only says where
 * that cylinder is and how thick.
 */

const SKIN_TEXELS = 32

/** Mottled skin: mostly the two middle tones, so the light does the shaping. */
export function paintSkinTexels(): number[] {
  const rng = mulberry32(131)
  return Array.from({ length: SKIN_TEXELS ** 2 }, () => {
    const roll = rng()
    return SKIN[roll < 0.12 ? 4 : roll < 0.88 ? 5 : 6]
  })
}

export interface Grip {
  /** Centre of the gripped part, in the weapon's local space. */
  x: number
  y: number
  z: number
  radius: number
}

const FINGER = 0.0125
const FINGER_GAP = 0.0235
/** Where each finger's three segments start and end, round the grip from the palm side. */
const WRAP = [0.15, 1.25, 2.3, 3.45]

const UP = new THREE.Vector3(0, 1, 0)

/** A rounded segment from `a` to `b`. */
function bone(a: THREE.Vector3, b: THREE.Vector3, radius: number, material: THREE.Material) {
  const along = b.clone().sub(a)
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, along.length(), 3, 8), material)
  mesh.position.copy(a).addScaledVector(along, 0.5)
  mesh.quaternion.setFromUnitVectors(UP, along.normalize())
  return mesh
}

export function buildHand(grip: Grip, cloth: Skin): THREE.Group {
  const hand = new THREE.Group()
  hand.name = 'hand'
  const map = dataTexture(paintSkinTexels(), SKIN_TEXELS)
  const skin = new THREE.MeshLambertMaterial({ map })
  const nail = new THREE.MeshLambertMaterial({ color: SKIN[7] })

  const reach = grip.radius + FINGER * 0.8
  /** A point round the grip: angle 0 is the palm (+x), a quarter turn the far side. */
  const around = (angle: number, y: number, out = reach) =>
    new THREE.Vector3(grip.x + Math.cos(angle) * out, grip.y + y, grip.z - Math.sin(angle) * out)

  for (let finger = 0; finger < 4; finger++) {
    const y = 0.02 - finger * FINGER_GAP
    // The little finger is the thinnest.
    const radius = FINGER * (finger === 3 ? 0.86 : 1)
    for (let part = 0; part < 3; part++) {
      hand.add(
        bone(
          around(WRAP[part], y),
          around(WRAP[part + 1], y - 0.002 * part),
          radius * (1 - part * 0.09),
          skin,
        ),
      )
    }
  }

  // The thumb crosses the face the player sees, rising a little as it goes.
  const heel = around(-0.25, 0.014, reach + 0.006)
  const knuckle = around(-1.15, 0.042, reach + 0.004)
  const tip = around(-2.05, 0.052)
  hand.add(bone(heel, knuckle, FINGER * 1.35, skin))
  hand.add(bone(knuckle, tip, FINGER * 1.1, skin))
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.02, 0.004), nail)
  const out = new THREE.Vector3(tip.x - grip.x, 0, tip.z - grip.z).normalize()
  plate.position
    .copy(knuckle)
    .lerp(tip, 0.82)
    .addScaledVector(out, FINGER * 1.1)
  plate.lookAt(plate.position.clone().add(out))
  plate.rotateZ(1.1)
  hand.add(plate)

  // The back of the hand: the four knuckle bones running down to the wrist.
  const wrist = around(-0.35, -0.085, reach + 0.04)
  for (let finger = 0; finger < 4; finger++) {
    const y = 0.02 - finger * FINGER_GAP
    hand.add(bone(around(WRAP[0], y), wrist, FINGER * 1.2, skin))
  }
  hand.add(bone(heel, wrist, FINGER * 1.5, skin))

  const elbow = wrist.clone().add(new THREE.Vector3(0.15, -0.13, 0.09))
  const cuffStart = wrist.clone().lerp(elbow, 0.42)
  hand.add(bone(wrist, cuffStart, 0.027, skin))
  hand.add(bone(cuffStart, elbow, 0.039, cloth('cloth')))
  return hand
}
