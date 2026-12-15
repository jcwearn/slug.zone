import * as THREE from 'three'

/**
 * The six weapons as painted models, without a hand.
 *
 * The held weapon and the pickup lying on the floor are built from the same
 * functions, so what you walk onto is what you end up holding. They differ only
 * in the material: the caller's `Skin` says how a painted texture takes light.
 *
 * Local space has y up and -z away from the player, at the size the weapon is
 * held.
 */

/** A material wearing the painted texture `key`. */
export type Skin = (key: string) => THREE.Material

function add(
  group: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material | THREE.Material[],
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(x, y, z)
  group.add(mesh)
  return mesh
}

const tube = (top: number, bottom: number, height: number, sides = 10) =>
  new THREE.CylinderGeometry(top, bottom, height, sides)
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z)

/** A glass shaker of salt under a domed chrome cap. */
export function buildShaker(skin: Skin): THREE.Group {
  const group = new THREE.Group()
  add(group, tube(0.05, 0.062, 0.18), skin('glass'), 0, -0.025)
  add(group, tube(0.064, 0.058, 0.016), skin('chrome'), 0, -0.12)
  add(group, tube(0.054, 0.054, 0.03), skin('chrome'), 0, 0.078)
  // Perforations, which are what make it read as a shaker rather than a bottle.
  add(group, tube(0.032, 0.052, 0.028), [skin('chrome'), skin('holes'), skin('chrome')], 0, 0.107)
  return group
}

/** The Grinder: a twin-barrel pepper mill. */
export function buildGrinder(skin: Skin): { group: THREE.Group; crank: THREE.Group } {
  const group = new THREE.Group()
  for (const side of [-1, 1]) {
    const x = side * 0.035
    add(group, tube(0.028, 0.035, 0.24), skin('wood'), x, -0.01)
    add(group, tube(0.033, 0.033, 0.018), skin('brass'), x, 0.085)
    add(group, tube(0.02, 0.03, 0.03), skin('wood'), x, 0.125)
    add(group, tube(0.038, 0.038, 0.016), skin('brass'), x, -0.128)
  }
  add(group, box(0.13, 0.03, 0.075), skin('iron'), 0, -0.055)
  add(group, tube(0.011, 0.011, 0.07, 6), skin('iron'), 0, 0.15)

  // The arm is what makes a turn visible: a round knob spinning on its own
  // axis looks exactly like a still one.
  const crank = new THREE.Group()
  crank.position.set(0, 0.185, 0)
  add(crank, box(0.092, 0.012, 0.014), skin('chrome'), 0.042)
  add(crank, tube(0.012, 0.012, 0.036, 8), skin('darkwood'), 0.086, 0.018)
  group.add(crank)

  add(group, box(0.042, 0.09, 0.046), skin('darkwood'), 0, -0.165, 0.01).rotation.x = 0.2
  return { group, crank }
}

/** The Sprinkler: a garden head with three bent arms on a brass pipe. */
export function buildSprinkler(skin: Skin): { group: THREE.Group; head: THREE.Group } {
  const group = new THREE.Group()
  add(group, tube(0.02, 0.024, 0.24), skin('brass'), 0, -0.03)
  add(group, tube(0.036, 0.036, 0.028), skin('chrome'), 0, 0.075)
  add(group, tube(0.03, 0.03, 0.022), skin('iron'), 0, -0.155)

  const head = new THREE.Group()
  head.position.set(0, 0.11, 0)
  group.add(head)
  add(head, tube(0.026, 0.03, 0.035), skin('brass'))
  add(head, tube(0.012, 0.018, 0.016, 8), skin('chrome'), 0, 0.025)

  const bar = box(0.075, 0.014, 0.016)
  const nozzle = box(0.02, 0.026, 0.036)
  for (let i = 0; i < 3; i++) {
    const arm = new THREE.Group()
    arm.rotation.y = (i * Math.PI * 2) / 3
    add(arm, bar, skin('chrome'), 0.05)
    // Bent across the arm, which is what makes a turn read as a turn.
    add(arm, nozzle, skin('chrome'), 0.09, 0.003, -0.012)
    head.add(arm)
  }
  return { group, head }
}

/** The Ice Melter: a pump sprayer, a squat jug with a long wand. */
export function buildMelter(skin: Skin): THREE.Group {
  const group = new THREE.Group()
  add(group, tube(0.062, 0.062, 0.13, 12), skin('enamel'), 0, -0.045, 0.01)
  add(group, tube(0.066, 0.066, 0.012, 12), skin('chrome'), 0, -0.112, 0.01)
  add(group, tube(0.03, 0.064, 0.028, 12), skin('iron'), 0, 0.034, 0.01)
  add(group, tube(0.014, 0.014, 0.05, 6), skin('chrome'), 0, 0.065, 0.03)
  add(group, box(0.075, 0.016, 0.022), skin('darkwood'), 0, 0.094, 0.03)
  // Points away from the eye, which is what no other weapon's outline does.
  add(group, box(0.018, 0.018, 0.17), skin('chrome'), 0, 0.095, -0.07)
  add(group, box(0.04, 0.032, 0.035), skin('brass'), 0, 0.097, -0.165)
  return group
}

/** The lick lobber: a block of salt in an iron cradle on a wooden stock. */
export function buildLobber(skin: Skin): { group: THREE.Group; block: THREE.Mesh } {
  const group = new THREE.Group()
  add(group, box(0.07, 0.05, 0.22), skin('wood'), 0, -0.03, 0.01)
  add(group, box(0.136, 0.014, 0.13), skin('iron'), 0, -0.002, -0.04)
  // Two cheeks holding the block, which is what no other weapon's outline has.
  const cheek = box(0.018, 0.085, 0.13)
  for (const side of [-1, 1]) add(group, cheek, skin('iron'), side * 0.068, 0.04, -0.04)

  const block = add(group, box(0.11, 0.095, 0.095), skin('lickblock'), 0, 0.055, -0.05)
  block.rotation.y = 0.12

  add(group, box(0.042, 0.13, 0.05), skin('darkwood'), 0, -0.115, 0.06).rotation.x = -0.28
  // Trigger guard and trigger, ahead of the pistol grip.
  add(group, box(0.012, 0.008, 0.05), skin('iron'), 0, -0.092, 0.012)
  add(group, box(0.012, 0.04, 0.008), skin('iron'), 0, -0.072, -0.012)
  add(group, box(0.008, 0.024, 0.008), skin('brass'), 0, -0.064, 0.014)
  return { group, block }
}

/** Distance between one tooth and the next along the bar. */
export const TOOTH_PITCH = 0.075

/**
 * The salt saw, seen from behind as a chainsaw is held in the reference photo:
 * an orange motor housing across the middle, a black top handle round the blade's
 * root that the left hand holds, a black rear handle below for the right hand,
 * and a long dark steel blade rising from the housing with a run of chrome teeth
 * pointing out of its right edge.
 *
 * `chain` is that run. `Viewmodel` slides it by up to one pitch, so the teeth
 * are seen to travel along the bar; they are the same every pitch, so the wrap
 * is invisible.
 */
export function buildSaw(skin: Skin): {
  group: THREE.Group
  chain: THREE.Group
} {
  const group = new THREE.Group()
  // Handles are plain black, the blade steel grey and darker than the chrome
  // teeth so it still shows against a dark corridor; the housing is orange.
  const black = new THREE.MeshLambertMaterial({ color: 0x0a0a0c })
  const housing = new THREE.MeshLambertMaterial({ color: 0xd2561a })
  const steel = new THREE.MeshLambertMaterial({ color: 0x474f5f })

  // Housing, with the plate on its top and the vents on its back in a dark
  // second tone, so it reads as a motor and not a flat orange slab.
  add(group, box(0.22, 0.13, 0.26), housing, 0, -0.2, 0.04)
  add(group, box(0.1, 0.03, 0.1), black, 0, -0.125, 0.04)
  for (const dx of [-0.07, -0.035, 0, 0.035, 0.07]) {
    add(group, box(0.012, 0.07, 0.01), black, dx, -0.2, 0.172)
  }
  // Rear handle, below and behind the housing, for the right hand.
  add(group, tube(0.026, 0.026, 0.16, 10), black, 0.1, -0.3, 0.2)
  add(group, box(0.1, 0.03, 0.03), black, 0.06, -0.24, 0.18)

  // Top handle: a loop standing at the housing's front with the blade through
  // it. The left hand lies over the top of it, as in the photo.
  const post = 0.085
  for (const side of [-1, 1]) {
    add(group, tube(0.024, 0.024, 0.15, 10), black, side * post, -0.1, -0.05)
    add(group, new THREE.SphereGeometry(0.024, 10, 8), black, side * post, -0.025, -0.05)
  }
  add(group, box(2 * post, 0.03, 0.04), black, 0, -0.022, -0.05)

  // The bar runs away from the eye on its edge, out of the housing's front.
  add(group, box(0.016, 0.1, 0.7), steel, 0, -0.1, -0.42)
  add(group, tube(0.05, 0.05, 0.016, 12), steel, 0, -0.1, -0.77).rotation.z = Math.PI / 2

  // One run of three-sided cones turned to point right, along the blade's
  // right edge, so each shows beside the next instead of hiding it. The run
  // ends at the rounded nose.
  const chain = new THREE.Group()
  const tooth = new THREE.ConeGeometry(0.025, 0.035, 3)
  for (let n = 0; n < 8; n++) {
    const t = add(chain, tooth, skin('chrome'), 0.0255, -0.065, -0.145 - n * TOOTH_PITCH)
    t.rotation.z = -Math.PI / 2
  }
  group.add(chain)
  return { group, chain }
}
