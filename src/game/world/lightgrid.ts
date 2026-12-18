import { raycast } from '../engine/collision.ts'
import { mulberry32 } from '../engine/math.ts'
import { cellAt, type Level } from './level.ts'
import { moodOf } from './mood.ts'
import { fittingAt } from './themes.ts'
import { RAMPS } from '../data/palette.ts'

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
  /** Hangs from the ceiling and gives the level's `ceiling` strength, not a wall lamp's. */
  overhead?: true
}

/**
 * The lamp light, before the lamp's colour, that a floor square needs to count as lit. Below it
 * the floor is a step from black on screen and the square reads as no lamp's.
 */
export const LIT_MIN = 0.095
/**
 * Where ceiling lamps may not hang: closer than this to the middle of the hidden wall. A wall face
 * samples the grid up to 1.2 cells from that point, so lamps beyond `LAMP_REACH` plus that give
 * its clue no light, and it is as faint as ever.
 */
const SECRET_CLEAR = LAMP_REACH + 1.2

/** The green a tank of brine spills, and how far and how strongly. */
const SPILL_COLOUR = RAMPS.lime[4]
const SPILL_REACH = 2.4
const SPILL_STRENGTH = 0.5
/** Two tanks side by side may not light the floor in front brighter than this. */
const SPILL_MAX = 0.75

/** What one lamp gives a point it can see, before its colour. */
function lampLight(level: Level, lamp: Lamp, x: number, z: number, ceiling: number): number {
  const distance = Math.hypot(x - lamp.x, z - lamp.z)
  if (distance > LAMP_REACH || !sees(level, lamp, x, z)) return 0
  return Math.pow(1 - distance / LAMP_REACH, 1.6) * LAMP_STRENGTH * (lamp.overhead ? ceiling : 1)
}

/** A stable seed for a place on a level, so set dressing never moves between runs. */
export function placeSeed(levelId: string, ...parts: number[]): number {
  let h = 2166136261
  for (const ch of levelId) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  for (const part of parts) h = Math.imul(h ^ part, 16777619)
  return h >>> 0
}

export function placeWallLamps(level: Level): Lamp[] {
  const lamps: Lamp[] = []
  for (let z = 0; z < level.height; z++) {
    for (let x = 0; x < level.width; x++) {
      if (!cellAt(level, x, z)?.floor) continue
      FOUR_WAYS.forEach(([dx, dz], way) => {
        // A plain wall only: a lamp on a door or a secret panel would hang in
        // the air once the leaf rose.
        const wall = cellAt(level, x + dx, z + dz)?.wall
        if (!wall || fittingAt(level.id, wall)) return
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

/**
 * Lamps hung from the ceiling of each room, until every floor square of it has lamp light.
 *
 * Wall lamps are a quarter of the wall faces at a spacing, so a third of a floor sits out of every
 * one's reach. This adds, room by room, the lamp that lifts the most dark squares above `LIT_MIN`,
 * counting what every lamp so far gives them together. It reads no random stream: the same floor
 * always hangs the same lamps. Squares near the hidden wall are left to the wall lamps, or the
 * clue would be lit better than it is.
 */
function ceilingLamps(level: Level, others: readonly Lamp[]): Lamp[] {
  const mood = moodOf(level.id)
  const secret = level.plan?.secret
  const clear = (x: number, z: number) =>
    !secret || Math.hypot(x - (secret.x + 0.5), z - (secret.z + 0.5)) >= SECRET_CLEAR

  const groups = new Map<number, number[]>()
  const roomOf = new Map<number, number>()
  // A hidden room has a lamp of its own.
  const hidden = new Set<number>()
  for (const room of level.plan?.rooms ?? []) {
    for (const c of room.cells) {
      if (room.role === 'secret') hidden.add(c)
      else roomOf.set(c, room.id)
    }
  }
  level.cells.forEach((cell, index) => {
    if (!cell.floor || hidden.has(index)) return
    const room = roomOf.get(index) ?? -1
    const list = groups.get(room) ?? []
    list.push(index)
    groups.set(room, list)
  })

  const centre = (index: number) => ({
    x: (index % level.width) + 0.5,
    z: Math.floor(index / level.width) + 0.5,
  })
  const light = new Map<number, number>()
  const near = (index: number, lamp: Lamp) => {
    const c = centre(index)
    return Math.abs(c.x - lamp.x) <= LAMP_REACH && Math.abs(c.z - lamp.z) <= LAMP_REACH
  }
  for (const [, cells] of groups)
    for (const index of cells) {
      const c = centre(index)
      let sum = 0
      for (const lamp of others)
        if (near(index, lamp)) sum += lampLight(level, lamp, c.x, c.z, mood.ceiling)
      light.set(index, sum)
    }

  const out: Lamp[] = []
  for (const [, cells] of groups) {
    const dark = new Set(cells.filter((i) => light.get(i)! < LIT_MIN))
    while (dark.size > 0) {
      let best: Lamp | null = null
      let bestScore = 0
      let bestGain: [number, number][] = []
      for (const index of cells) {
        const c = centre(index)
        if (!clear(c.x, c.z)) continue
        const lamp: Lamp = {
          cellX: index % level.width,
          cellZ: Math.floor(index / level.width),
          dx: 0,
          dz: 0,
          x: c.x,
          z: c.z,
          overhead: true,
        }
        const gain: [number, number][] = []
        let score = 0
        for (const d of dark) {
          if (!near(d, lamp)) continue
          const at = centre(d)
          const add = lampLight(level, lamp, at.x, at.z, mood.ceiling)
          if (add === 0) continue
          gain.push([d, add])
          if (light.get(d)! + add >= LIT_MIN) score += 1000
          score += add
        }
        if (score > bestScore) {
          best = lamp
          bestScore = score
          bestGain = gain
        }
      }
      if (!best || bestScore < 1000) break
      out.push(best)
      for (const [d, add] of bestGain) {
        light.set(d, light.get(d)! + add)
        if (light.get(d)! >= LIT_MIN) dark.delete(d)
      }
    }
  }
  return out
}

export function placeLamps(level: Level): Lamp[] {
  const wall = placeWallLamps(level)
  return [...wall, ...ceilingLamps(level, [...wall, ...hallwayLamps(level)])]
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

/** The floor squares in front of each tank, where its brine spills. They are not lamps and take no part in counting lit floor. */
export function tankSpills(level: Level): Lamp[] {
  const out: Lamp[] = []
  for (const c of level.cells) {
    if (fittingAt(level.id, c.wall) !== 'tank') continue
    for (const [dx, dz] of FOUR_WAYS) {
      if (!cellAt(level, c.x + dx, c.z + dz)?.floor) continue
      out.push({
        cellX: c.x + dx,
        cellZ: c.z + dz,
        dx: -dx,
        dz: -dz,
        x: c.x + 0.5 + dx * 0.56,
        z: c.z + 0.5 + dz * 0.56,
      })
    }
  }
  return out
}

/**
 * `withSpill` is whether a tank's green is added; the lit-floor count leaves it out, since a floor
 * that only a tank lights has no lamp.
 */
export function bakeLight(level: Level, lamps: readonly Lamp[], withSpill = true): LightGrid {
  const width = level.width * TEXELS_PER_CELL
  const height = level.height * TEXELS_PER_CELL
  const data = new Uint8Array(width * height * 4)
  const mood = moodOf(level.id)
  const colour = mood.lamp
  const channels = [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255]
  const lit = [...lamps, ...hallwayLamps(level)]
  const spills = withSpill ? tankSpills(level) : []
  const spillChannels = [(SPILL_COLOUR >> 16) & 255, (SPILL_COLOUR >> 8) & 255, SPILL_COLOUR & 255]

  for (let cz = 0; cz < level.height; cz++) {
    for (let cx = 0; cx < level.width; cx++) {
      const cell = cellAt(level, cx, cz)
      const open = Boolean(cell) && !(cell!.wall ?? cell!.void)
      // The lamps that can reach any texel of this cell, found once for its 64 texels.
      const reaching = open
        ? lit.filter(
            (l) =>
              Math.max(cx - l.x, 0, l.x - (cx + 1)) <= LAMP_REACH &&
              Math.max(cz - l.z, 0, l.z - (cz + 1)) <= LAMP_REACH,
          )
        : []
      const spilling = open
        ? spills.filter(
            (l) =>
              Math.max(cx - l.x, 0, l.x - (cx + 1)) <= SPILL_REACH &&
              Math.max(cz - l.z, 0, l.z - (cz + 1)) <= SPILL_REACH,
          )
        : []
      for (let j = cz * TEXELS_PER_CELL; j < (cz + 1) * TEXELS_PER_CELL; j++) {
        for (let i = cx * TEXELS_PER_CELL; i < (cx + 1) * TEXELS_PER_CELL; i++) {
          const x = (i + 0.5) / TEXELS_PER_CELL
          const z = (j + 0.5) / TEXELS_PER_CELL
          let light = 0
          for (const lamp of reaching) light += lampLight(level, lamp, x, z, mood.ceiling)
          let brine = 0
          for (const spill of spilling) {
            // Only the room side of the tank's face: nothing beside or behind it is lit by it.
            if ((x - spill.x) * -spill.dx + (z - spill.z) * -spill.dz < 0) continue
            const d = Math.hypot(x - spill.x, z - spill.z)
            // The floor square in front of the tank is open and convex, so its own texels need no ray.
            const here = Math.floor(x) === spill.cellX && Math.floor(z) === spill.cellZ
            if (d < SPILL_REACH && (here || sees(level, spill, x, z)))
              brine += Math.pow(1 - d / SPILL_REACH, 1.5) * SPILL_STRENGTH
          }
          brine = Math.min(brine, SPILL_MAX)
          const at = (j * width + i) * 4
          // Half scale, so two overlapping pools still have headroom.
          for (let c = 0; c < 3; c++)
            data[at + c] = Math.min(
              255,
              ((channels[c] / 255) * light + (spillChannels[c] / 255) * brine) * 127,
            )
          data[at + 3] = shade(level, x, z) * 255
        }
      }
    }
  }
  return { width, height, data }
}

/**
 * What the lamps give the floor at a point, per colour channel and as a multiple of one unit of
 * lamp light (0 to 2), read back out of a baked grid. The held weapon takes its light from here.
 */
export function lampLightAt(
  data: ArrayLike<number>,
  gridWidth: number,
  x: number,
  z: number,
): [number, number, number] {
  const height = data.length / 4 / gridWidth
  const i = Math.max(0, Math.min(gridWidth - 1, Math.floor(x * TEXELS_PER_CELL)))
  const j = Math.max(0, Math.min(height - 1, Math.floor(z * TEXELS_PER_CELL)))
  const at = (j * gridWidth + i) * 4
  return [data[at] / 127, data[at + 1] / 127, data[at + 2] / 127]
}
