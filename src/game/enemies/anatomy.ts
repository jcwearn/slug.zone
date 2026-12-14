import * as THREE from 'three'

/**
 * The three forms every creature is made from: a body lofted along a spine, a
 * tapered tube, and a shell grown as a coil.
 *
 * All authored in creature units with the head towards -z, the game's forward.
 * `bestiary.ts` scales the finished animal to unit height.
 */

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const bell = (x: number, at: number, width: number) => Math.exp(-(((x - at) / width) ** 2))

export interface BodySpec {
  /** Half length. */
  len: number
  w: number
  h: number
  /** Fraction of the length that tapers to the tail tip. */
  tail: number
  /** Fraction rounded off at the head. */
  head: number
  keel: number
  mantle?: { from: number; to: number; lift: number }
  hump?: { at: number; width: number; amount: number }
  neck?: { at: number; width: number; amount: number }
  /** Radians the front lifts by, from `rearFrom` along the body. */
  rear: number
  rearFrom: number
  /** Where the lift is complete. */
  rearTo?: number
  /** Radians the head bends back down, past `rearTo`. */
  nod?: number
  /** How far the foot fringe flares out. */
  flare: number
  frill?: { amp: number; freq: number }
  slit?: { from: number; to: number; depth: number }
}

/** A flat-soled, rounded cross-section swept along a spine that can rear up. */
export class Body {
  private readonly spine: { y: number; z: number; a: number }[] = []
  private readonly steps = 400

  constructor(readonly spec: BodySpec) {
    let y = 0
    let z = spec.len
    const ds = (2 * spec.len) / this.steps
    for (let i = 0; i <= this.steps; i++) {
      const s = i / this.steps
      const to = spec.rearTo ?? 1
      const nod = spec.nod ? spec.nod * smooth(to, 1, s) : 0
      const a = spec.rear * smooth(spec.rearFrom, to, s) - nod
      this.spine.push({ y, z, a })
      y += Math.sin(a) * ds
      z -= Math.cos(a) * ds
    }
  }

  /** Spine position and directions at `s`, 0 at the tail and 1 at the head. */
  frame(s: number) {
    const { y, z, a } = this.spine[Math.round(clamp01(s) * this.steps)]
    return {
      p: new THREE.Vector3(0, y, z),
      fwd: new THREE.Vector3(0, Math.sin(a), -Math.cos(a)),
      up: new THREE.Vector3(0, Math.cos(a), Math.sin(a)),
    }
  }

  private envelope(s: number) {
    const S = this.spec
    const tail = 1 - Math.pow(1 - Math.pow(clamp01(s / S.tail), 0.8), 2)
    const head = s > 1 - S.head ? Math.sqrt(Math.max(0, 1 - ((s - (1 - S.head)) / S.head) ** 2)) : 1
    let width = 1
    let height = 1
    if (S.hump) {
      const g = bell(s, S.hump.at, S.hump.width)
      height += S.hump.amount * g
      width += S.hump.amount * 0.55 * g
    }
    if (S.neck) {
      const g = bell(s, S.neck.at, S.neck.width)
      width -= S.neck.amount * g
      height -= S.neck.amount * g
    }
    height *= 0.72 + 0.28 * bell(s, 0.5, 0.32)
    const env = tail * head
    const mantle = S.mantle
      ? S.mantle.lift *
        Math.pow(
          Math.sin(clamp01((s - S.mantle.from) / (S.mantle.to - S.mantle.from)) * Math.PI),
          0.6,
        )
      : 0
    return { w: S.w * width * env, h: S.h * height * env, env, mantle }
  }

  /** A point on the skin at length `s` and angle `th`: 0 is the right, PI/2 the top. */
  point(s: number, th: number, out = new THREE.Vector3()) {
    const S = this.spec
    const { p, up } = this.frame(s)
    const { w, h, env, mantle } = this.envelope(s)
    const c = Math.cos(th)
    const sn = Math.sin(th)
    const sole = 0.05 * S.h * env
    const wave = S.frill ? Math.sin(s * S.frill.freq * Math.PI * 2) : 0
    const ripple = S.frill ? S.frill.amp * (0.6 + 0.4 * wave) : 0
    let x: number
    let y: number
    if (sn >= 0) {
      const round = 2 / 2.05
      const xx = Math.sign(c) * Math.pow(Math.abs(c), round)
      const edge = Math.pow(1 - sn, 6)
      x = w * xx * (1 + (S.flare + ripple) * edge)
      y = sole + (h + mantle * env) * Math.pow(sn, round)
      if (S.frill) y += S.frill.amp * 0.35 * edge * wave * env
      y +=
        S.keel * env * smooth(0.04, 0.2, s) * (1 - smooth(0.4, 0.58, s)) * Math.exp(-xx * xx * 22)
      if (S.slit) {
        const open = Math.sin(clamp01((s - S.slit.from) / (S.slit.to - S.slit.from)) * Math.PI)
        y -= S.slit.depth * h * open * Math.exp(-xx * xx * 14)
        y += S.slit.depth * 0.45 * h * open * bell(Math.abs(xx), 0.42, 0.16)
      }
    } else {
      x = w * c * (1 + S.flare + ripple)
      y = sole * (1 - Math.sqrt(-sn)) + (S.frill ? S.frill.amp * 0.35 * wave * env : 0)
    }
    return out
      .copy(p)
      .addScaledVector(up, y)
      .add(new THREE.Vector3(x, 0, 0))
  }

  geometry(rings = 56, segments = 32): THREE.BufferGeometry {
    const pos: number[] = []
    const uv: number[] = []
    const index: number[] = []
    const v = new THREE.Vector3()
    for (let i = 0; i <= rings; i++) {
      for (let j = 0; j <= segments; j++) {
        this.point(i / rings, (j / segments) * Math.PI * 2, v)
        pos.push(v.x, v.y, v.z)
        uv.push(i / rings, j / segments)
      }
    }
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segments; j++) {
        const a = i * (segments + 1) + j
        const b = a + segments + 1
        index.push(a, b, a + 1, b, b + 1, a + 1)
      }
    }
    return surface(pos, uv, index, rings, segments)
  }
}

/** A grid of points as a geometry, lit smoothly across the seam where it closes. */
function surface(
  pos: number[],
  uv: number[],
  index: number[],
  rings: number,
  segments: number,
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(index)
  geo.computeVertexNormals()

  const normal = geo.getAttribute('normal')
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  for (let i = 0; i <= rings; i++) {
    const first = i * (segments + 1)
    const last = first + segments
    a.fromBufferAttribute(normal, first)
    a.add(b.fromBufferAttribute(normal, last)).normalize()
    normal.setXYZ(first, a.x, a.y, a.z)
    normal.setXYZ(last, a.x, a.y, a.z)
  }
  return geo
}

/** A tube along a smooth curve, its radius running from `r0` to `r1`. */
export function tube(
  points: THREE.Vector3[],
  r0: number,
  r1: number,
  segments = 8,
  radial = 6,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points)
  const geo = new THREE.TubeGeometry(curve, segments, 1, radial, false)
  const p = geo.getAttribute('position')
  const c = new THREE.Vector3()
  const v = new THREE.Vector3()
  for (let i = 0; i <= segments; i++) {
    curve.getPointAt(i / segments, c)
    const r = r0 + (r1 - r0) * (i / segments)
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j
      v.fromBufferAttribute(p, k).sub(c).multiplyScalar(r).add(c)
      p.setXYZ(k, v.x, v.y, v.z)
    }
  }
  geo.computeVertexNormals()
  return geo
}

export interface CoilSpec {
  turns: number
  /** What the tube's radius and offset grow by each turn. */
  growth: number
  /** The opening's distance from the axis. */
  D: number
  /** The opening's drop down the axis. */
  T: number
  /** The opening's radius. */
  rho: number
  ribs: number
  ribAmp: number
  /** How far the lip flares at the opening. */
  lip: number
  spines?: { perTurn: number; len: number; angles: number[] }
}

/**
 * A shell after David Raup's coiling model: a tube whose radius and offset grow
 * by a fixed ratio each turn, so it is one shape at every size.
 */
export function coil(spec: CoilSpec): {
  whorls: THREE.BufferGeometry
  spines: THREE.BufferGeometry[]
} {
  const total = spec.turns * Math.PI * 2
  const k = Math.log(spec.growth) / (Math.PI * 2)
  const rings = Math.ceil(spec.turns * 32)
  const radial = 16
  const at = (th: number, ph: number) => {
    const size = Math.exp(k * (th - total))
    const rib = 1 + spec.ribAmp * Math.pow(Math.max(0, Math.cos(th * spec.ribs)), 8)
    const lip = 1 + spec.lip * smooth(total - 0.45, total, th)
    const out = new THREE.Vector3(Math.cos(th), Math.sin(th), 0)
    const centre = new THREE.Vector3(out.x, out.y, 0).multiplyScalar(spec.D * size)
    centre.z = -spec.T * size
    const dir = out.multiplyScalar(Math.cos(ph)).add(new THREE.Vector3(0, 0, Math.sin(ph)))
    return { p: centre.addScaledVector(dir, spec.rho * size * rib * lip), dir, size }
  }

  const pos: number[] = []
  const uv: number[] = []
  const index: number[] = []
  for (let i = 0; i <= rings; i++) {
    for (let j = 0; j <= radial; j++) {
      const { p } = at((total * i) / rings, (j / radial) * Math.PI * 2)
      pos.push(p.x, p.y, p.z)
      uv.push(i / rings, j / radial)
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j
      const b = a + radial + 1
      index.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }

  const spines: THREE.BufferGeometry[] = []
  if (spec.spines) {
    const { perTurn, len, angles } = spec.spines
    for (let th = total; th > total - Math.PI * 2 * 1.6; th -= (Math.PI * 2) / perTurn) {
      for (const ph of angles) {
        const { p, dir, size } = at(th, ph)
        const reach = len * size
        const base = p.clone().addScaledVector(dir, -0.05 * size)
        const bend = p.clone().addScaledVector(dir, reach * 0.5)
        bend.z += reach * 0.12
        const tip = p.clone().addScaledVector(dir, reach)
        spines.push(tube([base, bend, tip], 0.12 * size, 0.01, 6, 5))
      }
    }
  }

  return { whorls: surface(pos, uv, index, rings, radial), spines }
}

/**
 * The transform that seats a coil with its opening at `opening`, facing `down`,
 * and its spire pointing along `spire`.
 */
export function seat(
  spec: CoilSpec,
  size: number,
  opening: THREE.Vector3,
  spire: THREE.Vector3,
  down: THREE.Vector3,
): THREE.Matrix4 {
  const z = spire.clone().normalize()
  const x = down.clone().addScaledVector(z, -down.dot(z)).normalize()
  const y = z.clone().cross(x)
  const turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z))
  // The coil ends at angle `total`; unwinding by it puts the opening on +x.
  const at = new THREE.Vector3(spec.D, 0, -spec.T).multiplyScalar(size).applyQuaternion(turn)
  return new THREE.Matrix4()
    .compose(opening.clone().sub(at), turn, new THREE.Vector3(size, size, size))
    .multiply(new THREE.Matrix4().makeRotationZ(-spec.turns * Math.PI * 2))
}
