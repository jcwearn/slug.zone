import * as THREE from 'three'
import { skinTexture } from '../engine/textures.ts'
import { lightMaterial } from '../world/lighting.ts'
import {
  buildGrinder,
  buildLobber,
  buildMelter,
  buildSaw,
  buildSprinkler,
} from '../weapons/models.ts'

/**
 * One painted model per item in `definitions.ts`.
 *
 * Built in code and skinned from the palette ramps, so there are no assets to
 * host. Each is made once, resting on y=0 and centred on the spin axis, and
 * cloned for every copy lying about: the geometry and materials are shared.
 */

/** How much of its own colour an item gives off, so an unlit corner does not hide it. */
const SELF_LIT = 0.3
/** Keycards give off more: one has to read from four cells away. */
const CARD_LIT = 0.85

const materials = new Map<string, THREE.Material>()

function skin(key: string, lit = SELF_LIT): THREE.Material {
  const id = `${key}:${lit}`
  let material = materials.get(id)
  if (!material) {
    const map = skinTexture(key)
    material = lightMaterial(
      new THREE.MeshLambertMaterial({
        map,
        emissiveMap: map,
        emissive: new THREE.Color(0xffffff).multiplyScalar(lit),
      }),
      'body',
    )
    materials.set(id, material)
  }
  return material
}

function part(
  group: THREE.Group,
  geometry: THREE.BufferGeometry,
  key: string,
  x = 0,
  y = 0,
  z = 0,
  lit = SELF_LIT,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, skin(key, lit))
  mesh.position.set(x, y, z)
  group.add(mesh)
  return mesh
}

const tube = (top: number, bottom: number, height: number, sides = 12) =>
  new THREE.CylinderGeometry(top, bottom, height, sides)
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z)
const ring = (radius: number, thick: number) => new THREE.TorusGeometry(radius, thick, 6, 12)

/** Models are authored around the unit they stand in. */
type Build = (group: THREE.Group) => void

const MODELS: Record<string, Build> = {
  health: (g) => {
    part(g, box(1.3, 0.8, 0.8), 'tin')
    part(g, box(1.34, 0.08, 0.84), 'chrome', 0, 0.26)
    part(g, ring(0.2, 0.045), 'chrome', 0, 0.42)
  },
  medkit: (g) => {
    part(g, box(1.1, 1, 1.1), 'medcrate')
  },
  armourshard: (g) => {
    const crystal = new THREE.OctahedronGeometry(0.5, 0)
    part(g, crystal, 'crystal').scale.set(0.9, 1.35, 0.9)
    const side = part(g, crystal, 'crystal', 0.34, -0.3)
    side.scale.set(0.5, 0.75, 0.5)
    side.rotation.z = -0.5
  },
  // A vest of salt plates: two columns of them under shoulder straps, open
  // between the columns and at the neck.
  armour: (g) => {
    const plate = box(0.4, 0.26, 0.14)
    for (let row = 0; row < 3; row++) {
      for (const side of [-1, 1]) {
        const at = part(g, plate, 'plate', side * 0.26, row * 0.3, 0.18)
        at.rotation.y = side * 0.35
        const back = part(g, plate, 'plate', side * 0.26, row * 0.3, -0.18)
        back.rotation.y = -side * 0.35
      }
    }
    for (const side of [-1, 1]) part(g, box(0.14, 0.26, 0.46), 'strap', side * 0.36, 0.8)
  },
  // A kraft bag, its top folded over.
  coarse: (g) => {
    g.scale.setScalar(1.3)
    part(g, tube(0.44, 0.5, 0.82, 8), 'kraft')
    part(g, box(0.7, 0.16, 0.28), 'kraft', 0, 0.48).rotation.x = 0.2
    part(g, new THREE.IcosahedronGeometry(0.2, 0), 'crystal', 0.1, 0.62)
  },
  // An open carton with the rounds showing.
  coarsebox: (g) => {
    part(g, box(1.1, 0.8, 0.9), 'carton')
    part(g, box(1.1, 0.06, 0.45), 'carton', 0, 0.55, -0.6).rotation.x = 0.8
    const lump = new THREE.IcosahedronGeometry(0.2, 0)
    for (const [x, z] of [
      [-0.3, -0.12],
      [0.02, 0.14],
      [0.32, -0.08],
      [-0.05, -0.2],
    ]) {
      part(g, lump, 'crystal', x, 0.44, z)
    }
  },
  fine: (g) => {
    g.scale.setScalar(1.25)
    part(g, tube(0.4, 0.4, 0.95), 'canister')
    part(g, tube(0.43, 0.43, 0.08), 'chrome', 0, 0.5)
    part(g, tube(0.2, 0.2, 0.08), 'holes', 0, 0.57)
  },
  finebag: (g) => {
    part(g, new THREE.SphereGeometry(0.56, 10, 8), 'sack').scale.set(1, 0.85, 0.85)
    part(g, tube(0.13, 0.22, 0.18, 8), 'sack', 0, 0.52)
    part(g, ring(0.15, 0.04), 'rope', 0, 0.55).rotation.x = Math.PI / 2
    part(g, tube(0.24, 0.13, 0.16, 8), 'sack', 0, 0.68)
  },
  brinejug: (g) => {
    g.scale.setScalar(1.2)
    part(g, tube(0.42, 0.42, 0.7), 'jug')
    part(g, tube(0.16, 0.42, 0.24), 'jug', 0, 0.47)
    part(g, tube(0.13, 0.13, 0.12), 'jug', 0, 0.65)
    part(g, tube(0.17, 0.17, 0.14), 'cap', 0, 0.77)
    part(g, ring(0.2, 0.055), 'jug', 0.4, 0.3)
  },
  brinetank: (g) => {
    part(g, tube(0.48, 0.48, 1.1), 'drum')
    for (const y of [-0.52, 0.2, 0.55])
      part(g, ring(0.49, 0.045), 'chrome', 0, y).rotation.x = Math.PI / 2
    part(g, tube(0.1, 0.1, 0.08, 8), 'brass', 0.2, 0.58)
  },
  // A brass medal on a ring, a salt crystal let into each face.
  perk: (g) => {
    part(g, tube(0.5, 0.5, 0.14, 16), 'brass', 0, 0, 0, CARD_LIT).rotation.x = Math.PI / 2
    part(g, ring(0.5, 0.05), 'brass', 0, 0, 0, CARD_LIT).scale.z = 1.4
    part(g, ring(0.14, 0.035), 'brass', 0, 0.66, 0, CARD_LIT)
    const crystal = new THREE.OctahedronGeometry(0.28, 0)
    for (const side of [-1, 1]) {
      part(g, crystal, 'crystal', 0, 0, side * 0.12, CARD_LIT).scale.set(0.8, 1.2, 0.5)
    }
  },
  lick: (g) => {
    part(g, box(1.05, 0.78, 0.85), 'lickblock')
    part(g, ring(0.2, 0.055), 'rope', 0, 0.48)
  },
  redkey: (g) => keycard(g, 'cardred'),
  bluekey: (g) => keycard(g, 'cardblue'),
  yellowkey: (g) => keycard(g, 'cardyellow'),
  grinder: (g) => weapon(g, buildGrinder(skin).group),
  sprinkler: (g) => weapon(g, buildSprinkler(skin).group),
  icemelter: (g) => weapon(g, buildMelter(skin)),
  saltlick: (g) => weapon(g, buildLobber(skin).group),
  saltsaw: (g) => weapon(g, buildSaw(skin).group),
}

function keycard(group: THREE.Group, face: string): void {
  const card = new THREE.Mesh(box(1, 1.34, 0.08), skin(face, CARD_LIT))
  group.add(card)
  part(group, ring(0.14, 0.035), 'chrome', 0, 0.8)
  part(group, box(0.16, 0.14, 0.1), 'chrome', 0, 0.68)
}

/** A weapon tipped over on its side, blown up to a length that reads from a few cells. */
function weapon(group: THREE.Group, model: THREE.Group): void {
  const LENGTH = 1.6
  const tipped = new THREE.Group()
  tipped.add(model)
  // Side on, then leaning, so the whole outline turns through view.
  model.rotation.y = Math.PI / 2
  tipped.rotation.z = 1.05
  const size = new THREE.Box3().setFromObject(tipped).getSize(new THREE.Vector3())
  tipped.scale.setScalar(LENGTH / Math.max(size.x, size.y, size.z))
  group.add(tipped)
}

const built = new Map<string, THREE.Group>()

export function itemModel(id: string): THREE.Object3D {
  let model = built.get(id)
  if (!model) {
    const build = MODELS[id]
    if (!build) throw new Error(`no model for item: ${id}`)
    const parts = new THREE.Group()
    build(parts)
    // Centred on the spin axis, or it swings round instead of turning.
    const centre = new THREE.Box3().setFromObject(parts).getCenter(new THREE.Vector3())
    parts.position.set(-centre.x, -centre.y, -centre.z)
    model = new THREE.Group()
    model.add(parts)
    built.set(id, model)
  }
  return model.clone()
}
