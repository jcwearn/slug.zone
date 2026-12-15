import * as THREE from 'three'
import { mulberry32 } from './math.ts'
import { RAMPS, type RampName } from '../data/palette.ts'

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

/** Set one texel to a step on a ramp. Coordinates wrap; the step is clamped. */
type Put = (x: number, y: number, ramp: RampName, step: number) => void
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
  face: RampName
  mortar: RampName
  /** What creeps up from the floor: moss in a cellar, frost in a cold store. */
  growth: RampName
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
  plate: RampName
  /** What runs down from the rivets and the top seam. */
  streak: RampName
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

/** A plank box with a frame and a diagonal brace. */
const crate: Painter = (put) => {
  const grain = makeNoise(91, 16)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const edge = Math.min(x, y, SIZE - 1 - x, SIZE - 1 - y)
      const brace = Math.abs(x - y) < 5
      let s = 3 + hash(Math.floor(y / 12), 6) * 0.8 + (grain(x * 4, y) - 0.5) * 0.9
      if (y % 12 === 11) s = 1
      if (brace) s = Math.abs(x - y) === 4 ? 1.5 : 4.2
      if (edge < 7) s = edge === 0 || edge === 6 ? 1.2 : 4 + (grain(x, y) - 0.5)
      if (edge === 3 && (x === 3 || x === 60) && (y === 3 || y === 60)) s = 6.5
      put(x, y, 'slug', s)
    }
  }
}

/** Texture rows a secret leaf's courses sit below the wall's beside it. */
const SLIP = 3

/**
 * A secret leaf: the wall it hides among, given away only up close by a dark
 * seam down each edge, courses out of line with the wall beside them, and
 * scrapes where hands have pushed at it.
 */
const secretTell =
  (base: Painter): Painter =>
  (put) => {
    const under = new Array<[RampName, number]>(SIZE * SIZE)
    base((x, y, ramp, step) => {
      const at = (((y % SIZE) + SIZE) % SIZE) * SIZE + (((x % SIZE) + SIZE) % SIZE)
      // Clamped here, so a step taken from it below starts from what was drawn.
      under[at] = [ramp, Math.max(0, Math.min(7, Math.round(step)))]
    })
    const slipped = (x: number, y: number) => under[Math.max(0, y - SLIP) * SIZE + x]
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

const PAINTERS: Record<string, Painter> = {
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
  crate,
}

export const TEXTURE_KEYS: readonly string[] = Object.keys(PAINTERS)

/** Ahead of a wall's key, asks for that wall as a secret's leaf. */
export const SECRET = 'secret:'

/** The texels of one texture as 0xRRGGBB, row by row. An unknown key is concrete. */
export function paint(key: string): number[] {
  const texels = new Array<number>(SIZE * SIZE).fill(0)
  const put: Put = (x, y, ramp, step) => {
    const colours = RAMPS[ramp]
    const at = (((y % SIZE) + SIZE) % SIZE) * SIZE + (((x % SIZE) + SIZE) % SIZE)
    texels[at] = colours[Math.max(0, Math.min(colours.length - 1, Math.round(step)))]
  }
  const secret = key.startsWith(SECRET)
  const painter = PAINTERS[secret ? key.slice(SECRET.length) : key] ?? concrete
  ;(secret ? secretTell(painter) : painter)(put)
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

export function disposeTextures() {
  for (const tex of cache.values()) tex.dispose()
  cache.clear()
}
