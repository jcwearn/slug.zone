import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RAMPS } from '../data/palette.ts'
import { mulberry32 } from '../engine/math.ts'
import { cellAt, type Level } from './level.ts'
import { lightMaterial } from './lighting.ts'
import { moodOf } from './mood.ts'
import { fittingAt } from './themes.ts'
import { FOUR_WAYS, placeSeed, type Lamp } from './lightgrid.ts'
import {
  ceilingParts,
  ceilingSpans,
  doorFrames,
  FITTING_DEPTH,
  FRAME_STUFF,
  frameGeometries,
  type Stuff,
} from './fittings.ts'
import { skinTexture } from '../engine/textures.ts'

/**
 * Lamp cages, pipes, drains and brine drums.
 *
 * All of it is picture: nothing here is in the grid, so collision, line of
 * sight and the bot never hear of it. Placement is seeded from the level, so
 * a room is furnished the same way every time.
 */

/** Fraction of a room's height at which a lamp and a pipe hang. */
const LAMP_Y = 0.78
const PIPE_Y = 0.92
/**
 * A drum's width in world units. No bigger than the player's radius, so a
 * body stopped by the two walls of a corner has hardly begun to overlap it.
 */
export const DRUM_SIZE = 0.85
export const DRUM_HEIGHT = 1.15
/** Gap between a drum and the walls it sits against. */
export const DRUM_GAP = 0.06

/** Every colour a drum is drawn in, all palette entries. */
export const DRUM_COLOURS = {
  body: RAMPS.ice[4],
  band: RAMPS.ice[7],
  rim: RAMPS.steel[2],
  lid: RAMPS.steel[5],
  wet: RAMPS.ice[5],
} as const

/** A face of a wall, seen from the floor cell in front of it. */
interface Face {
  x: number
  z: number
  dx: number
  dz: number
}

export interface Decor {
  pipes: Face[]
  drains: { x: number; z: number }[]
  /** Which corner of its cell each drum is pushed into; one in each fight or exit room. */
  drums: { x: number; z: number; dx: number; dz: number }[]
}

export function placeDecor(level: Level, lamps: readonly Lamp[]): Decor {
  const decor: Decor = { pipes: [], drains: [], drums: [] }
  const occupied = new Set(
    [...level.entities, level.playerStart].map((e) => `${Math.floor(e.x)},${Math.floor(e.z)}`),
  )
  const chance = (p: number, ...parts: number[]) => mulberry32(placeSeed(level.id, ...parts))() < p
  const isWall = (x: number, z: number) => Boolean(cellAt(level, x, z)?.wall)
  const isDoor = (x: number, z: number) => {
    const cell = cellAt(level, x, z)
    return Boolean(cell?.door)
  }

  for (let z = 0; z < level.height; z++) {
    for (let x = 0; x < level.width; x++) {
      if (!cellAt(level, x, z)?.floor) continue

      FOUR_WAYS.forEach(([dx, dz], way) => {
        if (!isWall(x + dx, z + dz)) return
        // A tank or a rack fills its wall and has nothing run across it.
        if (fittingAt(level.id, cellAt(level, x + dx, z + dz)?.wall)) return
        if (lamps.some((l) => l.cellX === x && l.cellZ === z && l.dx === dx && l.dz === dz)) return
        // Chosen by the stretch of wall rather than by the cell, so a pipe
        // runs for several cells instead of appearing in stubs.
        const along = dx === 0 ? x : z
        const line = dx === 0 ? z : x
        // A pipe broken at the hidden wall would point at it: that stretch has none.
        const hidden = level.plan?.secret
        if (
          hidden &&
          (dx === 0
            ? hidden.z === z + dz && Math.floor(hidden.x / 4) === Math.floor(x / 4)
            : hidden.x === x + dx && Math.floor(hidden.z / 4) === Math.floor(z / 4))
        )
          return
        if (chance(0.22, way, line, Math.floor(along / 4), 1)) decor.pipes.push({ x, z, dx, dz })
      })

      // A generated floor's drains are the planned ones, which only a second wave uses; none are scattered.
      if (!level.plan && chance(0.04, x, z, 2)) decor.drains.push({ x, z })
    }
  }

  /** The corner of a cell a prop may stand in: two walls meet, and it is not a corridor or a doorway, nor an entity's cell unless `crowded` allows one. */
  const cornerOf = (x: number, z: number, crowded = false): { dx: number; dz: number } | null => {
    if (!crowded && occupied.has(`${x},${z}`)) return null
    // A doorway is a passage, not a place to stack things.
    if (FOUR_WAYS.some(([dx, dz]) => isDoor(x + dx, z + dz))) return null
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      if (!isWall(x + dx, z) || !isWall(x, z + dz)) continue
      // One cell wide is a corridor, and a drum in it looks like a block.
      if (isWall(x - dx, z) || isWall(x, z - dz)) continue
      return { dx, dz }
    }
    return null
  }

  // The start, the hidden room and the Matriarch's nest stay bare. The pick
  // is by placeSeed, so no random stream moves.
  for (const room of level.plan?.rooms ?? []) {
    if (room.role !== 'fight' && room.role !== 'exit') continue
    if (room.role === 'exit' && level.boss) continue
    const cornersWhere = (crowded: boolean) =>
      room.cells
        .map((i) => ({ x: i % level.width, z: Math.floor(i / level.width) }))
        .flatMap(({ x, z }) => {
          const corner = cornerOf(x, z, crowded)
          return corner ? [{ x, z, ...corner }] : []
        })
    // A room whose only corners have a creature standing in them still has its drum: a drum is
    // picture only, and a room without one reads as a different kind of room.
    let corners = cornersWhere(false)
    if (corners.length === 0) corners = cornersWhere(true)
    if (corners.length === 0) continue
    const pick = Math.floor(mulberry32(placeSeed(level.id, room.id, 5))() * corners.length)
    decor.drums.push(corners[pick])
  }
  for (const room of level.plan?.rooms ?? []) decor.drains.push(...room.drains)
  return decor
}

/** Where a drum's middle is, in world units. */
export function drumPosition(
  drum: Decor['drums'][number],
  cellSize: number,
): { x: number; z: number } {
  const inset = cellSize / 2 - DRUM_SIZE / 2 - DRUM_GAP
  return {
    x: (drum.x + 0.5) * cellSize + drum.dx * inset,
    z: (drum.z + 0.5) * cellSize + drum.dz * inset,
  }
}

/**
 * How far below the ceiling a lamp in the Matriarch's nest comes. Breathing where she stands she
 * rises to 0.96 of the room, past the cage, and walking, winding up, roaring and rearing to call
 * take her through the ceiling itself. So over her ground a lamp is a panel against the ceiling:
 * she meets one only where she already passes the ceiling, and it is hidden where she is, as the
 * ceiling is. The ceiling beams and lintels of `fittings.ts` stay out of her room for the same reason.
 */
export const FLUSH_DEPTH = 0.04

/** The three parts of a ceiling fitting in a room `h` tall, centred under its lamp. */
export function fittingGeometries(
  h: number,
): Record<'plate' | 'bulb' | 'cage', THREE.BufferGeometry> {
  const bars = [-0.27, 0.27].flatMap((x) =>
    [-0.27, 0.27].map((z) => new THREE.BoxGeometry(0.05, 0.24, 0.05).translate(x, h - 0.18, z)),
  )
  return {
    plate: new THREE.BoxGeometry(0.9, 0.06, 0.9).translate(0, h - 0.03, 0),
    bulb: new THREE.BoxGeometry(0.46, 0.16, 0.46).translate(0, h - 0.14, 0),
    cage: mergeGeometries(
      [...bars, new THREE.BoxGeometry(0.62, 0.03, 0.62).translate(0, h - FITTING_DEPTH + 0.015, 0)],
      false,
    ),
  }
}

/** The two parts of a lamp set flush in the ceiling of a room `h` tall: a steel rim and the glass. */
export function flushGeometries(h: number): Record<'plate' | 'bulb', THREE.BufferGeometry> {
  return {
    plate: new THREE.BoxGeometry(0.8, 0.03, 0.8).translate(0, h - 0.015, 0),
    bulb: new THREE.BoxGeometry(0.5, 0.02, 0.5).translate(0, h - FLUSH_DEPTH + 0.01, 0),
  }
}

/** The cells of the room the level's boss keeps to, which on a generated floor is its exit room. */
export function nestCells(level: Level): Set<number> {
  const nest = level.boss ? level.plan?.rooms.find((r) => r.role === 'exit') : undefined
  return new Set(nest?.cells ?? [])
}

export interface DecorMeshes {
  group: THREE.Group
  dispose(): void
}

export function buildDecor(level: Level, every: readonly Lamp[]): DecorMeshes {
  // Wall lamps and ceiling lamps are hung differently, and only the wall's take part in the dressing.
  const lamps = every.filter((l) => !l.overhead)
  const overhead = every.filter((l) => l.overhead)
  const s = level.cellSize
  const h = level.wallHeight
  const decor = placeDecor(level, lamps)
  const group = new THREE.Group()
  const disposables: { dispose(): void }[] = []

  const lit = (color: number) => lightMaterial(new THREE.MeshLambertMaterial({ color }), 'body')
  const steel = lit(RAMPS.steel[4])
  const darkSteel = lit(RAMPS.steel[1])
  const pipe = lit(RAMPS.rust[3])
  // Basic, so a lamp is the brightest thing on its wall whatever the light does.
  const bulb = new THREE.MeshBasicMaterial({ color: moodOf(level.id).bulb })
  disposables.push(steel, darkSteel, pipe, bulb)

  const dummy = new THREE.Object3D()
  /** One instanced mesh for every copy of a part. */
  const scatter = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    places: { x: number; y: number; z: number; yaw: number }[],
  ) => {
    disposables.push(geometry)
    const mesh = new THREE.InstancedMesh(geometry, material, places.length)
    places.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(0, p.yaw, 0)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    disposables.push(mesh)
    group.add(mesh)
  }

  /** A point `off` world units out from a wall face, at height `y`. */
  const onFace = (x: number, z: number, dx: number, dz: number, off: number, y: number) => ({
    x: (x + 0.5) * s + dx * (s / 2 - off),
    y,
    z: (z + 0.5) * s + dz * (s / 2 - off),
    // Local X runs along the wall, local Z out from it.
    yaw: dx === 0 ? 0 : Math.PI / 2,
  })
  const lampAt = (off: number, y: number) =>
    lamps.map((l) => onFace(l.cellX, l.cellZ, l.dx, l.dz, off, y))

  const lampY = h * LAMP_Y
  scatter(new THREE.BoxGeometry(0.6, 0.42, 0.22), bulb, lampAt(0.11, lampY))
  scatter(new THREE.BoxGeometry(0.86, 0.1, 0.4), steel, lampAt(0.2, lampY + 0.26))
  scatter(new THREE.BoxGeometry(0.72, 0.07, 0.34), steel, lampAt(0.17, lampY - 0.24))
  // The cage's two bars, just proud of the glass.
  for (const side of [-0.16, 0.16]) {
    scatter(
      new THREE.BoxGeometry(0.05, 0.46, 0.05).translate(side, 0, 0),
      darkSteel,
      lampAt(0.25, lampY),
    )
  }

  // A ceiling fitting is three merged parts, so every lamp of a level costs three draws in all,
  // and two more for the flush ones over a nest.
  const nest = nestCells(level)
  const inNest = (l: Lamp) => nest.has(l.cellZ * level.width + l.cellX)
  const hang = (some: Lamp[]) => some.map((l) => ({ x: l.x * s, y: 0, z: l.z * s, yaw: 0 }))
  const hung = hang(overhead.filter((l) => !inNest(l)))
  const fitting = fittingGeometries(h)
  scatter(fitting.plate, steel, hung)
  scatter(fitting.bulb, bulb, hung)
  scatter(fitting.cage, darkSteel, hung)
  const flat = hang(overhead.filter(inNest))
  if (flat.length > 0) {
    const flush = flushGeometries(h)
    scatter(flush.plate, steel, flat)
    scatter(flush.bulb, bulb, flat)
  }

  const made = (stuff: Stuff) => {
    const material =
      'skin' in stuff
        ? lightMaterial(new THREE.MeshLambertMaterial({ map: skinTexture(stuff.skin) }), 'body')
        : lit(RAMPS[stuff.ramp][stuff.step])
    disposables.push(material)
    return material
  }

  // Beams, girders, pipes, icicles or strands across the ceiling, every one of them above the head
  // of the tallest creature.
  const spans = ceilingSpans(level, overhead, nest).map((p) => ({ x: p.x, y: h, z: p.z, yaw: 0 }))
  for (const part of ceilingParts(level.id, s)) scatter(part.geometry, made(part.stuff), spans)

  // The same frame round every doorway and the exit seal, so nothing says what a room pays.
  const frame = doorFrames(level, nest)
  const shapes = frameGeometries(s, h)
  const framing = made(FRAME_STUFF[level.id] ?? { skin: 'iron' })
  scatter(
    shapes.post,
    framing,
    frame.posts.map((p) => ({ ...p, y: 0 })),
  )
  scatter(
    shapes.head,
    framing,
    frame.heads.map((p) => ({ ...p, y: 0 })),
  )

  const pipePlaces = decor.pipes.map((p) => onFace(p.x, p.z, p.dx, p.dz, 0.26, h * PIPE_Y))
  scatter(new THREE.CylinderGeometry(0.14, 0.14, s, 7).rotateZ(Math.PI / 2), pipe, pipePlaces)
  scatter(
    new THREE.CylinderGeometry(0.19, 0.19, 0.16, 7).rotateZ(Math.PI / 2),
    darkSteel,
    pipePlaces,
  )

  const floorPlaces = (y: number) =>
    decor.drains.map((d) => ({ x: (d.x + 0.5) * s, y, z: (d.z + 0.5) * s, yaw: 0 }))
  scatter(new THREE.PlaneGeometry(1.4, 1.4).rotateX(-Math.PI / 2), darkSteel, floorPlaces(0.01))
  for (const slat of [-0.45, -0.15, 0.15, 0.45]) {
    scatter(
      new THREE.PlaneGeometry(1.2, 0.1).rotateX(-Math.PI / 2).translate(0, 0, slat),
      steel,
      floorPlaces(0.02),
    )
  }

  const at = (y: number) => decor.drums.map((d) => ({ ...drumPosition(d, s), y, yaw: 0 }))
  const body = lit(DRUM_COLOURS.body)
  const band = lit(DRUM_COLOURS.band)
  const rim = lit(DRUM_COLOURS.rim)
  const lid = lit(DRUM_COLOURS.lid)
  // Basic, so the puddle reads as wet whatever the lamps do.
  const wet = new THREE.MeshBasicMaterial({ color: DRUM_COLOURS.wet })
  disposables.push(body, band, rim, lid, wet)
  const H = DRUM_HEIGHT
  const R = DRUM_SIZE / 2
  scatter(new THREE.CylinderGeometry(R, R, H, 12), body, at(H / 2))
  for (const y of [0.12, H - 0.12]) {
    scatter(new THREE.CylinderGeometry(R + 0.025, R + 0.025, 0.07, 12), rim, at(y))
  }
  scatter(new THREE.CylinderGeometry(R + 0.01, R + 0.01, 0.26, 12), band, at(H * 0.55))
  scatter(new THREE.CylinderGeometry(R - 0.02, R - 0.02, 0.03, 12), lid, at(H + 0.01))
  scatter(new THREE.CylinderGeometry(0.07, 0.07, 0.08, 6).translate(0.2, 0, 0.1), rim, at(H + 0.04))
  scatter(
    new THREE.CircleGeometry(0.3, 8).rotateX(-Math.PI / 2).translate(-0.35, 0, -0.45),
    wet,
    at(0.012),
  )

  return {
    group,
    dispose() {
      for (const d of disposables) d.dispose()
    },
  }
}
