import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RAMPS, type RampName } from '../data/palette.ts'
import { mulberry32 } from '../engine/math.ts'
import { Body, coil, seat, tube, type BodySpec, type CoilSpec } from './anatomy.ts'
import type { ShellPaint, SkinSpec } from './skins.ts'
import type { EnemyShape } from './types.ts'

/**
 * One gastropod per creature shape. Each is built once per type from real
 * animals: the outline is very nearly all a player gets at 320x200 through fog,
 * so no two share one.
 */

/** Everything one look of a creature is drawn from, one geometry per material. */
export interface Anatomy {
  skin: { geometry: THREE.BufferGeometry; paint: SkinSpec }
  /** Lit parts in flat vertex colours: tentacles, cerata, spines. */
  trim: THREE.BufferGeometry | null
  /** Parts that shine by themselves. */
  glow: THREE.BufferGeometry | null
  shell: { geometry: THREE.BufferGeometry; paint: ShellPaint; coil: CoilSpec } | null
  /** Apart from the skin, so they stay dark through a hit while the glints swell before an attack. */
  eyes: { at: THREE.Vector3; radius: number; glint: THREE.Vector3; glintRadius: number }[]
}

export interface Creature {
  /** The rim of light round the skin, which lifts it off a dark wall. */
  rim: number
  anatomy: Anatomy
  /** The look past the enrage threshold, for the creature that has one. */
  enraged: Anatomy | null
}

const shade = (ramp: RampName, i: number) => RAMPS[ramp][i]
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

function colour(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const c = new THREE.Color(hex)
  const count = geo.getAttribute('position').count
  const data = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) data.set([c.r, c.g, c.b], i * 3)
  geo.setAttribute('color', new THREE.BufferAttribute(data, 3))
  return geo
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (parts.length === 0) return null
  const merged = mergeGeometries(parts)
  for (const part of parts) part.dispose()
  return merged
}

/** Collects the parts of one animal as they are grown. */
class Build {
  readonly trim: THREE.BufferGeometry[] = []
  readonly glow: THREE.BufferGeometry[] = []
  readonly eyes: Anatomy['eyes'] = []
  shell: Anatomy['shell'] = null
  readonly body: Body

  constructor(
    spec: BodySpec,
    private readonly paint: SkinSpec,
  ) {
    this.body = new Body(spec)
  }

  tube(hex: number, points: THREE.Vector3[], r0: number, r1: number, segments = 8, radial = 6) {
    this.trim.push(colour(tube(points, r0, r1, segments, radial), hex))
  }

  ball(into: THREE.BufferGeometry[], hex: number, at: THREE.Vector3, radius: number) {
    into.push(colour(new THREE.SphereGeometry(radius, 6, 5).translate(at.x, at.y, at.z), hex))
  }

  eye(at: THREE.Vector3, radius: number, towards: THREE.Vector3, up: THREE.Vector3) {
    const glint = at
      .clone()
      .addScaledVector(towards, radius * 0.6)
      .addScaledVector(up, radius * 0.4)
    this.eyes.push({ at, radius, glint, glintRadius: radius * 0.55 })
  }

  /**
   * The two eye tentacles, and the short feelers under them.
   *
   * `rise` is how steeply they stand, `out` how far they splay, and `eyed` puts
   * a small dark eye on each tip.
   */
  tentacles(o: {
    s: number
    spread: number
    len: number
    r0: number
    r1: number
    rise: number
    out: number
    hex: number
    eyed?: boolean
    feelers?: { len: number; r: number }
    club?: number
  }) {
    const { fwd, up } = this.body.frame(o.s)
    for (const side of [-1, 1]) {
      const base = this.body.point(o.s, Math.PI / 2 - side * o.spread).addScaledVector(up, -0.02)
      const dir = fwd
        .clone()
        .multiplyScalar(Math.cos(o.rise))
        .addScaledVector(up, Math.sin(o.rise))
        .add(v3(side * o.out, 0, 0))
        .normalize()
      const mid = base
        .clone()
        .addScaledVector(dir, o.len * 0.5)
        .addScaledVector(up, o.len * 0.08)
      const tip = base.clone().addScaledVector(dir, o.len)
      this.tube(o.hex, [base, mid, tip], o.r0, o.r1)
      if (o.club) {
        const club = new THREE.SphereGeometry(o.r1 * o.club, 8, 6).scale(1, 1.6, 1)
        this.trim.push(colour(club.translate(tip.x, tip.y, tip.z), o.hex))
      }
      if (o.eyed) {
        this.eye(tip.clone().addScaledVector(dir, o.r1 * 0.6), o.r1 * 1.55, dir, up)
      }
      if (o.feelers) {
        const root = this.body.point(
          Math.min(0.995, o.s + 0.03),
          Math.PI / 2 - side * (o.spread + 0.75),
        )
        const lean = fwd
          .clone()
          .addScaledVector(up, -0.35)
          .add(v3(side * 0.45, 0, 0))
          .normalize()
        const half = root
          .clone()
          .addScaledVector(lean, o.feelers.len * 0.5)
          .addScaledVector(up, 0.01)
        const end = root.clone().addScaledVector(lean, o.feelers.len)
        this.tube(o.hex, [root, half, end], o.feelers.r, o.feelers.r * 0.5, 5, 5)
      }
    }
  }

  coil(spec: CoilSpec, paint: ShellPaint, matrix: THREE.Matrix4) {
    const { whorls, spines } = coil(spec)
    this.shell = { geometry: whorls.applyMatrix4(matrix), paint, coil: spec }
    for (const spine of spines) {
      this.trim.push(colour(spine.applyMatrix4(matrix), shade(paint.lip[0], paint.lip[1] - 1)))
    }
  }

  done(): Anatomy {
    return {
      skin: { geometry: this.body.geometry(), paint: this.paint },
      trim: merge(this.trim),
      glow: merge(this.glow),
      shell: this.shell,
      eyes: this.eyes,
    }
  }
}

/** A leopard slug: grey, spotted and banded, long in the tail. */
function leopard(): Creature {
  const b = new Build(
    {
      len: 0.6,
      w: 0.27,
      h: 0.34,
      tail: 0.5,
      head: 0.14,
      keel: 0.06,
      mantle: { from: 0.56, to: 0.86, lift: 0.06 },
      rear: 0.34,
      rearFrom: 0.74,
      flare: 0.07,
    },
    {
      seed: 11,
      ramp: 'stone',
      base: 5,
      back: -1,
      sole: ['stone', 6],
      fringe: ['stone', 6],
      grooves: 0.7,
      spots: { ramp: 'murk', idx: 1, scale: 3.2, amount: 0.12 },
      bands: ['stone', 2],
      keel: ['salt', 3],
      mantle: { from: 0.56, to: 0.84 },
      pore: true,
    },
  )
  b.tentacles({
    s: 0.955,
    spread: 0.32,
    len: 0.34,
    r0: 0.036,
    r1: 0.024,
    rise: 1.05,
    out: 0.3,
    hex: shade('stone', 4),
    eyed: true,
    feelers: { len: 0.1, r: 0.03 },
  })
  return { rim: 0x3a2a14, anatomy: b.done(), enraged: null }
}

/**
 * A nudibranch: a sea slug with a back of finger-like cerata, each a venom sac
 * with a glowing tip -- which is where the spit comes from.
 */
function nudibranch(): Creature {
  const b = new Build(
    {
      len: 0.56,
      w: 0.21,
      h: 0.25,
      tail: 0.45,
      head: 0.1,
      keel: 0,
      rear: 0.8,
      rearFrom: 0.62,
      flare: 0.14,
    },
    {
      seed: 23,
      ramp: 'flesh',
      base: 4,
      back: 1,
      sole: ['flesh', 6],
      fringe: ['flesh', 7],
      grooves: 0.15,
      keel: ['salt', 6],
    },
  )
  const rng = mulberry32(5)
  for (let s = 0.14; s < 0.66; s += 0.05) {
    for (const side of [-1, 1]) {
      for (const lean of [0.45, 0.95]) {
        const inner = lean < 0.6
        const base = b.body.point(s, Math.PI / 2 - side * (lean + (rng() - 0.5) * 0.15))
        const { up, fwd } = b.body.frame(s)
        const len = (0.17 + 0.13 * Math.sin(((s - 0.1) / 0.6) * Math.PI)) * (inner ? 1.15 : 0.85)
        const dir = up
          .clone()
          .addScaledVector(fwd, -0.45)
          .add(v3(side * (inner ? 0.35 : 0.9), 0, 0))
          .normalize()
        const tip = base.clone().addScaledVector(dir, len)
        const mid = base
          .clone()
          .addScaledVector(dir, len * 0.5)
          .addScaledVector(fwd, -len * 0.12)
        b.tube(shade('rust', 5), [base, mid, tip], 0.033, 0.018, 4, 5)
        b.ball(b.glow, shade('lime', 6), tip, 0.022)
      }
    }
  }
  b.tentacles({
    s: 0.95,
    spread: 0.3,
    len: 0.22,
    r0: 0.03,
    r1: 0.024,
    rise: 0.9,
    out: 0.22,
    hex: shade('rust', 6),
    eyed: true,
    club: 1.2,
  })
  // Long oral tentacles sweeping forward.
  const { fwd, up } = b.body.frame(0.99)
  for (const side of [-1, 1]) {
    const root = b.body.point(0.985, Math.PI / 2 - side * 1.1)
    const mid = root
      .clone()
      .addScaledVector(fwd, 0.08)
      .add(v3(side * 0.07, 0, 0))
      .addScaledVector(up, -0.04)
    const end = root
      .clone()
      .addScaledVector(fwd, 0.12)
      .add(v3(side * 0.16, 0, 0))
      .addScaledVector(up, -0.13)
    b.tube(shade('flesh', 6), [root, mid, end], 0.018, 0.005, 8, 4)
  }
  return { rim: 0x4a1a3a, anatomy: b.done(), enraged: null }
}

/**
 * A sea hare: a swollen body whose side flaps fold up over the back, leaving a
 * slit of glowing slime -- the part that bursts.
 */
function seaHare(): Creature {
  const b = new Build(
    {
      len: 0.72,
      w: 0.4,
      h: 0.46,
      tail: 0.36,
      head: 0.14,
      keel: 0,
      hump: { at: 0.45, width: 0.24, amount: 0.32 },
      neck: { at: 0.8, width: 0.07, amount: 0.3 },
      rear: 0.45,
      rearFrom: 0.72,
      flare: 0.05,
      slit: { from: 0.2, to: 0.68, depth: 0.34 },
    },
    {
      seed: 37,
      ramp: 'moss',
      base: 3,
      back: -0.6,
      sole: ['moss', 4],
      fringe: ['moss', 4],
      grooves: 0.4,
      spots: { ramp: 'lime', idx: 6, scale: 2.4, amount: 0.09, glow: true },
      slit: { from: 0.2, to: 0.68, ramp: 'lime', idx: 6 },
    },
  )
  // Rolled, ear-like rhinophores: why it is called a sea hare.
  b.tentacles({
    s: 0.93,
    spread: 0.36,
    len: 0.24,
    r0: 0.055,
    r1: 0.032,
    rise: 1.25,
    out: 0.35,
    hex: shade('moss', 5),
    feelers: { len: 0.12, r: 0.045 },
  })
  // Its eyes sit low on the head, in front of the ears.
  const { up, fwd } = b.body.frame(0.95)
  for (const side of [-1, 1]) {
    b.eye(b.body.point(0.95, Math.PI / 2 - side * 0.75), 0.036, fwd, up)
  }
  // Pustules: the warning before the burst, readable as lumps and as lights.
  for (const [s, th, r] of [
    [0.34, 0.75, 0.075],
    [0.52, 0.55, 0.06],
    [0.62, 2.45, 0.07],
    [0.42, 2.25, 0.085],
    [0.26, 2.0, 0.05],
  ]) {
    const at = b.body.point(s, th)
    b.ball(b.trim, shade('moss', 5), at, r)
    const outward = v3(Math.cos(th), Math.sin(th), 0)
    b.ball(b.glow, shade('lime', 5), at.addScaledVector(outward, r * 0.75), r * 0.5)
  }
  return { rim: 0x3a6010, anatomy: b.done(), enraged: null }
}

/** A banana slug, reared up: the lunge is a fall forward from this height. */
function bananaSlug(): Creature {
  const b = new Build(
    {
      len: 0.78,
      w: 0.38,
      h: 0.46,
      tail: 0.5,
      head: 0.14,
      keel: 0.08,
      // Thick up the neck and bent forward at the head: a lift that runs to the
      // head instead lays the reared half back over the body.
      hump: { at: 0.74, width: 0.2, amount: 0.2 },
      mantle: { from: 0.5, to: 0.76, lift: 0.08 },
      rear: 1.45,
      rearFrom: 0.44,
      rearTo: 0.7,
      nod: 1.05,
      flare: 0.06,
    },
    {
      seed: 41,
      ramp: 'banana',
      base: 5,
      back: -1.2,
      sole: ['banana', 6],
      fringe: ['banana', 4],
      grooves: 0.6,
      spots: { ramp: 'murk', idx: 0, scale: 3.5, amount: 0.16 },
      keel: ['banana', 3],
      mantle: { from: 0.52, to: 0.75 },
      pore: true,
    },
  )
  b.tentacles({
    s: 0.955,
    spread: 0.34,
    len: 0.34,
    r0: 0.048,
    r1: 0.028,
    rise: 0.75,
    out: 0.4,
    hex: shade('banana', 4),
    eyed: true,
    feelers: { len: 0.13, r: 0.04 },
  })
  return { rim: 0x5a4a10, anatomy: b.done(), enraged: null }
}

/**
 * A whelk whose shell is far too big for it, carried tipped forward so the
 * heavy body whorl faces you and the soft tail trails behind.
 */
function whelk(): Creature {
  const b = new Build(
    {
      len: 0.72,
      w: 0.34,
      h: 0.29,
      tail: 0.42,
      head: 0.14,
      keel: 0,
      rear: 0.3,
      rearFrom: 0.8,
      flare: 0.08,
    },
    {
      seed: 53,
      ramp: 'stone',
      base: 5,
      back: -1,
      sole: ['stone', 6],
      fringe: ['stone', 6],
      grooves: 0.8,
      spots: { ramp: 'stone', idx: 2, scale: 3, amount: 0.1 },
    },
  )
  b.tentacles({
    s: 0.955,
    spread: 0.32,
    len: 0.3,
    r0: 0.036,
    r1: 0.023,
    rise: 0.8,
    out: 0.32,
    hex: shade('stone', 5),
    eyed: true,
    feelers: { len: 0.09, r: 0.028 },
  })
  const spec: CoilSpec = {
    turns: 4.6,
    growth: 2.0,
    D: 0.9,
    T: 1.6,
    rho: 0.66,
    ribs: 9,
    ribAmp: 0.18,
    lip: 0.22,
  }
  const top = b.body.point(0.5, Math.PI / 2)
  b.coil(
    spec,
    { seed: 59, ramp: 'rust', band: 'slug', base: 4, lip: ['rust', 6], spiral: [0.2, 0.62] },
    seat(spec, 0.45, top.add(v3(0, -0.14, 0)), v3(0, 0.55, 0.84), v3(0, -1, -0.4)),
  )
  return { rim: 0x3a2010, anatomy: b.done(), enraged: null }
}

/**
 * The mother of the nest: a giant with a frilled skirt and glowing pores, under
 * a spined murex shell. Enraged, the shell is gone and the coil it covered is
 * bare and lit.
 */
function matriarch(enraged: boolean): Anatomy {
  const b = new Build(
    {
      len: 0.82,
      w: 0.56,
      h: 0.58,
      tail: 0.4,
      head: 0.13,
      keel: 0,
      rear: enraged ? 0.55 : 0.34,
      rearFrom: 0.7,
      flare: 0.1,
      frill: { amp: 0.09, freq: 9 },
    },
    {
      seed: 67,
      ramp: 'flesh',
      base: 5,
      back: -1,
      sole: ['flesh', 6],
      fringe: ['flesh', 6],
      grooves: 0.7,
      spots: {
        ramp: 'lime',
        idx: enraged ? 6 : 5,
        scale: 2.4,
        amount: enraged ? 0.09 : 0.05,
        glow: true,
      },
      veins: enraged ? { from: 0.36, to: 0.64 } : undefined,
    },
  )
  b.tentacles({
    s: 0.955,
    spread: 0.34,
    len: 0.44,
    r0: 0.075,
    r1: 0.044,
    rise: 0.8,
    out: 0.32,
    hex: shade('flesh', 5),
    eyed: true,
    feelers: { len: 0.14, r: 0.045 },
  })
  const top = b.body.point(0.54, Math.PI / 2)
  if (!enraged) {
    const spec: CoilSpec = {
      turns: 3.6,
      growth: 2.6,
      D: 0.8,
      T: 0.9,
      rho: 0.7,
      ribs: 3,
      ribAmp: 0.3,
      lip: 0.25,
      spines: { perTurn: 3, len: 0.75, angles: [0.95, 0.3, -0.35] },
    }
    b.coil(
      spec,
      {
        seed: 71,
        ramp: 'flesh',
        band: 'salt',
        base: 2,
        lip: ['salt', 5],
        spiral: [0.15, 0.5, 0.82],
      },
      seat(spec, 0.45, top.add(v3(0, -0.16, 0.06)), v3(0, 0.45, 0.89), v3(0, -1, -0.5)),
    )
  } else {
    const spec: CoilSpec = {
      turns: 2.6,
      growth: 2.4,
      D: 0.85,
      T: 1.0,
      rho: 0.72,
      ribs: 0,
      ribAmp: 0,
      lip: 0,
    }
    b.coil(
      spec,
      {
        seed: 73,
        ramp: 'flesh',
        band: 'rust',
        base: 7,
        lip: ['flesh', 7],
        spiral: [0.2, 0.5, 0.8],
      },
      seat(spec, 0.4, top.add(v3(0, -0.07, 0.08)), v3(0, 0.85, 0.5), v3(0, -1, -0.3)),
    )
  }
  return b.done()
}

/**
 * An egg clutch: a low bed of slime heaped with pale eggs, some with something
 * lit inside. Wide and squat where every creature is long, and it has no eyes.
 */
function clutch(): Creature {
  const b = new Build(
    {
      len: 0.42,
      w: 0.4,
      h: 0.12,
      tail: 0.4,
      head: 0.4,
      keel: 0,
      rear: 0,
      // Short of 1: a lift starting at the very end divides by zero.
      rearFrom: 0.5,
      flare: 0.22,
      frill: { amp: 0.14, freq: 7 },
    },
    {
      seed: 67,
      ramp: 'moss',
      base: 3,
      back: 1,
      sole: ['moss', 4],
      fringe: ['moss', 5],
      grooves: 0.2,
      spots: { ramp: 'lime', idx: 4, scale: 3, amount: 0.12 },
    },
  )
  const rng = mulberry32(13)
  // Rings of eggs, then a few piled on top.
  for (const [count, spread, height, radius] of [
    [9, 0.3, 0.11, 0.1],
    [6, 0.17, 0.22, 0.11],
    [3, 0.07, 0.34, 0.1],
  ]) {
    for (let i = 0; i < count; i++) {
      const a = ((i + rng() * 0.5) / count) * Math.PI * 2
      const at = v3(Math.cos(a) * spread, height + rng() * 0.03, Math.sin(a) * spread)
      const r = radius * (0.85 + rng() * 0.3)
      b.ball(b.trim, shade('salt', rng() < 0.5 ? 3 : 4), at, r)
      const out = at.clone().add(v3(Math.cos(a) * r, r * 0.5, Math.sin(a) * r))
      if (rng() < 0.55) b.ball(b.glow, shade('lime', 6), out, r * 0.28)
      else b.ball(b.trim, shade('murk', 1), out, r * 0.3)
    }
  }
  return { rim: 0x506040, anatomy: b.done(), enraged: null }
}

export const BESTIARY: Record<EnemyShape, () => Creature> = {
  clutch,
  slug: leopard,
  nudibranch,
  bloat: seaHare,
  brute: bananaSlug,
  shell: whelk,
  matriarch: () => ({ rim: 0x7a2a58, anatomy: matriarch(false), enraged: matriarch(true) }),
}
