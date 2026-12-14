import { RAMPS, type RampName } from '../data/palette.ts'
import { mulberry32 } from '../engine/math.ts'

/**
 * Creature skins, painted as plain texels from the world's palette ramps so a
 * slug reads like the walls around it.
 *
 * Pure data rather than a canvas, so the creatures can be built in node.
 *
 * `u` runs tail to head and `v` round the body: below 0.5 is the back, with the
 * spine at 0.25, and above it is the sole with the foot fringe at both edges.
 */

export const SKIN_SIZE = 128
export const SHELL_WIDTH = 128
export const SHELL_HEIGHT = 32

export interface Painted {
  width: number
  height: number
  data: Uint8Array<ArrayBuffer>
}

export interface SkinSpec {
  seed: number
  ramp: RampName
  base: number
  /** Steps added towards the spine; negative darkens the back. */
  back: number
  sole: [RampName, number]
  fringe: [RampName, number]
  grooves: number
  spots?: { ramp: RampName; idx: number; scale: number; amount: number; glow?: boolean }
  bands?: [RampName, number]
  keel?: [RampName, number]
  mantle?: { from: number; to: number }
  /** The breathing pore on the right of the mantle. */
  pore?: boolean
  slit?: { from: number; to: number; ramp: RampName; idx: number }
  veins?: { from: number; to: number }
}

export interface ShellPaint {
  seed: number
  ramp: RampName
  band: RampName
  base: number
  lip: [RampName, number]
  /** Where round the tube the spiral stripes run, 0..1. */
  spiral: number[]
}

const step = (ramp: RampName, i: number) => RAMPS[ramp][Math.max(0, Math.min(7, Math.round(i)))]

/** Smooth value noise on a 64x64 lattice. */
function noise(seed: number) {
  const rng = mulberry32(seed)
  const lattice = Array.from({ length: 64 * 64 }, () => rng())
  const at = (i: number, j: number) => lattice[(j & 63) * 64 + (i & 63)]
  const ease = (t: number) => t * t * (3 - 2 * t)
  return (x: number, y: number) => {
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    const xf = ease(x - xi)
    const yf = ease(y - yi)
    const a = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * xf
    const b = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * xf
    return a + (b - a) * yf
  }
}

/**
 * Distance to the edge of a jittered cell pattern: slug skin is a net of
 * grooves around raised bumps. Wraps top to bottom, as the body does.
 */
function tubercles(seed: number, cw: number, ch: number) {
  const rng = mulberry32(seed)
  const nx = Math.ceil(SKIN_SIZE / cw) + 2
  const ny = Math.ceil(SKIN_SIZE / ch)
  const points: [number, number][] = []
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) points.push([(i - 1 + rng()) * cw, (j + rng()) * ch])
  }
  return (x: number, y: number) => {
    let first = Infinity
    let second = Infinity
    const ci = Math.floor(x / cw) + 1
    const cj = Math.floor(y / ch)
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const i = ci + di
        const row = cj + dj
        if (i < 0 || i >= nx) continue
        const j = ((row % ny) + ny) % ny
        const p = points[j * nx + i]
        const d = Math.hypot((x - p[0]) / cw, (y - p[1] - (row - j) * ch) / ch)
        if (d < first) {
          second = first
          first = d
        } else if (d < second) second = d
      }
    }
    return second - first
  }
}

function paint(width: number, height: number, texel: (x: number, y: number) => number): Painted {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const colour = texel(x, y)
      data.set([(colour >> 16) & 255, (colour >> 8) & 255, colour & 255, 255], (y * width + x) * 4)
    }
  }
  return { width, height, data }
}

/** A creature's skin, and the texels of it that shine in the dark, if any do. */
export function paintSkin(spec: SkinSpec): { map: Painted; glow: Painted | null } {
  const mottle = noise(spec.seed)
  const blotch = noise(spec.seed + 7)
  const net = tubercles(spec.seed + 3, 8, 9)
  const glow = new Uint32Array(SKIN_SIZE * SKIN_SIZE)
  let glowing = false
  const shine = (x: number, y: number, colour: number) => {
    glowing = true
    glow[y * SKIN_SIZE + x] = colour
  }

  const map = paint(SKIN_SIZE, SKIN_SIZE, (x, y) => {
    const u = (x + 0.5) / SKIN_SIZE
    const v = (y + 0.5) / SKIN_SIZE
    if (v >= 0.5) {
      const edge = Math.min(v - 0.5, 1 - v)
      if (edge < 0.07) return step(spec.fringe[0], spec.fringe[1] - (x % 4 === 0 ? 1 : 0))
      return step(...spec.sole)
    }

    // 0 on the spine, 1 where the back meets the fringe.
    const side = Math.abs(v - 0.25) / 0.25
    let ramp = spec.ramp
    let idx = spec.base + spec.back * (1 - side) + (mottle(x / 9, y / 10) - 0.5) * 0.6
    const mantle = spec.mantle
    if (mantle && u > mantle.from && u < mantle.to) {
      // Concentric ridges, like a fingerprint, and a darker hem.
      const along = (u - (mantle.from + mantle.to) / 2) / ((mantle.to - mantle.from) / 2)
      if (Math.sin(Math.hypot(along, side * 1.1) * 22) > 0.55) idx -= 1
      if (Math.min(u - mantle.from, mantle.to - u) < 1.5 / SKIN_SIZE) idx -= 2
    } else if (net(x, y) < 0.1) {
      idx -= spec.grooves
    }
    if (spec.bands && Math.abs(side - 0.62) < 0.1 && blotch(x / 3, y / 2) > 0.3) {
      ;[ramp, idx] = spec.bands
    }
    if (spec.keel && side < 0.08 && u < (mantle?.from ?? 0.6)) {
      ;[ramp, idx] = spec.keel
    }
    const spots = spec.spots
    if (spots && blotch(x / spots.scale, y / (spots.scale * 1.3)) > 1 - spots.amount) {
      ramp = spots.ramp
      idx = spots.idx
      if (spots.glow) shine(x, y, step(spots.ramp, spots.idx - 2))
    }
    if (spec.pore && mantle) {
      const at = mantle.from + (mantle.to - mantle.from) * 0.72
      if (Math.abs(u - at) < 1.6 / SKIN_SIZE && Math.abs(v - 0.09) < 3 / SKIN_SIZE) {
        ramp = 'murk'
        idx = 0
      }
    }
    const slit = spec.slit
    if (slit && u > slit.from && u < slit.to && side < 0.16) {
      const width = 0.16 * Math.sin(((u - slit.from) / (slit.to - slit.from)) * Math.PI)
      if (side < width) {
        shine(x, y, step(slit.ramp, slit.idx - 1))
        return step(slit.ramp, slit.idx)
      }
      if (side < width + 0.05) idx = spec.base + 2
    }
    const veins = spec.veins
    if (veins && u > veins.from && u < veins.to && side < 0.85) {
      if (Math.abs(Math.sin(u * 50 + Math.sin(v * 30) * 2.2)) < 0.1) {
        shine(x, y, step('lime', 3))
        return step('lime', 5)
      }
    }
    return step(ramp, idx)
  })

  return {
    map,
    glow: glowing ? paint(SKIN_SIZE, SKIN_SIZE, (x, y) => glow[y * SKIN_SIZE + x]) : null,
  }
}

/** A shell: growth lines, spiral stripes, ribs and a pale lip at the opening. */
export function paintShell(spec: ShellPaint, coil: { turns: number; ribs: number }): Painted {
  const grain = noise(spec.seed)
  return paint(SHELL_WIDTH, SHELL_HEIGHT, (x, y) => {
    const u = (x + 0.5) / SHELL_WIDTH
    const v = (y + 0.5) / SHELL_HEIGHT
    if (u > 0.985) return step(...spec.lip)
    const growth = Math.floor(u * coil.turns * 16 + grain(x / 3, y / 2) * 2) % 3 === 0 ? -1 : 0
    let ramp = spec.ramp
    let idx = spec.base + growth + (grain(x / 4, y / 3) - 0.5) - (1 - u) * 1.5
    if (spec.spiral.some((at) => Math.abs(v - at) < 0.06)) ramp = spec.band
    if (coil.ribs > 0 && Math.cos(u * coil.turns * Math.PI * 2 * coil.ribs) > 0.93) idx += 1.5
    return step(ramp, idx)
  })
}
