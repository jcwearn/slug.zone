import * as THREE from 'three'
import { mulberry32 } from './math.ts'
import { KEY_COLOURS, RAMPS } from '../data/palette.ts'

/**
 * Procedural textures painted at 64x64.
 *
 * Generated rather than shipped as files for two reasons: there are no art
 * assets to host or license, and the noise is seeded, so a given wall looks
 * the same on every machine and in every session.
 *
 * Every texel is a ramp entry, shaded by structure -- bevels, mortar, grime,
 * moss -- rather than by speckle over a flat fill. A painter cannot name a
 * colour, only a ramp and a step on it, which is what keeps it in the palette.
 *
 * 64x64 is chosen to match the era, and every texture is NearestFilter with
 * mipmaps off. Mipmaps would average neighbouring texels at distance, which is
 * exactly the smoothing the low-resolution render target exists to avoid --
 * the far end of a corridor would go soft while the near end stayed crunchy.
 */

export const SIZE = 64
const cache = new Map<string, THREE.Texture>()

/**
 * What a painter may name. `card` is the three signal colours, for the one true
 * red the palette has.
 */
/** Where `KEY_COLOURS` sit on the `card` ink. */
const RED = 0
const YELLOW = 2

const INKS = { ...RAMPS, card: Object.values(KEY_COLOURS) }
type Ink = keyof typeof INKS

/** Set one texel to a step on a ramp. Coordinates wrap; the step is clamped. */
type Put = (x: number, y: number, ramp: Ink, step: number) => void
type Painter = (put: Put) => void

/** Tileable value noise, `cells` lattice points across the texture. */
function makeNoise(seed: number, cells: number) {
  const rng = mulberry32(seed)
  const lattice = Array.from({ length: cells * cells }, () => rng())
  const at = (x: number, y: number) =>
    lattice[(((y % cells) + cells) % cells) * cells + (((x % cells) + cells) % cells)]
  return (px: number, py: number) => {
    const fx = (px / SIZE) * cells
    const fy = (py / SIZE) * cells
    const x0 = Math.floor(fx)
    const y0 = Math.floor(fy)
    const tx = fx - x0
    const ty = fy - y0
    const sx = tx * tx * (3 - 2 * tx)
    const sy = ty * ty * (3 - 2 * ty)
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx
    return a + (b - a) * sy
  }
}

/** A repeatable 0..1 value for a brick, plank or texel id. */
const hash = (a: number, b = 0) => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35)
  h ^= h >>> 13
  h = Math.imul(h, 0x27d4eb2f)
  h ^= h >>> 15
  return (h >>> 0) / 4294967296
}

interface Masonry {
  face: Ink
  mortar: Ink
  /** What creeps up from the floor: moss in a cellar, frost in a cold store. */
  growth: Ink
  growthStep: number
}

function brickwork({ face, mortar, growth, growthStep }: Masonry): Painter {
  return (put) => {
    const grain = makeNoise(11, 16)
    const patches = makeNoise(12, 8)
    const streak = makeNoise(13, 32)
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const row = Math.floor(y / 8)
        const off = row % 2 ? 8 : 0
        const bx = (x + off) % 16
        const by = y % 8
        const id = row * 4 + Math.floor(((x + off) % SIZE) / 16)
        const v = y / (SIZE - 1)
        const joint = bx === 15 || by === 7
        const chip =
          hash(id, 1) < 0.3 &&
          ((bx === 0 && by === 0) || (bx === 14 && by === 6) || (bx === 1 && by === 0))
        if (joint || chip) {
          put(x, y, mortar, 1.2 + grain(x, y) * 1.2 - (v > 0.8 ? 0.6 : 0))
          continue
        }
        let s = 3 + hash(id) * 1.5 + (grain(x * 3, y * 3) - 0.5) * 0.9
        if (by === 0) s += 1
        if (bx === 0) s += 0.5
        if (by === 6) s -= 0.9
        if (bx === 14) s -= 0.6
        // Soot under the ceiling, grime towards the floor.
        if (y < 4) s -= (4 - y) * 0.35
        if (v > 0.7) s -= (v - 0.7) * 5
        // Water stains running down from the top.
        const stain = streak(x * 2, 0)
        if (stain > 0.72 && y < 20 + stain * 40) s -= 0.9
        // Cracks.
        if (hash(id, 2) < 0.18 && Math.abs(bx - 3 - by) < 1) s -= 1.6
        const cover = patches(x, y) + (v - 0.55) * 1.6
        if (cover > 0.95) {
          put(x, y, growth, growthStep + (cover - 0.95) * 6 + (by === 0 ? 1 : 0))
          continue
        }
        put(x, y, face, s)
      }
    }
  }
}

interface Plating {
  plate: Ink
  /** What runs down from the rivets and the top seam. */
  streak: Ink
  streakStep: number
}

function plating({ plate, streak, streakStep }: Plating): Painter {
  return (put) => {
    const brushed = makeNoise(31, 32)
    const run = makeNoise(32, 8)
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const tx = x % 32
        const ty = y % 32
        const v = y / (SIZE - 1)
        let s = 3.3 + (brushed(x * 0.25, y * 4) - 0.5) * 0.9
        if (tx === 0 || ty === 0) s = 0.3
        else if (ty === 1 || tx === 1) s += 2.3
        else if (ty === 31 || tx === 31) s -= 1.6
        else if (ty === 30 || tx === 30) s -= 0.8
        // Rivets.
        for (const [rx, ry] of [
          [4, 4],
          [27, 4],
          [4, 27],
          [27, 27],
        ]) {
          if (tx === rx && ty === ry) s = 6.5
          if (tx === rx + 1 && ty === ry + 1) s = 1
          if ((tx === rx + 1 && ty === ry) || (tx === rx && ty === ry + 1)) s = 4.5
        }
        if (v > 0.8) s -= (v - 0.8) * 5
        // Runs DOWN from rivets and the top seam: streaks, not splats.
        const r = run(x, y)
        const belowRivet = ty > 5 && ty < 8 + r * 18 && (tx === 4 || tx === 27)
        const belowSeam = ty > 1 && ty < 3 + r * 10 && hash(tx, 9) < 0.18
        if (belowRivet || belowSeam) put(x, y, streak, streakStep + r * 2)
        else put(x, y, plate, s)
      }
    }
  }
}

/** The colony: flesh climbing from the floor, with drips from above. */
function overgrow(put: Put) {
  const rng = mulberry32(51)
  const mass = makeNoise(52, 8)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const g = mass(x, y) + (y / (SIZE - 1)) * 0.9
      if (g > 1.05) put(x, y, 'flesh', 1.5 + (g - 1.05) * 6)
      else if (g > 0.98) put(x, y, 'flesh', 0.6)
    }
  }
  for (let i = 0; i < 10; i++) {
    const x = Math.floor(rng() * SIZE)
    const length = 6 + Math.floor(rng() * 22)
    for (let y = 0; y < length; y++) put(x, y, 'lime', y === length - 1 ? 5 : 2.5)
  }
}

const overgrown =
  (base: Painter): Painter =>
  (put) => {
    base(put)
    overgrow(put)
  }

const tile: Painter = (put) => {
  const grain = makeNoise(21, 16)
  const stain = makeNoise(22, 8)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const tx = x % 8
      const ty = y % 8
      const id = Math.floor(y / 8) * 8 + Math.floor(x / 8)
      const v = y / (SIZE - 1)
      const trim = Math.floor(y / 8) === 4
      if (tx === 7 || ty === 7) {
        put(x, y, trim ? 'moss' : 'tile', trim ? 1 : 1.6 + grain(x, y))
        continue
      }
      // A missing tile shows the render behind it.
      if (hash(id, 5) < 0.05) {
        put(x, y, 'stone', 1.5 + grain(x * 2, y * 2) * 1.5)
        continue
      }
      let s = (trim ? 3.2 : 5.3) + hash(id) * 0.8 + (grain(x * 2, y * 2) - 0.5) * 0.5
      if (tx === 0 || ty === 0) s += 0.8
      if (tx === 6 || ty === 6) s -= 0.7
      if (tx === 1 && ty === 1) s += 1.2
      if (v > 0.72) s -= (v - 0.72) * 7
      if (y < 3) s -= 1
      const rust = stain(x, y * 0.5)
      if (rust > 0.66 && !trim) put(x, y, 'rust', 3 + (rust - 0.66) * 8 + (tx === 0 ? 0.5 : 0))
      else if (v > 0.82 && grain(x * 4, y * 4) > 0.45) put(x, y, 'moss', s - 1.5)
      else put(x, y, trim ? 'lime' : 'tile', trim ? s - 0.4 : s)
    }
  }
}

const slime: Painter = (put) => {
  const rng = mulberry32(41)
  const bed = makeNoise(42, 16)
  // Height and shade of the tallest bubble over each texel.
  const height = new Float32Array(SIZE * SIZE).fill(-1)
  const shade = new Float32Array(SIZE * SIZE)
  for (let i = 0; i < 34; i++) {
    const cx = rng() * SIZE
    const cy = rng() * SIZE
    const r = 4 + rng() * 7
    for (let dy = -r - 1; dy <= r + 1; dy++) {
      for (let dx = -r - 1; dx <= r + 1; dx++) {
        const d = Math.hypot(dx, dy) / r
        if (d > 1) continue
        const x = ((Math.floor(cx + dx) % SIZE) + SIZE) % SIZE
        const y = ((Math.floor(cy + dy) % SIZE) + SIZE) % SIZE
        const h = Math.sqrt(1 - d * d)
        const k = y * SIZE + x
        if (h <= height[k]) continue
        height[k] = h
        // Lit from up and to the left, with a glint.
        const glint = dx / r > -0.55 && dx / r < -0.3 && dy / r > -0.55 && dy / r < -0.3
        shade[k] = glint ? 6.5 : 1.8 + h * 2 + ((-dx - dy) / r) * 1.1
      }
    }
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const k = y * SIZE + x
      if (height[k] < 0) put(x, y, 'moss', 0.6 + bed(x, y) * 1.4)
      else if (height[k] < 0.25) put(x, y, 'moss', 2)
      else put(x, y, 'lime', shade[k] - 2)
    }
  }
}

/** Flagstones: rows 16 high, split at hashed points so the joints do not line up. */
const damp: Painter = (put) => {
  const grain = makeNoise(61, 16)
  const wet = makeNoise(62, 4)
  for (let y = 0; y < SIZE; y++) {
    const row = Math.floor(y / 16)
    const cuts = [0, 14 + Math.floor(hash(row, 1) * 10), 36 + Math.floor(hash(row, 2) * 12)]
    const ry = y % 16
    for (let x = 0; x < SIZE; x++) {
      const sx = (x + row * 9) % SIZE
      const id = cuts.filter((cut) => sx >= cut).length - 1
      const lx = sx - cuts[id]
      const width = (cuts[id + 1] ?? SIZE) - cuts[id]
      if (ry === 15 || lx === width - 1) {
        put(x, y, 'moss', 0.8 + grain(x * 2, y * 2) * 1.5)
        continue
      }
      let s = 2.6 + hash(row * 7 + id) * 1.4 + (grain(x * 7, y * 7) - 0.5) * 0.7
      if (ry === 0 || lx === 0) s += 0.9
      if (ry === 14 || lx === width - 2) s -= 0.8
      const water = wet(x, y)
      // Standing water: darker, cooler, with a glint.
      if (water > 0.62) put(x, y, 'steel', hash(x * 31 + y) < 0.04 ? 6 : 1.8 + (water - 0.62) * 3)
      else put(x, y, 'stone', s)
    }
  }
}

const concrete: Painter = (put) => {
  const grain = makeNoise(71, 16)
  const ring = makeNoise(72, 4)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let s = 1.8 + (grain(x * 2, y * 2) - 0.5) * 1.4
      if (x % 32 === 0 || y % 32 === 0) s = 0.4
      else if (x % 32 === 1 || y % 32 === 1) s += 0.7
      if (hash(x * 64 + y, 3) < 0.03) s -= 1.2
      const r = ring(x, y)
      if (r > 0.7) s -= 0.7
      if (r > 0.8 && hash(x, y) < 0.5) put(x, y, 'moss', 1.5)
      else put(x, y, 'stone', s)
    }
  }
}

/** The cold store's floor: concrete under sheets of ice. */
const frost: Painter = (put) => {
  concrete(put)
  const sheet = makeNoise(73, 4)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const ice = sheet(x, y)
      if (ice > 0.55) put(x, y, 'ice', hash(x * 17 + y, 4) < 0.03 ? 6 : 1.5 + (ice - 0.55) * 6)
    }
  }
}

const door: Painter = (put) => {
  const grain = makeNoise(81, 16)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const frame = x < 3 || x > 60 || y < 3 || y > 60
      const band = (y >= 12 && y < 17) || (y >= 47 && y < 52)
      if (frame || band) {
        let s = 2.6 + (grain(x, y) - 0.5)
        if (y === 12 || y === 47 || x === 0 || y === 0) s += 1.6
        if (y === 16 || y === 51 || x === 63 || y === 63) s -= 1.4
        if (band && x % 10 === 5 && (y === 14 || y === 49)) s = 6.5
        put(x, y, 'steel', s)
        continue
      }
      const plank = Math.floor((x - 3) / 10)
      const across = (x - 3) % 10
      let s = 3.2 + hash(plank) * 0.8 + Math.sin(y * 0.7 + plank * 3 + grain(x, y * 4) * 6) * 0.5
      if (across === 0) s += 0.8
      if (across === 9) s = 0.8
      if (y > 52) s -= 0.6
      put(x, y, 'slug', s)
    }
  }
}

/**
 * The sealed way out: a riveted steel leaf crossed by a wide band of hazard
 * stripes, so it never reads as a door the use key will open.
 */
const seal: Painter = (put) => {
  const grain = makeNoise(97, 16)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const frame = x < 4 || x > 59 || y < 4 || y > 59
      if (y >= 22 && y < 42 && !frame) {
        const lit = Math.floor((x + y) / 8) % 2 === 0
        if (lit) put(x, y, 'banana', 4 + (grain(x, y) - 0.5) * 2)
        else put(x, y, 'murk', 2)
        continue
      }
      let s = 2.8 + (grain(x, y) - 0.5)
      if (x === 0 || y === 0 || y === 42) s += 1.6
      if (x === 63 || y === 63 || y === 21) s -= 1.4
      if (x === 31) s = 1
      if ((x % 12 === 7 && (y === 13 || y === 51)) || (frame && x % 9 === 1 && y % 9 === 1)) s = 6.5
      put(x, y, 'steel', s)
    }
  }
}

/** Texture rows a secret leaf's courses sit below the wall's beside it. */
const SLIP = 3
/**
 * On the tile the same slip reads far stronger than on brick: the band of green
 * tiles shifts as one stripe against its neighbour. Two rows hide it at two cells.
 */
const TILE_SLIP = 2

/** Ahead of a wall's key, asks for that wall as a secret's leaf. */
export const SECRET = 'secret:'

/**
 * A secret leaf: the wall it hides among, given away only up close by a dark
 * seam down each edge, courses out of line with the wall beside them, and
 * scrapes where hands have pushed at it.
 */
const secretTell =
  (base: Painter, slip: number): Painter =>
  (put) => {
    const under = new Array<[Ink, number]>(SIZE * SIZE)
    base((x, y, ramp, step) => {
      const at = (((y % SIZE) + SIZE) % SIZE) * SIZE + (((x % SIZE) + SIZE) % SIZE)
      // Clamped here, so a step taken from it below starts from what was drawn.
      under[at] = [ramp, Math.max(0, Math.min(7, Math.round(step)))]
    })
    const slipped = (x: number, y: number) => under[Math.max(0, y - slip) * SIZE + x]
    const shade = (x: number, y: number, by: number) => {
      const [ramp, step] = slipped(x, y)
      put(x, y, ramp, step + by)
    }

    for (let y = 0; y < SIZE; y++) {
      for (let x = 1; x < SIZE - 1; x++) shade(x, y, 0)
      put(0, y, 'murk', 0)
      put(SIZE - 1, y, 'murk', 0)
      shade(1, y, -1)
      shade(SIZE - 2, y, -1)
    }
    // Rows 36 to 46 are between knee and shoulder on a wall four units high.
    for (let i = 0; i < 16; i++) {
      const x = 16 + Math.floor(hash(i, 101) * 30)
      const y = 36 + Math.floor(hash(i, 102) * 8)
      const length = 2 + Math.floor(hash(i, 103) * 3)
      for (let t = 0; t < length; t++) {
        shade(x + t, y + (t >> 1), 1)
        shade(x + t, y + (t >> 1) + 1, -1)
      }
    }
  }

const METAL = plating({ plate: 'steel', streak: 'rust', streakStep: 2 })
const BRICK = brickwork({ face: 'brick', mortar: 'stone', growth: 'moss', growthStep: 2.6 })

/** Every texel from one function of where it is, as the small skins need. */
const fill =
  (
    texel: (x: number, y: number, grain: (x: number, y: number) => number) => [Ink, number],
  ): Painter =>
  (put) => {
    const grain = makeNoise(101, 16)
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) put(x, y, ...texel(x, y, grain))
    }
  }

/** A thick plus, centred, `arm` half-long and `half` half-wide. */
const inCross = (x: number, y: number, arm: number, half: number) => {
  const dx = Math.abs(x - 31.5)
  const dy = Math.abs(y - 31.5)
  return (dx < half && dy < arm) || (dy < half && dx < arm)
}

/** Light that runs round a turned or polished surface, as bands across `x`. */
const gloss = (x: number, width = SIZE) => Math.sin((x / width) * Math.PI * 4 + 0.6)

/** The letters S, A, L, T of the ammo box's plate, seven rows of five bits as the HUD font draws them. */
const LABEL_GLYPHS = [
  [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
]

const SKINS: Record<string, Painter> = {
  // The ammo box: white enamelled steel, the one thing on a floor that is neither a creature's
  // colour nor its shape. Rims and rivets are dark steel so its edges read through fog.
  ammobox: fill((x, y, grain) => {
    const edge = Math.min(x, y, 63 - x, 63 - y)
    if (edge < 5) return ['steel', edge < 2 ? 2.5 : 4]
    const rivet = (x % 32 === 9 || x % 32 === 23) && (y === 12 || y === 51)
    if (rivet) return ['steel', 3]
    return ['salt', 5.5 + (grain(x, y) - 0.5) * 0.9 + (y > 54 ? -1.4 : 0)]
  }),
  // A stencilled plate on the box's front: a yellow band, SALT in dark block letters, a hazard stripe.
  ammolabel: fill((x, y, grain) => {
    if (x < 2 || x > 61 || y < 2 || y > 61) return ['steel', 3]
    if (y < 20) return ['card', YELLOW]
    if (y > 49 && y < 58) return (x + y) % 12 < 6 ? ['card', YELLOW] : ['grey', 1]
    const column = Math.floor((x - 9) / 12)
    if (y >= 28 && y < 42 && x >= 9 && x < 57 && column >= 0 && column < 4 && (x - 9) % 12 < 10) {
      const row = LABEL_GLYPHS[column][Math.floor((y - 28) / 2)]
      if ((row >> (4 - Math.floor(((x - 9) % 12) / 2))) & 1) return ['grey', 1]
    }
    return ['salt', 5.8 + (grain(x, y) - 0.5) * 0.6]
  }),
  tin: fill((x, y, grain) => {
    if (inCross(x, y, 20, 7)) return ['card', RED]
    const rim = y < 5 || y > 58 || x < 3 || x > 60
    if (rim) return ['steel', 6 + (y % 4 === 0 ? 1 : 0)]
    return ['salt', 5.4 + (grain(x, y) - 0.5) + gloss(x) * 0.8]
  }),
  medcrate: fill((x, y, grain) => {
    if (inCross(x, y, 17, 6)) return ['card', RED]
    if (Math.hypot(x - 31.5, y - 31.5) < 23) return ['salt', 6 + (grain(x, y) - 0.5)]
    const edge = Math.min(x, y, 63 - x, 63 - y)
    if (edge < 6) return ['slug', edge === 5 ? 1 : 4.6 + (grain(x, y) - 0.5) * 2]
    return ['rust', y % 13 === 0 ? 1 : 3.6 + (grain(x * 4, y) - 0.5) * 1.6]
  }),
  crystal: fill((x, y, grain) => {
    const facet = hash(Math.floor((x + y) / 14), Math.floor((x - y + 64) / 18))
    if (facet < 0.18) return ['ice', 6 + facet * 8]
    return ['salt', 4.6 + facet * 3 + (grain(x * 3, y * 3) - 0.5)]
  }),
  plate: fill((x, y, grain) => {
    let s = 4.4 + (grain(x, y) - 0.5) * 0.8
    if (x < 9 || y < 9) s = 7
    if (x > 54 || y > 54) s = 1.5
    if (Math.hypot(x - 31.5, y - 31.5) < 6) s = 6.5
    return ['ice', s]
  }),
  strap: fill((x, y) => ['salt', 2 + ((x + y) % 16 < 8 ? 1 : 0)]),
  kraft: fill((x, y, grain) => {
    const label = y > 20 && y < 46 && x % 32 > 3 && x % 32 < 28
    if (label) {
      const print = y > 28 && y < 38 && x % 6 < 4
      return print ? ['slug', 1] : ['salt', 5.6 + (grain(x, y) - 0.5)]
    }
    return ['slug', 4.4 + (grain(x * 4, y) - 0.5) * 1.8 - (y > 56 ? 1.5 : 0)]
  }),
  carton: fill((x, y, grain) => {
    if (y > 26 && y < 46 && x > 8 && x < 55) {
      const print = y > 31 && y < 41 && x % 8 < 5 && x > 13 && x < 50
      return print ? ['slug', 2] : ['salt', 6]
    }
    const seam = Math.abs(x - 31.5) < 3 || y < 3 || y > 60
    return ['banana', (seam ? 3 : 4.6) + (grain(x * 2, y * 2) - 0.5) * 1.4]
  }),
  canister: fill((x, y) => {
    const s = gloss(x) * 1.2
    if (y < 8 || y > 55) return ['steel', 5.5 + s]
    if (y > 24 && y < 42) return ['salt', 5.8 + s]
    return ['ice', 4 + s]
  }),
  sack: fill((x, y, grain) => {
    if (x % 32 > 6 && x % 32 < 25 && y > 24 && y < 44) return ['ice', y % 8 < 4 ? 4 : 5]
    const weave = x % 4 < 2 !== y % 4 < 2 ? 0.7 : 0
    return ['salt', 3 + weave + (grain(x, y) - 0.5) * 1.6]
  }),
  jug: fill((x, y, grain) => {
    const s = gloss(x) * 1.4 + (grain(x, y) - 0.5) * 0.6
    if (y > 30 && y < 46 && x % 32 > 8 && x % 32 < 24) return ['salt', 5 + s]
    return ['ice', 5 + s]
  }),
  cap: fill((x) => (x % 8 < 2 ? ['brick', 3] : ['card', RED])),
  drum: fill((x, y, grain) => {
    if (y > 16 && y < 46) {
      return Math.floor((x + y) / 8) % 2 === 0 ? ['card', YELLOW] : ['murk', 1]
    }
    const rib = y === 16 || y === 46 || y < 3 || y > 60
    return ['ice', (rib ? 6 : 3.4) + gloss(x) * 1.2 + (grain(x, y) - 0.5) * 0.6]
  }),
  lickblock: fill((x, y, grain) => {
    const fleck = hash(Math.floor(x / 3), Math.floor(y / 3))
    if (fleck < 0.12) return ['brick', 6 + fleck * 8]
    const edge = x < 2 || y < 2 ? 1 : x > 61 || y > 61 ? -1.5 : 0
    return ['salt', 5 + edge + (grain(x * 2, y * 2) - 0.5) * 1.4]
  }),
  rope: fill((x, y) => ['slug', (x + y * 2) % 8 < 4 ? 6 : 3.5]),
  glass: fill((x, y, grain) => {
    const glint = x % 32 > 4 && x % 32 < 8
    // Salt fills the lower two thirds; the glass above it shows what is behind.
    const level = 22 + (grain(x, 0) - 0.5) * 8
    if (y > level) {
      const lump = (grain(x * 4, y * 4) - 0.5) * 2.4
      return ['salt', (glint ? 7 : 4.8) + lump - (y > 58 ? 1.5 : 0)]
    }
    return glint ? ['ice', 7] : ['ice', 3.4 + gloss(x, 32) * 0.8 + (y < 4 ? 2 : 0)]
  }),
  chrome: fill((x, y, grain) => {
    const s = gloss(x, 32) * 2.4 + (grain(x, y * 4) - 0.5) * 0.6
    return ['steel', 4.8 + s + (y % 24 === 0 ? -2 : 0)]
  }),
  holes: fill((x, y) =>
    Math.hypot((x % 16) - 7.5, (y % 16) - 7.5) < 3.5 ? ['grey', 1] : ['steel', 6.2],
  ),
  brass: fill((x, y, grain) => {
    const s = gloss(x, 32) * 1.8 + (grain(x, y) - 0.5) * 0.8
    const knurl = y % 16 < 3 ? -1.6 : y % 16 < 5 ? 1.2 : 0
    return ['lamp', 3.4 + s + knurl]
  }),
  wood: fill((x, y, grain) => {
    const ring = Math.sin(x * 0.55 + grain(x, y * 2) * 7) * 0.9
    return ['rust', 3.4 + ring + gloss(x) * 0.7 - (y % 29 === 0 ? 1.5 : 0)]
  }),
  darkwood: fill((x, y, grain) => {
    const ring = Math.sin(x * 0.55 + grain(x, y * 2) * 7) * 0.8
    return ['slug', 2.6 + ring + (y % 8 < 2 ? -1.2 : 0)]
  }),
  iron: fill((x, y, grain) => {
    let s = 3.6 + (grain(x * 3, y * 3) - 0.5) * 1.6
    if (hash(x, y) < 0.04) s -= 2
    if (x % 32 < 2 || y % 32 < 2) s += 2
    if ((x % 32) - 6 === 0 && (y % 32) - 6 === 0) s = 7
    return ['grey', s]
  }),
  enamel: fill((x, y, grain) => {
    const s = gloss(x) * 1.3 + (grain(x, y) - 0.5) * 0.5
    if (y > 22 && y < 44) return ['salt', 5.4 + s]
    return ['ice', 4.2 + s]
  }),
  cloth: fill((x, y, grain) => {
    if (y > 48) return ['steel', 6 + (y === 49 ? -2 : 0)]
    const weave = (x + y) % 4 < 2 ? 0.6 : 0
    return ['steel', 2.6 + weave + (grain(x, y) - 0.5)]
  }),
}

/** Frames of brine bubbling in a tank. `world/geometry.ts` steps through them. */
export const TANK_FRAMES = 8

/** Every texel from `texel`, for the painters that draw a whole picture rather than a pattern. */
const each = (texel: (x: number, y: number) => void) => {
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) texel(x, y)
}

/**
 * A glass tank of brine in a steel frame; `f` is which of its frames of bubbling this is. The
 * frames differ only inside the glass, and the bubbles climb exactly once round the set, so the
 * last frame leads back into the first.
 */
const tank =
  (f: number): Painter =>
  (put) => {
    const g = makeNoise(261, 8)
    const rng = mulberry32(262)
    each((x, y) => {
      const post = x < 5 || x > 58
      if (y < 7 || y > 53 || post) {
        const e = post ? Math.min(x, 63 - x) : y < 7 ? Math.min(y, 6 - y) : Math.min(y - 54, 63 - y)
        const rivet = (post && y % 16 === 10) || (!post && x % 12 === 8 && (y === 3 || y === 58))
        return put(
          x,
          y,
          'steel',
          rivet ? 6.6 : e === 0 ? 1.6 : 3.4 + (x < 2 || y === 1 || y === 55 ? 1.6 : 0),
        )
      }
      if (y < 13) return put(x, y, 'murk', y === 7 ? 0 : 1 + (x % 9 === 3 ? 1.4 : 0))
      // Brighter at the surface and darker at the foot, with slow bands moving through it.
      const sway = Math.sin(x * 0.2 + (f / TANK_FRAMES) * Math.PI * 2) * 1.2
      if (y < 14 + sway) return put(x, y, 'lime', 5)
      const s = 2.9 - ((y - 15) / 38) * 2.1 + (g(x, y + (f * SIZE) / TANK_FRAMES) - 0.5) * 1.2
      const glare = (x + y) % 64 > 30 && (x + y) % 64 < 35 && x > 8 && x < 30
      put(x, y, 'lime', s + (glare ? 1.3 : 0))
    })
    const travel = 38
    for (let i = 0; i < 15; i++) {
      const x = 8 + Math.floor(rng() * 47)
      const r = rng() < 0.35 ? 2 : 1
      const y = 52 - ((rng() * travel + (f / TANK_FRAMES) * travel) % travel)
      const wob = Math.round(Math.sin(y * 0.5 + i))
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.hypot(dx, dy) > r + 0.3 || y + dy < 15 || y + dy > 53) continue
          const step = r > 1 && Math.hypot(dx, dy) < 1 ? 2.6 : dx + dy < 0 ? 5 : 3.8
          put(x + wob + dx, Math.round(y + dy), 'lime', step)
        }
    }
  }

/**
 * Steel racking full of parcels. Three shelves from the floor to the ceiling and a post at each
 * side, so it cannot be taken for a crate: nothing here is a lid, a lamp or a yellow band.
 */
const racks: Painter = (put) => {
  const g = makeNoise(271, 16)
  each((x, y) => put(x, y, 'murk', y % 21 < 3 ? 0 : 0.8 + g(x, y) * 0.6))
  for (let shelf = 0; shelf < 3; shelf++) {
    const foot = [19, 39, 59][shelf]
    let x = 5
    for (let i = 0; x < 58; i++) {
      const k = hash(i + shelf * 11, 73)
      const w = 8 + Math.floor(k * 11)
      const h = 8 + Math.floor(hash(i + shelf * 11, 74) * 8)
      const kind: Ink = k < 0.18 ? 'salt' : k < 0.8 ? 'slug' : 'rust'
      const lift = k < 0.18 ? 1.6 : k < 0.8 ? 3 : 2.4
      for (let y = foot - h; y < foot; y++)
        for (let dx = 0; dx < w && x + dx < 59; dx++) {
          const e = Math.min(dx, y - (foot - h), w - 1 - dx)
          const tape = Math.abs(dx - (w >> 1)) < 1 && kind === 'slug'
          const edge = dx === 0 || y === foot - h ? lift + 1.2 : lift - 1.8
          put(
            x + dx,
            y,
            kind,
            e === 0 ? edge : tape ? lift + 1.6 : lift + (g(x + dx, y) - 0.5) * 1.2 - shelf * 0.3,
          )
        }
      x += w + 1 + Math.floor(hash(i + shelf * 5, 75) * 3)
    }
    for (let sx = 0; sx < SIZE; sx++)
      for (let k = 0; k < 3; k++) put(sx, foot + k, 'steel', [6, 4, 1.4][k])
  }
  each((x, y) => {
    const e = Math.min(x, 63 - x)
    if (e < 4) put(x, y, 'steel', e === 0 ? 2 : e === 1 ? 5.4 : e === 2 ? (y % 6 < 2 ? 0.6 : 4) : 2)
  })
}

/** What a painter named, texel by texel, so another can go over it. */
function snapshot(base: Painter): [Ink, number][] {
  const texels = new Array<[Ink, number]>(SIZE * SIZE).fill(['stone', 0])
  base((x, y, ramp, step) => {
    const at = (((y % SIZE) + SIZE) % SIZE) * SIZE + (((x % SIZE) + SIZE) % SIZE)
    texels[at] = [ramp, Math.max(0, Math.min(7, Math.round(step)))]
  })
  return texels
}

/** A wall mended: a patch of its own masonry laid again in another tone. */
const mended =
  (base: Painter, ramp: Ink, seed: number): Painter =>
  (put) => {
    const under = snapshot(base)
    const edge = makeNoise(seed, 8)
    each((x, y) => {
      const [r, s] = under[y * SIZE + x]
      const bx = Math.floor((x + (Math.floor(y / 8) % 2 ? 8 : 0)) / 16)
      const inPatch =
        Math.hypot((bx * 16 - 24) / 26, (Math.floor(y / 8) * 8 - 26) / 22) +
          (hash(bx, Math.floor(y / 8) + seed) - 0.5) * 0.5 <
        0.9
      if (inPatch && r !== 'stone' && r !== 'moss') put(x, y, ramp, s - 0.4)
      else if (edge(x, y) > 0.78) put(x, y, r, s - 1.4)
      else put(x, y, r, s)
    })
  }

/** A wall with its face broken off, showing what is behind. */
const broken =
  (base: Painter, inside: Ink, seed: number): Painter =>
  (put) => {
    const under = snapshot(base)
    const n = makeNoise(seed, 8)
    const g = makeNoise(seed + 1, 32)
    const d = (x: number, y: number) =>
      Math.hypot((x - 34) / 20, (y - 30) / 15) + (n(x, y) - 0.5) * 0.9
    each((x, y) => {
      const [r, s] = under[y * SIZE + x]
      const k = d(x, y)
      if (k < 0.82) {
        const rim = d(x, y - 2) >= 0.82 ? -1.4 : d(x, y + 2) >= 0.82 ? 1.6 : 0
        put(x, y, inside, 1.4 + g(x, y) * 1.6 + rim)
      } else put(x, y, r, k < 0.95 ? s + 1.1 : s)
    })
  }

/** A wall with something fitted to it; `part` answers a texel inside it and null outside. */
const fitted =
  (
    base: Painter,
    part: (x: number, y: number, g: (x: number, y: number) => number) => [Ink, number] | null,
  ): Painter =>
  (put) => {
    const under = snapshot(base)
    const g = makeNoise(231, 16)
    each((x, y) => put(x, y, ...(part(x, y, g) ?? under[y * SIZE + x])))
  }

const inBox = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) =>
  x >= x0 && x <= x1 && y >= y0 && y <= y1

/** A steel frame three texels deep round the box, or null off it. */
const frameOf = (
  x: number,
  y: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): [Ink, number] | null => {
  if (!inBox(x, y, x0, y0, x1, y1)) return null
  const e = Math.min(x - x0, y - y0, x1 - x, y1 - y)
  if (e > 2) return null
  return ['steel', e === 0 ? (x === x0 || y === y0 ? 6 : 1.4) : e === 1 ? 4 : 1]
}

/** The cellar's wall: an iron air grille, rust running from its foot. */
const grille = (x: number, y: number): [Ink, number] | null =>
  frameOf(x, y, 16, 14, 47, 35) ??
  (inBox(x, y, 16, 14, 47, 35)
    ? y % 4 === 0
      ? ['steel', 4.6]
      : y % 4 === 1
        ? ['steel', 2]
        : ['murk', 0]
    : y > 35 && y < 52 && (x === 20 || x === 41 || x === 42) && y < 38 + hash(x, 3) * 14
      ? ['rust', 2.4]
      : null)

/** The sorting floor's wall: a worn bay sign with an arrow. */
const bay = (x: number, y: number, g: (x: number, y: number) => number): [Ink, number] | null => {
  if (!inBox(x, y, 15, 13, 48, 31)) return null
  if (Math.min(x - 15, y - 13, 48 - x, 31 - y) === 0) return ['grey', 1]
  if (g(x * 2, y * 2) > 0.82) return ['rust', 3]
  const arrow =
    y >= 19 &&
    y <= 25 &&
    ((x >= 20 && x <= 34 && y >= 21 && y <= 23) ||
      (x >= 34 && x <= 34 + (3 - Math.abs(y - 22)) * 2 + 2))
  return arrow ? ['grey', 1] : ['banana', 4.6 + (g(x, y) - 0.5)]
}

/** The brine vats' wall: a pressure gauge on its pipe. */
const gauge = (x: number, y: number): [Ink, number] | null => {
  const r = Math.hypot(x - 32, y - 24)
  if (r < 11) {
    if (r > 9) return ['steel', x + y < 54 ? 6.4 : 2.6]
    if (Math.abs((x - 32) * 0.7 + (y - 24)) < 1.1 && x > 31) return ['card', RED]
    const tick =
      r > 6.4 && r < 8.4 && Math.abs(((Math.atan2(y - 24, x - 32) / Math.PI) * 6) % 1) < 0.18
    return tick ? ['grey', 1] : ['salt', 5.6]
  }
  if (x >= 29 && x <= 35)
    return ['steel', [1.6, 3.4, 5.4, 6, 4.6, 3, 1.4][x - 29] + (y % 22 < 3 ? 0.9 : 0)]
  return null
}

/** The cold store's wall: a fan behind a frosted guard. */
const fan = (x: number, y: number, g: (x: number, y: number) => number): [Ink, number] | null => {
  if (!inBox(x, y, 15, 12, 48, 45)) return null
  const f = frameOf(x, y, 15, 12, 48, 45)
  if (f) return ['ice', f[1] + 1]
  const r = Math.hypot(x - 31.5, y - 28.5)
  if (r > 15) return ['ice', 2.4]
  if (r < 3) return ['steel', 5.6]
  if (Math.abs((r % 4) - 2) < 0.5) return ['ice', 5]
  const blade = (((Math.atan2(y - 28.5, x - 31.5) + r * 0.05) / (Math.PI * 2)) * 5 + 5) % 1
  return blade < 0.55 ? ['steel', 3.4 - blade * 2.6 + (g(x, y) > 0.7 ? 2 : 0)] : ['murk', 0]
}

/** The nest's wall: old steel ribs showing where the growth has split. */
const ribs = (x: number, y: number, g: (x: number, y: number) => number): [Ink, number] | null => {
  const k = Math.hypot((x - 32) / 15, (y - 28) / 17)
  if (k + (g(x, y) - 0.5) * 0.3 > 1) return k < 1.2 ? ['flesh', 5.6 - (k - 1) * 8] : null
  return y % 9 < 4 ? ['flesh', [6, 5, 3.6, 2][y % 9]] : ['flesh', 0.3 + g(x * 2, y) * 0.8]
}

const GREYBRICK = brickwork({ face: 'stone', mortar: 'grey', growth: 'rust', growthStep: 1.6 })
const COLDBRICK = brickwork({ face: 'ice', mortar: 'steel', growth: 'salt', growthStep: 2 })
const NEST = overgrown(BRICK)

/**
 * The two other looks of each masonry wall, `~1` mended or broken and `~2` with something fitted.
 * Neither moves a course, so neither can be read as a hidden leaf's slip.
 */
const WALL_WAYS: Record<string, Painter> = {
  'brick~1': mended(BRICK, 'rust', 211),
  'brick~2': fitted(BRICK, grille),
  'greybrick~1': broken(GREYBRICK, 'brick', 212),
  'greybrick~2': fitted(GREYBRICK, bay),
  'tile~1': broken(tile, 'stone', 213),
  'tile~2': fitted(tile, gauge),
  'coldbrick~1': broken(COLDBRICK, 'ice', 214),
  'coldbrick~2': fitted(COLDBRICK, fan),
  'nest~1': broken(NEST, 'flesh', 215),
  'nest~2': fitted(NEST, ribs),
}

/** The cellar's ceiling: boards between joists. */
const boards: Painter = (put) => {
  const g = makeNoise(241, 16)
  each((x, y) => {
    const b = Math.floor(y / 11)
    const j = y % 11
    const end = (x + b * 23) % SIZE === 0
    const grain = Math.sin(x * 0.12 + g(x * 0.5, y * 3) * 7) * 0.5
    put(x, y, 'slug', j === 10 || end ? 0.1 : 1.1 + hash(b, 7) * 0.7 + grain + (j === 0 ? 0.6 : 0))
    if (g(x, y * 2) > 0.86) put(x, y, 'moss', 1.4)
  })
}

/** The sorting floor's lane: poured concrete with a painted edge worn through. */
const lane: Painter = (put) => {
  concrete(put)
  const g = makeNoise(242, 16)
  const worn = makeNoise(243, 8)
  each((x, y) => {
    if (x < 5 && worn(x, y) < 0.6) put(x, y, 'banana', 2.3 + (g(x, y) - 0.5) * 2)
  })
}

/** The brine vats' floor: small wet tiles round a run-off channel. */
const wetfloor: Painter = (put) => {
  const g = makeNoise(244, 16)
  const w = makeNoise(245, 4)
  each((x, y) => {
    const tx = x % 16
    const ty = y % 16
    if (x >= 28 && x < 36) {
      const slat = y % 6 < 2
      put(
        x,
        y,
        x === 28 || x === 35 ? 'grey' : slat ? 'steel' : 'murk',
        x === 28 ? 3.4 : x === 35 ? 1 : slat ? 3 : 1,
      )
      return
    }
    if (tx === 15 || ty === 15) return put(x, y, 'tile', 0)
    let s = 0.75 + hash(Math.floor(x / 16), Math.floor(y / 16) + 60) * 0.5 + (g(x, y) - 0.5) * 0.5
    if (tx === 0 || ty === 0) s += 0.5
    if (w(x, y) > 0.62)
      put(x, y, 'moss', hash(x * 31 + y, 9) < 0.015 ? 6 : 1 + (w(x, y) - 0.62) * 3)
    else put(x, y, 'tile', s)
  })
}

/** The cold store's ceiling: insulated panels furred with ice. */
const rime: Painter = (put) => {
  const g = makeNoise(246, 16)
  const w = makeNoise(247, 4)
  each((x, y) => {
    const e = Math.min(x % 32, y % 64)
    const s = e === 0 ? 0.4 : e === 1 ? 3.6 : 2 + (g(x, y * 2) - 0.5)
    if (w(x, y) > 0.56) put(x, y, 'ice', 1.6 + (w(x, y) - 0.56) * 7 + (g(x, y) - 0.5))
    else put(x, y, 'steel', s)
  })
}

/** The nest's floor: flagstones sunk in growth. */
const nestfloor: Painter = (put) => {
  damp(put)
  const m = makeNoise(248, 4)
  const v = makeNoise(249, 8)
  each((x, y) => {
    const k = m(x, y) + (v(x, y) - 0.5) * 0.35
    const vein = Math.abs(v(x, y) - 0.5) < 0.035
    if (k > 0.74) put(x, y, 'flesh', 0.5 + (k - 0.74) * 5 + (vein ? 0.9 : 0))
    else if (k > 0.71) put(x, y, 'flesh', 0.2)
    else if (vein && k > 0.5) put(x, y, 'flesh', 0.8)
  })
}

/** The nest's ceiling: tendons pulled across a dark membrane. */
const nestceil: Painter = (put) => {
  const g = makeNoise(251, 8)
  const h = makeNoise(252, 4)
  each((x, y) => {
    const a = Math.abs(((x + Math.sin(y * 0.1) * 9 + g(x, y) * 10) % 21) - 10)
    const b = Math.abs(((y + Math.sin(x * 0.1 + 2) * 8 + g(y, x) * 9) % 32) - 15)
    const t = Math.min(a, b)
    if (h(x, y) > 0.5 && t > 3) put(x, y, 'steel', 1 + (g(x * 2, y * 2) - 0.5))
    else put(x, y, 'flesh', t < 1 ? 1.8 : t < 2 ? 1.2 : t < 3.4 ? 0.7 : 0.2 + h(x, y) * 0.6)
  })
}

const FITTINGS: Record<string, Painter> = { racks }
for (let f = 0; f < TANK_FRAMES; f++) FITTINGS[`tank${f}`] = tank(f)

const PAINTERS: Record<string, Painter> = {
  ...FITTINGS,
  ...WALL_WAYS,
  boards,
  lane,
  wetfloor,
  rime,
  nestfloor,
  nestceil,
  brick: BRICK,
  greybrick: brickwork({ face: 'stone', mortar: 'grey', growth: 'rust', growthStep: 1.6 }),
  coldbrick: brickwork({ face: 'ice', mortar: 'steel', growth: 'salt', growthStep: 2 }),
  nest: overgrown(BRICK),
  metal: METAL,
  coldmetal: plating({ plate: 'ice', streak: 'salt', streakStep: 2 }),
  nestmetal: overgrown(METAL),
  tile,
  slime,
  damp,
  concrete,
  frost,
  door,
  seal,
  ...SKINS,
}

export const TEXTURE_KEYS: readonly string[] = Object.keys(PAINTERS)

/** The texels of one texture as 0xRRGGBB, row by row. An unknown key is concrete. */
export function paint(key: string): number[] {
  const texels = new Array<number>(SIZE * SIZE).fill(0)
  const put: Put = (x, y, ramp, step) => {
    const colours = INKS[ramp]
    const at = (((y % SIZE) + SIZE) % SIZE) * SIZE + (((x % SIZE) + SIZE) % SIZE)
    texels[at] = colours[Math.max(0, Math.min(colours.length - 1, Math.round(step)))]
  }
  const secret = key.startsWith(SECRET)
  const base = secret ? key.slice(SECRET.length) : key
  const painter = PAINTERS[base] ?? concrete
  ;(secret ? secretTell(painter, base === 'tile' ? TILE_SLIP : SLIP) : painter)(put)
  return texels
}

export function texture(key: string): THREE.Texture {
  const cached = cache.get(key)
  if (cached) return cached

  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d context unavailable')

  const image = ctx.createImageData(SIZE, SIZE)
  paint(key).forEach((c, i) => image.data.set([c >> 16, (c >> 8) & 255, c & 255, 255], i * 4))
  ctx.putImageData(image, 0, 0)

  const tex = new THREE.CanvasTexture(canvas)
  tex.name = key
  tex.magFilter = THREE.NearestFilter
  tex.minFilter = THREE.NearestFilter
  tex.generateMipmaps = false
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace

  cache.set(key, tex)
  return tex
}

const skinCache = new Map<string, THREE.DataTexture>()

/**
 * A texture for a model rather than a wall: the same painters, uploaded as
 * data so that items and weapons can be built without a canvas.
 */
export function skinTexture(key: string): THREE.DataTexture {
  let tex = skinCache.get(key)
  if (!tex) {
    tex = dataTexture(paint(key), SIZE)
    skinCache.set(key, tex)
  }
  return tex
}

/** Square texels, row 0 at the top as painted, ready to map onto a model. */
export function dataTexture(texels: readonly number[], size: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4)
  texels.forEach((c, i) => {
    // Row 0 of a data texture is the bottom of the surface.
    const at = (size - 1 - Math.floor(i / size)) * size + (i % size)
    data.set([c >> 16, (c >> 8) & 255, c & 255, 255], at * 4)
  })
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.magFilter = THREE.NearestFilter
  tex.minFilter = THREE.NearestFilter
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

export function disposeTextures() {
  for (const tex of cache.values()) tex.dispose()
  cache.clear()
  for (const tex of skinCache.values()) tex.dispose()
  skinCache.clear()
}
