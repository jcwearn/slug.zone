import * as THREE from 'three'
import { RAMPS } from '../data/palette.ts'
import { FLUSH_DEPTH } from '../world/decor.ts'
import { FITTING_DEPTH } from '../world/fittings.ts'
import { lightMaterial } from '../world/lighting.ts'
import { LOOKS } from '../world/levels/looks.ts'
import { BESTIARY, type Anatomy, type Creature } from './bestiary.ts'
import { CALL_POSE_SECONDS, LAY_SECONDS, HOP_SECONDS, type Enemy } from './enemy.ts'
import { activeDef, isAlive } from './fsm.ts'
import { createSkinUniforms, skinned, type SkinUniforms } from './skin.ts'
import { paintShell, paintSkin, type Painted } from './skins.ts'
import type { EnemyDef, EnemyShape } from './types.ts'

/**
 * Enemy bodies and their poses.
 *
 * Every animation is a transform on the body rather than a mesh deformation:
 * cheap, and at 320x200 a squashed slug reads as squashed without a skeleton.
 *
 * Geometry and textures are shared per creature type; materials are per
 * creature, so each can be tinted, crusted and lit up on its own.
 */

export interface EnemyView {
  group: THREE.Group
  /** Scaled for squash and stretch, so the group's transform stays clean. */
  body: THREE.Group
  /** The look past the enrage threshold swaps with the one before it. */
  calm: THREE.Group
  enraged: THREE.Group | null
  skin: SkinUniforms
  glints: THREE.Mesh[]
  puddle: THREE.Mesh
  materials: THREE.Material[]
}

/** How much of its size a brined creature keeps. */
export const BRINED_SCALE = 0.9
/** How far brine bleaches its skin. */
const BRINE_PALE = 0.45

/** How many ticks a creature shows white after being hit. */
export const FLASH_TICKS = 2

/**
 * How a body stretches and squashes as it oozes, by its age in seconds: radians a second, and the
 * most it gains on its height, standing and getting somewhere.
 */
export const OOZE = {
  still: { rate: 2, amount: 0.045 },
  moving: { rate: 7, amount: 0.12 },
} as const

interface Textures {
  map: THREE.DataTexture
  glow: THREE.DataTexture | null
  shell: THREE.DataTexture | null
}

interface Model {
  creature: Creature
  calm: Textures
  enraged: Textures | null
  /** How far the animal reaches from its middle, in unit heights. */
  reach: number
}

const models = new Map<EnemyShape, Model>()

function texture({ data, width, height }: Painted): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, width, height)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

function textures(anatomy: Anatomy): Textures {
  const { map, glow } = paintSkin(anatomy.skin.paint)
  const shell = anatomy.shell
  return {
    map: texture(map),
    glow: glow && texture(glow),
    shell: shell && texture(paintShell(shell.paint, shell.coil)),
  }
}

function geometries(anatomy: Anatomy): THREE.BufferGeometry[] {
  return [
    anatomy.skin.geometry,
    anatomy.trim,
    anatomy.glow,
    anatomy.shell?.geometry ?? null,
  ].filter((geo) => geo !== null)
}

/**
 * Scale the animal to stand one unit high with its middle over the origin, so
 * `def.height` sizes it and the hit cylinder sits under it.
 */
function fit(creature: Creature): number {
  const box = new THREE.Box3()
  for (const geo of geometries(creature.anatomy)) {
    geo.computeBoundingBox()
    box.union(geo.boundingBox!)
  }
  for (const eye of creature.anatomy.eyes) box.expandByPoint(eye.glint)
  const scale = 1 / box.max.y
  const middle = (box.min.z + box.max.z) / 2

  const place = (v: THREE.Vector3) =>
    v.set(v.x, Math.max(0, v.y), v.z - middle).multiplyScalar(scale)
  // Both looks take the calm one's scale: an enraged body must not change size.
  for (const anatomy of [creature.anatomy, creature.enraged]) {
    if (!anatomy) continue
    for (const geo of geometries(anatomy)) {
      const position = geo.getAttribute('position')
      const v = new THREE.Vector3()
      for (let i = 0; i < position.count; i++) {
        place(v.fromBufferAttribute(position, i))
        position.setXYZ(i, v.x, v.y, v.z)
      }
      geo.computeBoundingBox()
      geo.computeBoundingSphere()
    }
    for (const eye of anatomy.eyes) {
      place(eye.at)
      place(eye.glint)
      eye.radius *= scale
      eye.glintRadius *= scale
    }
  }
  return Math.max(box.max.x, (box.max.z - box.min.z) / 2) * scale
}

function modelFor(shape: EnemyShape): Model {
  let model = models.get(shape)
  if (!model) {
    const creature = BESTIARY[shape]()
    const reach = fit(creature)
    model = {
      creature,
      calm: textures(creature.anatomy),
      enraged: creature.enraged && textures(creature.enraged),
      reach,
    }
    models.set(shape, model)
  }
  return model
}

const eyeGeometry = new THREE.SphereGeometry(1, 8, 6)
const eyeMaterial = lightMaterial(
  new THREE.MeshPhongMaterial({ color: RAMPS.murk[0], specular: 0x445044, shininess: 80 }),
  'body',
)
const glintMaterial = new THREE.MeshBasicMaterial({ color: RAMPS.lime[7] })

/** A dark disc that fades at its edge, for the ground under a body. */
function blob(): THREE.DataTexture {
  const size = 32
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2)
      data[(y * size + x) * 4 + 3] = Math.max(0, 1 - r * r) * 170
    }
  }
  const tex = new THREE.DataTexture(data, size, size)
  tex.needsUpdate = true
  return tex
}

/** A splash with an uneven rim. */
function splash(): THREE.BufferGeometry {
  const geo = new THREE.CircleGeometry(1, 24)
  const position = geo.getAttribute('position')
  // Vertex 0 is the centre and the last repeats the first.
  for (let i = 1; i < position.count; i++) {
    const a = ((i - 1) / (position.count - 2)) * Math.PI * 2
    const r = 1 + 0.16 * Math.sin(a * 3) + 0.1 * Math.sin(a * 7 + 1)
    position.setXY(i, position.getX(i) * r, position.getY(i) * r)
  }
  return geo.rotateX(-Math.PI / 2)
}

const flat = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
export const splashGeometry = splash()
const shadowMaterial = new THREE.MeshBasicMaterial({
  color: 0x000000,
  map: blob(),
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -1,
})
const slimeMaterial = lightMaterial(
  new THREE.MeshPhongMaterial({
    color: RAMPS.moss[4],
    specular: 0x304030,
    shininess: 90,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  }),
  'body',
)

/** One look of one creature: its own materials over the type's shared parts. */
function dress(
  anatomy: Anatomy,
  paint: Textures,
  rim: number,
  skin: SkinUniforms,
  materials: THREE.Material[],
  glints: THREE.Mesh[],
): THREE.Group {
  const look = new THREE.Group()
  const add = (
    name: string,
    geo: THREE.BufferGeometry,
    material: THREE.MeshPhongMaterial | THREE.MeshBasicMaterial,
  ) => {
    materials.push(skinned(material, skin, rim))
    const mesh = new THREE.Mesh(geo, material)
    mesh.name = name
    look.add(mesh)
  }
  const wet = { specular: 0x141610, shininess: 55 }

  add(
    'skin',
    anatomy.skin.geometry,
    new THREE.MeshPhongMaterial({
      map: paint.map,
      ...(paint.glow && { emissive: 0xffffff, emissiveMap: paint.glow }),
      ...wet,
    }),
  )
  if (anatomy.trim) {
    add('trim', anatomy.trim, new THREE.MeshPhongMaterial({ vertexColors: true, ...wet }))
  }
  if (anatomy.glow) {
    add('glow', anatomy.glow, new THREE.MeshBasicMaterial({ vertexColors: true }))
  }
  if (anatomy.shell) {
    add(
      // The bare coil left behind is not the shell she lost.
      anatomy.shell.coil.ribs > 0 ? 'shell' : 'coil',
      anatomy.shell.geometry,
      new THREE.MeshPhongMaterial({ map: paint.shell, side: THREE.DoubleSide, ...wet }),
    )
  }

  for (const eye of anatomy.eyes) {
    const ball = new THREE.Mesh(eyeGeometry, eyeMaterial)
    ball.position.copy(eye.at)
    ball.scale.setScalar(eye.radius)
    const glint = new THREE.Mesh(eyeGeometry, glintMaterial)
    glint.position.copy(eye.glint)
    glint.scale.setScalar(eye.glintRadius)
    glint.userData.radius = eye.glintRadius
    look.add(ball, glint)
    glints.push(glint)
  }
  return look
}

export function buildEnemyView(def: EnemyDef): EnemyView {
  const model = modelFor(def.shape)
  const { creature } = model
  const skin = createSkinUniforms()
  const materials: THREE.Material[] = []
  const glints: THREE.Mesh[] = []

  const body = new THREE.Group()
  const calm = dress(creature.anatomy, model.calm, creature.rim, skin, materials, glints)
  body.add(calm)
  let enraged: THREE.Group | null = null
  if (creature.enraged && model.enraged) {
    enraged = dress(creature.enraged, model.enraged, creature.rim, skin, materials, glints)
    enraged.visible = false
    body.add(enraged)
  }

  const shadow = new THREE.Mesh(flat, shadowMaterial)
  shadow.name = 'shadow'
  shadow.position.y = 0.005
  shadow.scale.setScalar(model.reach * 0.95)

  const puddle = new THREE.Mesh(splashGeometry, slimeMaterial)
  puddle.name = 'puddle'
  puddle.position.y = 0.008
  puddle.userData.radius = model.reach
  puddle.visible = false

  const group = new THREE.Group()
  group.add(body, shadow, puddle)
  return { group, body, calm, enraged, skin, glints, puddle, materials }
}

/** Free what one creature owns; the type's geometry and textures stay. */
export function disposeEnemyView(view: EnemyView): void {
  for (const material of view.materials) material.dispose()
}

/** Everything that happens to a creature's skin at one instant. */
interface Condition {
  /** 0..1 towards white, as a hit lands. */
  tint: number
  /** 0..1 bleached by brine. */
  pale: number
  /** The whole creature's size, 1 when dry. */
  size: number
  /** 0..1 lit up, as an attack winds up. */
  glow: number
  scale: [number, number, number]
}

function condition(enemy: Enemy): Condition {
  const def = activeDef(enemy.mind, enemy.def)
  const state = enemy.mind.state
  // Every hit shows: white for a couple of ticks.
  const look: Condition = {
    tint: enemy.hitAge <= FLASH_TICKS ? 1 : 0,
    pale: enemy.mind.brine > 0 ? BRINE_PALE : 0,
    size: enemy.mind.brine > 0 ? BRINED_SCALE : 1,
    glow: 0,
    scale: [1, 1, 1],
  }

  if (enemy.shoveTime > 0) {
    // Squashed flat for as long as the blow is still shoving it.
    look.scale = [1.3, 0.72, 0.8]
  } else if (state === 'pain') {
    look.scale = [1.22, 0.78, 1.1]
  } else if (state === 'attack') {
    // The wind-up rears the body and lights it up, so there is something to react to.
    const t = 1 - Math.max(0, enemy.mind.timer) / def.attackWindup
    look.glow = t
    const { swell } = poseChannels(enemy)
    look.scale =
      def.habit?.kind === 'bomb'
        ? [1 + swell * SWELL, 1 + swell * SWELL, 1 + swell * SWELL]
        : [1 - t * 0.15, 1 + t * 0.35, 1 - t * 0.2]
  } else if (state === 'paw' && def.habit?.kind === 'bull') {
    look.glow = 1 - Math.max(0, enemy.mind.timer) / def.habit.paw
  } else {
    // Stretch and squash as it oozes, faster while it is getting somewhere.
    const moving =
      enemy.strolling || state === 'chase' || state === 'investigate' || state === 'return'
    const { rate, amount } = moving ? OOZE.moving : OOZE.still
    const wave = Math.sin(enemy.age * rate)
    look.scale = [1 - wave * amount * 0.5, 1 + wave * amount, 1 + wave * amount * 0.4]
  }
  return look
}

/**
 * What the thinking states and each creature's own moves look like, as named
 * amounts. A new body has only to honour these to keep the tells.
 */
export interface PoseChannels {
  /** Over on one side: it heard something and is going to see. */
  tilt: number
  /** Turning to and fro, -1 to 1: it has lost you and is looking. */
  look: number
  /** Up on its tail: it is calling the others. */
  rear: number
  /** Blowing up, 0 to 1: a fuse is burning. */
  swell: number
  /** Head down and rocking: a charge is coming. */
  paw: number
  /** Stretched out low: it is charging. */
  charge: number
  /** Reeling, -1 to 1: it ran into a wall. */
  daze: number
  /** Drawn into its shell. */
  tuck: number
  /** Thrashing, -1 to 1: it is running away. */
  panic: number
  /** Throat bulging: it is about to step out of cover. */
  gurgle: number
  /** How high a sidestep has it, 0 to 1. */
  slip: number
  /** Head shaking, -1 to 1: it is telling its pack. */
  chitter: number
  /** Rocking on its shell, -1 to 1: it is dragging itself round. */
  scrape: number
  /** Pressed down and spread, 0 to 1: it is laying. */
  lay: number
  /** Up and shaking, -1 to 1: it is roaring the room awake. */
  roar: number
  /** Head down, 0 to 1: it is feeding. */
  graze: number
  /** Stretched up tall, 0 to 1: it is keeping watch from its perch. */
  perch: number
  /** Wallowing, -1 to 1: it is drifting. */
  drift: number
  /** Rocking side to side, -1 to 1: it is walking its beat. */
  beat: number
  /** Swinging its head, -1 to 1: it is pacing. */
  pace: number
  /** Sunk flat, 0 to 1 and breathing: it is asleep. */
  sleep: number
}

export function poseChannels(enemy: Enemy): PoseChannels {
  const { mind, def, age } = enemy
  const fusing = mind.state === 'attack' && def.habit?.kind === 'bomb'
  return {
    tilt: mind.state === 'investigate' || mind.state === 'watch' ? 1 : 0,
    look: mind.state === 'search' ? Math.sin(age * 3.5) : 0,
    rear: Math.sin((Math.PI * enemy.callTime) / CALL_POSE_SECONDS),
    swell: fusing ? 1 - Math.max(0, mind.timer) / activeDef(mind, def).attackWindup : 0,
    paw: mind.state === 'paw' ? 1 : 0,
    charge: mind.state === 'charge' ? 1 : 0,
    daze: mind.state === 'daze' ? Math.sin(age * 7) : 0,
    tuck: mind.state === 'tuck' ? 1 : 0,
    panic: enemy.fleeing ? Math.sin(age * 18) : 0,
    gurgle: enemy.duck?.phase === 'wait' ? 1 : 0,
    slip: enemy.hop ? Math.sin(Math.PI * (1 - enemy.hop.time / HOP_SECONDS)) : 0,
    chitter: enemy.chatterTime > 0 ? Math.sin(age * 30) : 0,
    scrape: enemy.scrapeTime > 0 ? Math.sin(age * 25) : 0,
    lay: Math.sin((Math.PI * enemy.layTime) / LAY_SECONDS),
    roar: enemy.roarTime > 0 ? Math.sin(age * 30) : 0,
    graze: enemy.doing === 'graze' ? 0.8 + 0.2 * Math.sin(age * 8) : 0,
    perch: enemy.doing === 'perch' ? 1 : 0,
    drift: enemy.doing === 'drift' ? Math.sin(age * 1.7) : 0,
    beat: enemy.doing === 'beat' ? Math.sin(age * 4) : 0,
    pace: enemy.doing === 'pace' ? Math.sin(age * 2.2) : 0,
    sleep: enemy.doing === 'sleep' ? 0.85 + 0.15 * Math.sin(age * 1.4) : 0,
  }
}

/** How far the body rolls, swings and lifts its front, in radians. */
const TILT = 0.35
const LOOK = 0.75
const REAR = 0.5
/** How far a charger drops its head to paw, and to run. */
const PAW = 0.3
/** How much bigger a fuse has a body by the time it bursts. */
const SWELL = 0.55
/** How far off the floor a sidestep lifts a body, in body heights. */
const SLIP = 0.35

/** How low the drawn body reaches as turned and scaled, before any lift. */
function lowestPoint(view: EnemyView): number {
  view.body.position.y = 0
  view.body.updateMatrix()
  const m = view.body.matrix.elements
  let lowest = Infinity
  for (const look of view.body.children) {
    if (!look.visible) continue
    for (const part of look.children) {
      // The eyes stay well above the foot.
      if (!(part instanceof THREE.Mesh) || part.name === '') continue
      const points = part.geometry.getAttribute('position')
      for (let i = 0; i < points.count; i++) {
        const y = m[1] * points.getX(i) + m[5] * points.getY(i) + m[9] * points.getZ(i)
        lowest = Math.min(lowest, y)
      }
    }
  }
  return lowest
}

/**
 * How far under the most a creature may reach its pose begins to be pressed down, in world units.
 * Inside this band a rise is eased towards that limit and never gets there, so a tall creature
 * rearing slows against the ceiling instead of being cut flat by it.
 */
const EASE = 0.5

/** Each level's boss: she keeps to her nest, too wide for its doorways, and nothing is caged there. */
const NESTED = new Set(LOOKS.flatMap((look) => look.boss ?? []))

/**
 * The most a creature's drawn body may reach in a room `room` tall, in world units: under the
 * lowest thing that can hang over it. A caged lamp, a beam and a lintel hang `FITTING_DEPTH` down;
 * over a boss's nest a lamp is set flush and nothing else hangs (`decor.ts`).
 */
export function headroom(def: EnemyDef, room: number): number {
  return room - (NESTED.has(def.id) ? FLUSH_DEPTH : FITTING_DEPTH)
}

/**
 * How high the drawn body reaches as posed, eyes included, in the group's own units, where the
 * body stands one high. Only a part whose box can reach above `from` is measured vertex by vertex,
 * which spares every creature that is nowhere near the ceiling; when none can, the answer is no
 * higher than `from`.
 */
function highestPoint(view: EnemyView, from: number): number {
  view.body.updateMatrix()
  const m = view.body.matrix.elements
  let highest = -Infinity
  for (const look of view.body.children) {
    if (!look.visible) continue
    for (const part of look.children) {
      if (!(part instanceof THREE.Mesh) || !part.visible) continue
      if (part.name === '') {
        // An eye is a sphere: it reaches its radius, times how far the body stretches it, above its middle.
        const p = part.position
        const stretch = Math.hypot(m[1], m[5], m[9]) * part.scale.x
        highest = Math.max(highest, m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13] + stretch)
        continue
      }
      const geometry = part.geometry
      if (!geometry.boundingBox) geometry.computeBoundingBox()
      const { min, max } = geometry.boundingBox!
      const bound =
        m[13] +
        Math.max(m[1] * min.x, m[1] * max.x) +
        Math.max(m[5] * min.y, m[5] * max.y) +
        Math.max(m[9] * min.z, m[9] * max.z)
      if (bound <= Math.max(highest, from)) continue
      const points = geometry.getAttribute('position')
      for (let i = 0; i < points.count; i++) {
        const y = m[1] * points.getX(i) + m[5] * points.getY(i) + m[9] * points.getZ(i) + m[13]
        highest = Math.max(highest, y)
      }
    }
  }
  return highest
}

/**
 * Press a posed body down so that it stays under `limit`, in world units. It is the group that is
 * pressed, along the world's up and after the body has turned and been seated, so the foot stays
 * on the floor and a reared body is flattened rather than tipped further back. A creature stands
 * as high as the group's scale, and a pose no taller than that is never pressed.
 */
export function fitUnder(view: EnemyView, limit: number): void {
  const size = view.group.scale.x
  view.group.scale.y = size
  const band = Math.max(0, Math.min(EASE, limit - size))
  const knee = limit - band
  const top = highestPoint(view, knee / size) * size
  if (top <= knee) return
  const reach = band > 0 ? knee + band * Math.tanh((top - knee) / band) : limit
  view.group.scale.y = (size * reach) / top
}

export function poseEnemy(
  view: EnemyView,
  enemy: Enemy,
  cellSize: number,
  roomHeight: number,
): void {
  view.group.position.set(enemy.x * cellSize, 0, enemy.z * cellSize)
  view.group.rotation.y = enemy.facing
  // A dying creature is posed by the death stage (`deaths.ts`), which owns its
  // body, its skin and its pool from the tick it dies.
  if (!isAlive(enemy.mind)) return
  const look = condition(enemy)
  view.group.scale.setScalar(enemy.def.height * roomHeight * look.size)
  view.skin.skinPale.value = look.pale
  view.skin.skinTintAmount.value = look.tint
  view.skin.skinGlow.value = look.glow
  view.body.scale.set(...look.scale)
  for (const glint of view.glints) glint.scale.setScalar(glint.userData.radius * (1 + look.glow))

  if (view.enraged) {
    const phase = activeDef(enemy.mind, enemy.def) !== enemy.def
    view.enraged.visible = phase
    view.calm.visible = !phase
  }

  view.body.rotation.set(0, 0, 0)
  view.body.position.y = 0
  const pose = poseChannels(enemy)
  turn(view, enemy, pose)
  // Whatever else it is doing, a sidestep leaves the floor.
  view.body.position.y += pose.slip * SLIP
  fitUnder(view, headroom(enemy.def, roomHeight))
}

/** Roll, swing and reshape a living body for what it is doing. */
function turn(view: EnemyView, enemy: Enemy, pose: PoseChannels): void {
  // A blow, a stagger and a wind-up are their own poses.
  const { state } = enemy.mind
  if (enemy.shoveTime > 0 || state === 'pain' || state === 'attack') return
  const { tilt, look, rear, paw, charge, daze, tuck, panic, gurgle, chitter, scrape } = pose
  const { lay, roar, graze, perch, drift, beat, pace, sleep } = pose
  const roaring = enemy.roarTime > 0 ? 1 : 0
  const x =
    rear * REAR -
    paw * PAW * (1 + 0.6 * Math.sin(enemy.age * 20)) -
    charge * PAW * 0.6 -
    graze * PAW +
    perch * PAW
  const y = look * LOOK + daze * 0.4 + panic * 0.3 + chitter * 0.3 + roar * 0.2 + pace * 0.3
  const z =
    tilt * TILT + daze * 0.35 + scrape * 0.14 + panic * 0.15 + drift * 0.2 + beat * 0.2 + pace * 0.1
  view.body.scale.y *= 1 + perch * 0.2 - sleep * 0.4 + drift * 0.08
  view.body.scale.x *= 1 + sleep * 0.15
  view.body.scale.z *= 1 + sleep * 0.1
  view.body.scale.y *= 1 + rear * 0.25 - charge * 0.2 - tuck * 0.4 + gurgle * 0.12
  view.body.scale.x *= 1 + tuck * 0.1 + gurgle * (0.2 + 0.08 * Math.sin(enemy.age * 16))
  view.body.scale.z *= 1 + charge * 0.3 - tuck * 0.3
  // A roar stretches up without leaning back, which from the player's eye would
  // show her underside and hide her face.
  view.body.scale.y *= 1 + roaring * 0.25 - lay * 0.3
  view.body.scale.x *= 1 + lay * 0.3
  if (x === 0 && y === 0 && z === 0) return
  view.body.rotation.set(x, y, z)
  // Every model stands with its foot at 0. Rolling or rearing swings one edge
  // under the floor, so the body is moved until its lowest point is on it
  // again: neither through the floor nor hovering over it.
  view.body.position.y = -lowestPoint(view)
}

export function disposeEnemyMeshes(): void {
  for (const { creature, calm, enraged } of models.values()) {
    for (const anatomy of [creature.anatomy, creature.enraged]) {
      if (anatomy) for (const geo of geometries(anatomy)) geo.dispose()
    }
    for (const set of [calm, enraged]) {
      set?.map.dispose()
      set?.glow?.dispose()
      set?.shell?.dispose()
    }
  }
  models.clear()
}
