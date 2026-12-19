import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { RampName } from '../data/palette.ts'
import { cellAt, type Level } from './level.ts'
import type { Lamp } from './lightgrid.ts'

/**
 * What crosses each level's ceiling, and the frame round every doorway.
 *
 * All of it is picture, like the rest of `decor.ts`: nothing here is in the grid, so collision,
 * line of sight and the bot never hear of it, and nothing here takes a random draw.
 */

/**
 * How far below the ceiling anything hung from it may reach, in world units. The tallest creature,
 * the Matriarch, STANDS 0.92 of a room's height, so the lowest point of a fitting is 0.08 of it
 * above her head and far above the player's eye. Every other creature's poses are pressed under
 * it (`headroom` in `enemies/render.ts`).
 */
export const FITTING_DEPTH = 0.3

/** What a part is made of: a painted skin, or one step of a palette ramp. */
export type Stuff = { skin: string } | { ramp: RampName; step: number }

export interface Part {
  /** Built about the point it hangs from, with the ceiling at y 0 and everything below it negative. */
  geometry: THREE.BufferGeometry
  stuff: Stuff
}

const box = (w: number, h: number, d: number, y: number, x = 0, z = 0) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z)
/** A rod along x, its middle `y` below the ceiling. */
const rod = (r: number, length: number, y: number, sides: number, z = 0, x = 0) =>
  new THREE.CylinderGeometry(r, r, length, sides).rotateZ(Math.PI / 2).translate(x, y, z)
/** A spike hung from the ceiling at (x, z), `long` deep. */
const spike = (r: number, long: number, sides: number, x: number, z: number) =>
  new THREE.ConeGeometry(r, long, sides).rotateX(Math.PI).translate(x, -long / 2, z)

const together = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts, false)

/** The fittings of one level for a cell `s` wide, each running along x across one cell. */
export function ceilingParts(levelId: string, s: number): Part[] {
  switch (levelId) {
    case 'e1m1':
      // Joists under the boards.
      return [{ geometry: box(s, 0.28, 0.36, -0.14), stuff: { skin: 'darkwood' } }]
    case 'e1m2':
      // An iron girder: two flanges and a web.
      return [
        {
          geometry: together([
            box(s, 0.05, 0.38, -0.025),
            box(s, 0.05, 0.38, -0.275),
            box(s, 0.2, 0.07, -0.15),
          ]),
          stuff: { skin: 'iron' },
        },
      ]
    case 'e1m3':
      // A fat green main, a steel feed beside it, and a collar where they are bound.
      return [
        { geometry: rod(0.13, s, -0.15, 8), stuff: { ramp: 'moss', step: 4 } },
        { geometry: rod(0.08, s, -0.2, 6, 0.42), stuff: { ramp: 'steel', step: 5 } },
        { geometry: rod(0.15, 0.16, -0.15, 8, 0, 1.2), stuff: { ramp: 'steel', step: 5 } },
      ]
    case 'e1m4':
      // A frosted rail, and icicles hung from the ceiling either side of it.
      return [
        { geometry: box(s, 0.26, 0.3, -0.13), stuff: { skin: 'plate' } },
        {
          geometry: together(
            [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
              spike(
                0.06,
                0.12 + ((i * 37) % 11) * 0.016,
                5,
                (i / 8 - 0.45) * s,
                i % 2 ? 0.45 : -0.45,
              ),
            ),
          ),
          stuff: { ramp: 'ice', step: 6 },
        },
      ]
    default:
      // The colony: a swollen cord, a pale one over it, and strands hung from the ceiling.
      return [
        { geometry: rod(0.14, s, -0.14, 6), stuff: { ramp: 'flesh', step: 1 } },
        { geometry: rod(0.07, s, -0.2, 5, 0.1), stuff: { ramp: 'flesh', step: 3 } },
        {
          geometry: together(
            [0, 1, 2, 3, 4].map((i) =>
              spike(0.045, 0.14 + ((i * 7) % 5) * 0.03, 4, (i / 5 - 0.4) * s, i % 2 ? 0.32 : -0.32),
            ),
          ),
          stuff: { ramp: 'flesh', step: 3 },
        },
      ]
  }
}

/** Where a fitting's middle crosses the ceiling, in world units. */
export interface Span {
  x: number
  z: number
}

/**
 * Every second line of cells across open floor, beams running along x, clear of the ceiling lamps
 * so a lamp's fitting never hangs through one. Doorways are left out: the frame is theirs, and so
 * are the `bare` cells, the boss's room, where she rises past anything that hangs 0.3 down.
 */
export function ceilingSpans(
  level: Level,
  overhead: readonly Lamp[],
  bare: ReadonlySet<number> = new Set(),
): Span[] {
  const s = level.cellSize
  const open = (x: number, z: number) => {
    const cell = cellAt(level, x, z)
    return Boolean(cell?.floor) && !cell?.door
  }
  const spans: Span[] = []
  for (let z = 2; z < level.height; z += 2) {
    for (let x = 0; x < level.width; x++) {
      if (!open(x, z) || !open(x, z - 1)) continue
      if (bare.has(z * level.width + x) || bare.has((z - 1) * level.width + x)) continue
      const at = { x: (x + 0.5) * s, z: z * s }
      // A lamp's fitting is 0.9 wide; its plate sits on the ceiling, as a fitting here does.
      const nearLamp = overhead.some(
        (l) => Math.abs(l.x * s - at.x) < s / 2 + 0.5 && Math.abs(l.z * s - at.z) < 0.8,
      )
      if (!nearLamp) spans.push(at)
    }
  }
  return spans
}

/** What the frame of a doorway is made of, by level. */
export const FRAME_STUFF: Record<string, Stuff> = {
  e1m1: { skin: 'darkwood' },
  e1m2: { skin: 'iron' },
  e1m3: { ramp: 'steel', step: 3 },
  e1m4: { skin: 'plate' },
  e1m5: { ramp: 'flesh', step: 2 },
}

/** How far a frame stands out from the wall, which a body walking by must not reach. */
export const FRAME_DEPTH = 0.17
const FRAME_POST = 0.38
const FRAME_HEAD = FITTING_DEPTH

export interface Frame {
  posts: { x: number; z: number; yaw: number }[]
  heads: { x: number; z: number; yaw: number }[]
}

/** The posts and lintels round every planned doorway and the exit seal; the hidden wall has none. */
export function doorFrames(level: Level, bare: ReadonlySet<number> = new Set()): Frame {
  const frame: Frame = { posts: [], heads: [] }
  if (!level.plan) return frame
  const s = level.cellSize
  const open = (x: number, z: number) => {
    const cell = cellAt(level, x, z)
    return Boolean(cell?.floor) && !cell?.door
  }
  const ways = [...level.plan.doors, ...level.cells.filter((c) => c.door?.seal)]
  for (const d of ways) {
    const along = open(d.x, d.z - 1) || open(d.x, d.z + 1)
    const x = (d.x + 0.5) * s
    const z = (d.z + 0.5) * s
    const yaw = along ? 0 : Math.PI / 2
    for (const side of [-1, 1]) {
      const out = side * (s / 2 + FRAME_DEPTH / 2 - 0.03)
      const hx = x + (along ? 0 : out)
      const hz = z + (along ? out : 0)
      // A lintel in the boss's room would be walked through, as a hanging lamp would.
      if (!bare.has(Math.floor(hz / s) * level.width + Math.floor(hx / s)))
        frame.heads.push({ x: hx, z: hz, yaw })
      for (const jamb of [-1, 1]) {
        const j = jamb * (s / 2 + FRAME_POST / 2 - 0.02)
        frame.posts.push({ x: x + (along ? j : out), z: z + (along ? out : j), yaw })
      }
    }
  }
  return frame
}

/** The two shapes a frame is drawn from, for a room `h` tall and a cell `s` wide. */
export function frameGeometries(s: number, h: number) {
  return {
    post: box(FRAME_POST, h, FRAME_DEPTH, h / 2),
    head: box(s + FRAME_POST * 2 - 0.04, FRAME_HEAD, FRAME_DEPTH, h - FRAME_HEAD / 2),
  }
}
