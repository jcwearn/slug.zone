import * as THREE from 'three'
import { RAMPS } from '../data/palette.ts'
import { mulberry32 } from '../engine/math.ts'
import { texture } from '../engine/textures.ts'
import { cellAt, type Level } from './level.ts'
import { lightMaterial } from './lighting.ts'
import { FOUR_WAYS, placeSeed, type Lamp } from './lightgrid.ts'

/**
 * Lamp cages, pipes, drains and crates.
 *
 * All of it is picture: nothing here is in the grid, so collision, line of
 * sight and the bot never hear of it. Placement is seeded from the level, so
 * a room is furnished the same way every time.
 */

/** Fraction of a room's height at which a lamp and a pipe hang. */
const LAMP_Y = 0.78
const PIPE_Y = 0.92
/**
 * A crate's side in world units. No bigger than the player's radius, so a
 * body stopped by the two walls of a corner has hardly begun to overlap it.
 */
export const CRATE_SIZE = 1
/** Gap between a crate and the walls it sits against. */
export const CRATE_GAP = 0.06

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
  /** Which corner of its cell each crate is pushed into. */
  crates: { x: number; z: number; dx: number; dz: number }[]
}

export function placeDecor(level: Level, lamps: readonly Lamp[]): Decor {
  const decor: Decor = { pipes: [], drains: [], crates: [] }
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

      if (occupied.has(`${x},${z}`)) continue
      // A doorway is a passage, not a place to stack things.
      if (FOUR_WAYS.some(([dx, dz]) => isDoor(x + dx, z + dz))) continue
      for (const [dx, dz] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        if (!isWall(x + dx, z) || !isWall(x, z + dz)) continue
        // One cell wide is a corridor, and a crate in it looks like a block.
        if (isWall(x - dx, z) || isWall(x, z - dz)) continue
        if (chance(0.5, x, z, 3)) decor.crates.push({ x, z, dx, dz })
        break
      }
    }
  }
  for (const room of level.plan?.rooms ?? []) decor.drains.push(...room.drains)
  return decor
}

/** Where a crate's middle is, in world units. */
export function cratePosition(
  crate: Decor['crates'][number],
  cellSize: number,
): { x: number; z: number } {
  const inset = cellSize / 2 - CRATE_SIZE / 2 - CRATE_GAP
  return {
    x: (crate.x + 0.5) * cellSize + crate.dx * inset,
    z: (crate.z + 0.5) * cellSize + crate.dz * inset,
  }
}

export interface DecorMeshes {
  group: THREE.Group
  dispose(): void
}

export function buildDecor(level: Level, lamps: readonly Lamp[]): DecorMeshes {
  const s = level.cellSize
  const h = level.wallHeight
  const decor = placeDecor(level, lamps)
  const group = new THREE.Group()
  const disposables: { dispose(): void }[] = []

  const lit = (color: number) => lightMaterial(new THREE.MeshLambertMaterial({ color }), 'body')
  const steel = lit(RAMPS.steel[4])
  const darkSteel = lit(RAMPS.steel[1])
  const pipe = lit(RAMPS.rust[3])
  const wood = lightMaterial(new THREE.MeshLambertMaterial({ map: texture('crate') }), 'body')
  // Basic, so a lamp is the brightest thing on its wall whatever the light does.
  const bulb = new THREE.MeshBasicMaterial({ color: RAMPS.lamp[6] })
  disposables.push(steel, darkSteel, pipe, wood, bulb)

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

  scatter(
    new THREE.BoxGeometry(CRATE_SIZE, CRATE_SIZE, CRATE_SIZE),
    wood,
    decor.crates.map((c) => ({ ...cratePosition(c, s), y: CRATE_SIZE / 2, yaw: 0 })),
  )

  return {
    group,
    dispose() {
      for (const d of disposables) d.dispose()
    },
  }
}
