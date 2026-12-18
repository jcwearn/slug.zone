/**
 * The light grid exactly as it was before ceiling lamps (SLZ-100), kept verbatim so a test can
 * hold the new bake to "within 1.25 times today's load time" and the wall lamps to today's. It is
 * not used by the game.
 */
import { RAMPS } from '../data/palette.ts'
import { raycast } from '../engine/collision.ts'
import { mulberry32 } from '../engine/math.ts'
import { cellAt, type Level } from './level.ts'

/**
 * Where the lamps hang and what light each level bakes from them.
 *
 * Pure grid maths, so it can be asserted in node. `lighting.ts` uploads the
 * result and teaches the materials to read it.
 */

/** Light texels along one side of a cell. */
export const TEXELS_PER_CELL = 8

/** How far a lamp's light carries, in cells. */
export const LAMP_REACH = 4
/** No two lamps closer than this, in cells, or their pools merge into one. */
const LAMP_SPACING = 3.6
/** The share of wall faces the seeded rule offers a lamp to. */
const LAMP_CHANCE = 0.25
/** How far a lamp stands from the middle of its cell towards its wall, in cells. */
const LAMP_OFFSET = 0.35
const LAMP_STRENGTH = 1.15
/** Distance from a wall, in cells, over which corner shading fades out. */
const SHADE_WIDTH = 0.6
/** Light left against one wall. */
const AT_WALL = 0.5

export const FOUR_WAYS = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
] as const

export interface Lamp {
  /** The floor cell the lamp hangs in. */
  cellX: number
  cellZ: number
  /** Towards the wall it is mounted on. */
  dx: number
  dz: number
  /** Where its light comes from, in grid units. */
  x: number
  z: number
}

/** A stable seed for a place on a level, so set dressing never moves between runs. */
export function placeSeed(levelId: string, ...parts: number[]): number {
  let h = 2166136261
  for (const ch of levelId) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  for (const part of parts) h = Math.imul(h ^ part, 16777619)
  return h >>> 0
}

export function placeLamps(level: Level): Lamp[] {
  const lamps: Lamp[] = []
  for (let z = 0; z < level.height; z++) {
    for (let x = 0; x < level.width; x++) {
      if (!cellAt(level, x, z)?.floor) continue
      FOUR_WAYS.forEach(([dx, dz], way) => {
        // A plain wall only: a lamp on a door or a secret panel would hang in
        // the air once the leaf rose.
        if (!cellAt(level, x + dx, z + dz)?.wall) return
        if (mulberry32(placeSeed(level.id, x, z, way))() >= LAMP_CHANCE) return
        const lx = x + 0.5 + dx * LAMP_OFFSET
        const lz = z + 0.5 + dz * LAMP_OFFSET
        if (lamps.some((l) => Math.hypot(l.x - lx, l.z - lz) < LAMP_SPACING)) return
        lamps.push({ cellX: x, cellZ: z, dx, dz, x: lx, z: lz })
      })
    }
  }
  // A hidden room always has a lamp of its own, on the wall the player sees as the way in opens.
  const hidden = level.plan?.secret
  if (hidden) {
    const { dx, dz } = hidden
    let x = hidden.x
    let z = hidden.z
    while (cellAt(level, x + dx, z + dz)?.floor) {
      x += dx
      z += dz
    }
    const lx = x + 0.5 + dx * LAMP_OFFSET
    const lz = z + 0.5 + dz * LAMP_OFFSET
    const inside = new Set(level.plan!.rooms[hidden.room].cells)
    const own = lamps.filter((l) => !inside.has(l.cellZ * level.width + l.cellX))
    own.push({ cellX: x, cellZ: z, dx, dz, x: lx, z: lz })
    return own
  }
  return lamps
}

export interface LightGrid {
  width: number
  height: number
  /** RGBA per texel: lamp light at half scale, then corner shading. */
  data: Uint8Array<ArrayBuffer>
}

/**
 * Light reaches a door or secret cell from whichever side can see it -- the
 * leaf fills the cell, so what is baked inside is only seen once it has risen.
 * Everything else stops at the first solid cell.
 */
function sees(level: Level, lamp: Lamp, x: number, z: number): boolean {
  const dx = x - lamp.x
  const dz = z - lamp.z
  const distance = Math.hypot(dx, dz)
  if (distance === 0) return true
  const hit = raycast(level, lamp.x, lamp.z, dx, dz, distance)
  if (!hit) return true
  const cell = cellAt(level, Math.floor(x), Math.floor(z))
  return Boolean(cell?.door) && hit.cellX === cell?.x && hit.cellZ === cell?.z
}

/**
 * Corner shading: 1 in the open, dimmer against a wall, dimmest where two
 * walls meet. Inside solid rock it holds the against-a-wall value, so the
 * texture filter cannot brighten a floor's edge from the far side of it.
 */
function shade(level: Level, x: number, z: number): number {
  const cx = Math.floor(x)
  const cz = Math.floor(z)
  const solid = (ox: number, oz: number) => {
    const cell = cellAt(level, cx + ox, cz + oz)
    return !cell || Boolean(cell.wall ?? cell.void ?? cell.door)
  }
  const own = cellAt(level, cx, cz)
  if (!own || (own.wall ?? own.void)) return AT_WALL

  let alongX = SHADE_WIDTH
  let alongZ = SHADE_WIDTH
  let diagonal = SHADE_WIDTH
  for (let oz = -1; oz <= 1; oz++) {
    for (let ox = -1; ox <= 1; ox++) {
      if ((ox === 0 && oz === 0) || !solid(ox, oz)) continue
      const gapX = Math.max(cx + ox - x, 0, x - (cx + ox + 1))
      const gapZ = Math.max(cz + oz - z, 0, z - (cz + oz + 1))
      if (oz === 0) alongX = Math.min(alongX, gapX)
      else if (ox === 0) alongZ = Math.min(alongZ, gapZ)
      else diagonal = Math.min(diagonal, Math.hypot(gapX, gapZ))
    }
  }
  const side = (gap: number) => {
    const t = gap / SHADE_WIDTH
    return AT_WALL + (1 - AT_WALL) * t * t * (3 - 2 * t)
  }
  // The diagonal only counts where neither side does: the outside of a corner.
  const beside = alongX < SHADE_WIDTH || alongZ < SHADE_WIDTH
  return beside ? side(alongX) * side(alongZ) : side(diagonal)
}

/**
 * A lamp in each hallway of a generated floor, the exit seal's included, or the door set back in
 * it is nearly black from across a room. Light only: there is no fixture to draw.
 */
export function hallwayLamps(level: Level): Lamp[] {
  if (!level.plan) return []
  return level.cells
    .filter(
      (c) => c.door && (c.door.seal || level.plan!.doors.some((d) => d.x === c.x && d.z === c.z)),
    )
    .map((c) => ({ cellX: c.x, cellZ: c.z, dx: 0, dz: 0, x: c.x + 0.5, z: c.z + 0.5 }))
}

export function bakeLight(level: Level, lamps: readonly Lamp[]): LightGrid {
  const width = level.width * TEXELS_PER_CELL
  const height = level.height * TEXELS_PER_CELL
  const data = new Uint8Array(width * height * 4)
  const colour = RAMPS.lamp[5]
  const channels = [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255]
  const lit = [...lamps, ...hallwayLamps(level)]

  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const x = (i + 0.5) / TEXELS_PER_CELL
      const z = (j + 0.5) / TEXELS_PER_CELL
      const cell = cellAt(level, Math.floor(x), Math.floor(z))
      let light = 0
      if (cell && !(cell.wall ?? cell.void)) {
        for (const lamp of lit) {
          const distance = Math.hypot(x - lamp.x, z - lamp.z)
          if (distance > LAMP_REACH || !sees(level, lamp, x, z)) continue
          light += Math.pow(1 - distance / LAMP_REACH, 1.6) * LAMP_STRENGTH
        }
      }
      const at = (j * width + i) * 4
      // Half scale, so two overlapping pools still have headroom.
      for (let c = 0; c < 3; c++) data[at + c] = Math.min(255, (channels[c] / 255) * light * 127)
      data[at + 3] = shade(level, x, z) * 255
    }
  }
  return { width, height, data }
}
