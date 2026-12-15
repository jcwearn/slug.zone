import * as THREE from 'three'
import { KEY_COLOURS, LIME, RAMPS } from '../data/palette.ts'
import { mulberry32 } from '../engine/math.ts'
import { drawText, glyphHeight, measureText } from '../ui/font.ts'
import type { Door } from './doors.ts'
import { FOUR_WAYS, placeSeed } from './lightgrid.ts'
import { cellAt, type Cell, type Level } from './level.ts'

/**
 * The way out: a drain in the floor with a green glow rising from it, and a lit
 * EXIT sign on the wall behind. All of it is picture only and is built from the
 * exit cell and its neighbours, so no level has to say anything about it.
 *
 * Everything here is unlit and unfogged: it has to read from the dark end of a
 * corridor, where a lit surface is nothing at all.
 */

/** Across the grate, as a share of a cell. */
const GRATE_SPAN = 0.62
const GRATE_TEXELS = 40
/** Height of the glow over the drain, as a share of the room's. */
const GLOW_HEIGHT = 0.55
const MOTES = 16
/** Across the sign, as a share of a cell. */
const SIGN_SPAN = 0.62
/**
 * Height of the sign's middle, as a share of the room's: high enough that the
 * crosshair is clear of the letters from where the exit is pressed.
 */
const SIGN_HEIGHT = 0.82
/** How far the sign floats off its wall, so it never z-fights with it. */
const INSET = 0.04
/** Clear of the floor for the same reason. */
const LIFT = 0.02
/** Seconds for one full breath of the pulse. */
const PULSE_PERIOD = 2.4
/** Object names, for finding the pieces in the scene. */
export const DRAIN = 'exit-drain'
export const SIGN = 'exit-sign'

export interface Painted {
  width: number
  height: number
  /** RGBA rows from the bottom up, as a DataTexture reads them. */
  data: Uint8Array<ArrayBuffer>
}

function canvas(width: number, height: number): Painted {
  return { width, height, data: new Uint8Array(width * height * 4) }
}

/** `y` counts down from the top. */
function dot(to: Painted, x: number, y: number, colour: number, alpha = 255): void {
  const at = ((to.height - 1 - y) * to.width + x) * 4
  to.data.set([(colour >> 16) & 255, (colour >> 8) & 255, colour & 255, alpha], at)
}

/** A round steel grate with the light coming up between its bars. */
export function paintGrate(): Painted {
  const grate = canvas(GRATE_TEXELS, GRATE_TEXELS)
  const radius = GRATE_TEXELS / 2
  for (let y = 0; y < GRATE_TEXELS; y++) {
    for (let x = 0; x < GRATE_TEXELS; x++) {
      const dx = x + 0.5 - radius
      const dy = y + 0.5 - radius
      const r = Math.hypot(dx, dy)
      if (r > radius) continue
      if (r > radius - 3) {
        // The rim, lit from the top left.
        dot(grate, x, y, RAMPS.steel[r > radius - 1 ? 2 : dx + dy < 0 ? 6 : 4])
      } else if (x % 6 < 2 || y % 6 < 2) {
        dot(grate, x, y, RAMPS.steel[x % 6 === 0 || y % 6 === 0 ? 3 : 1])
      } else {
        const depth = r / (radius - 3)
        // Dim on purpose: the exit prompt is lime, and is read against this.
        dot(grate, x, y, RAMPS.lime[depth < 0.4 ? 2 : 1])
      }
    }
  }
  return grate
}

/** EXIT in the game's own font, on a dark plate. */
export function paintSign(colour: number): Painted {
  const text = 'EXIT'
  const pad = 3
  const sign = canvas(measureText(text) + pad * 2, glyphHeight() + pad * 2)
  for (let y = 0; y < sign.height; y++) {
    for (let x = 0; x < sign.width; x++) {
      const edge = x === 0 || y === 0 || x === sign.width - 1 || y === sign.height - 1
      dot(sign, x, y, edge ? colour : RAMPS.murk[0])
    }
  }
  // The font only ever fills rectangles, so this stands in for a canvas and
  // lets the sign be painted where there is no DOM.
  const pen = {
    fillStyle: '',
    fillRect(x: number, y: number, w: number, h: number) {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) dot(sign, x + i, y + j, colour)
    },
  }
  drawText(pen as unknown as CanvasRenderingContext2D, text, pad, pad, '')
  return sign
}

/** The glow's own shape: strongest at the drain, gone at the top. */
function paintGlow(): Painted {
  const glow = canvas(1, 32)
  for (let y = 0; y < glow.height; y++) {
    const up = 1 - y / (glow.height - 1)
    dot(glow, 0, y, LIME, Math.round(Math.pow(1 - up, 1.6) * 70))
  }
  return glow
}

function texture({ data, width, height }: Painted): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, width, height)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/**
 * The wall an exit cell's sign hangs on: the one facing the way in, if there is
 * such a wall, else any. Doors and secrets do not count, because they rise and
 * would leave the sign hanging in the air.
 */
export function signWall(level: Level, cell: Cell): { dx: number; dz: number } | null {
  const isWall = (dx: number, dz: number) => {
    const beside = cellAt(level, cell.x + dx, cell.z + dz)
    return !beside || Boolean(beside.wall ?? beside.void)
  }
  const walls = FOUR_WAYS.filter(([dx, dz]) => isWall(dx, dz))
  const way = walls.find(([dx, dz]) => !isWall(-dx, -dz)) ?? walls[0]
  return way ? { dx: way[0], dz: way[1] } : null
}

interface Motes {
  points: THREE.Points
  /** Where each mote started, as x, rise 0..1, z and speed in rises a second. */
  seeds: [number, number, number, number][]
}

export class ExitViews {
  readonly group = new THREE.Group()
  private readonly owned: { dispose(): void }[] = []
  private readonly signs: THREE.Mesh[] = []
  private readonly lights: THREE.PointLight[] = []
  private readonly motes: Motes[] = []
  private readonly open: THREE.MeshBasicMaterial
  private readonly shut: THREE.MeshBasicMaterial
  private readonly glow: THREE.MeshBasicMaterial
  private readonly glowHeight: number
  private age = 0

  constructor(level: Level) {
    const s = level.cellSize
    // Y is NOT scaled by cellSize -- the room is `wallHeight` units tall.
    const h = level.wallHeight
    this.glowHeight = h * GLOW_HEIGHT

    const unlit = (map: Painted, extra: THREE.MeshBasicMaterialParameters = {}) => {
      const tex = this.own(texture(map))
      return this.own(new THREE.MeshBasicMaterial({ map: tex, fog: false, ...extra }))
    }
    const grate = unlit(paintGrate(), { alphaTest: 0.5 })
    this.glow = unlit(paintGlow(), {
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      // Both sides, so it is still there with the player standing in it.
      side: THREE.DoubleSide,
    })
    const signArt = paintSign(LIME)
    this.open = unlit(signArt)
    this.shut = unlit(paintSign(KEY_COLOURS.red))
    const moteMaterial = this.own(
      new THREE.PointsMaterial({
        color: RAMPS.lime[6],
        size: 1,
        sizeAttenuation: false,
        fog: false,
      }),
    )

    const across = s * GRATE_SPAN
    const grateGeometry = this.own(new THREE.PlaneGeometry(across, across))
    const glowGeometry = this.own(
      new THREE.CylinderGeometry(across * 0.42, across * 0.46, this.glowHeight, 16, 1, true),
    )
    const signGeometry = this.own(
      new THREE.PlaneGeometry(s * SIGN_SPAN, (s * SIGN_SPAN * signArt.height) / signArt.width),
    )
    // A level with a seal starts shut, so the sign is never green for a frame.
    const sealed = level.cells.some((c) => c.door?.seal)

    for (const cell of level.cells.filter((c) => c.exit)) {
      const x = (cell.x + 0.5) * s
      const z = (cell.z + 0.5) * s

      const floor = new THREE.Mesh(grateGeometry, grate)
      floor.name = DRAIN
      floor.position.set(x, LIFT, z)
      floor.rotation.x = -Math.PI / 2

      const column = new THREE.Mesh(glowGeometry, this.glow)
      column.position.set(x, this.glowHeight / 2, z)

      const rng = mulberry32(placeSeed(level.id, cell.x, cell.z))
      const seeds: Motes['seeds'] = Array.from({ length: MOTES }, () => {
        const angle = rng() * Math.PI * 2
        const out = Math.sqrt(rng()) * across * 0.36
        return [Math.cos(angle) * out, rng(), Math.sin(angle) * out, 0.15 + rng() * 0.25]
      })
      const geometry = this.own(new THREE.BufferGeometry())
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MOTES * 3), 3))
      const points = new THREE.Points(geometry, moteMaterial)
      points.position.set(x, 0, z)
      // The positions move every frame, so a bounding sphere would be stale.
      points.frustumCulled = false
      this.motes.push({ points, seeds })

      const light = new THREE.PointLight(LIME, 18, s * 5, 1.8)
      light.position.set(x, h * 0.35, z)
      this.lights.push(light)

      this.group.add(floor, column, points, light)

      const wall = signWall(level, cell)
      if (!wall) continue
      const sign = new THREE.Mesh(signGeometry, sealed ? this.shut : this.open)
      sign.name = SIGN
      sign.position.set(
        x + wall.dx * (s / 2 - INSET),
        h * SIGN_HEIGHT,
        z + wall.dz * (s / 2 - INSET),
      )
      // A plane faces +z; turn it to look back into the cell.
      sign.rotation.y = Math.atan2(-wall.dx, -wall.dz)
      this.signs.push(sign)
      this.group.add(sign)
    }

    this.update(0)
  }

  /** Breathe and rise, and turn the signs red for as long as the seal holds. */
  update(dt: number, doors?: readonly Door[]): void {
    this.age += dt
    const pulse = 0.5 + 0.5 * Math.sin((this.age / PULSE_PERIOD) * Math.PI * 2)
    this.glow.opacity = 0.7 + pulse * 0.3
    for (const light of this.lights) light.intensity = 14 + pulse * 8

    for (const { points, seeds } of this.motes) {
      const position = points.geometry.getAttribute('position')
      seeds.forEach(([x, start, z, speed], i) => {
        position.setXYZ(i, x, ((start + this.age * speed) % 1) * this.glowHeight, z)
      })
      position.needsUpdate = true
    }

    if (!doors) return
    const sealed = doors.some((door) => door.seal && door.phase === 'closed')
    for (const sign of this.signs) sign.material = sealed ? this.shut : this.open
  }

  dispose(): void {
    for (const thing of this.owned) thing.dispose()
  }

  private own<T extends { dispose(): void }>(thing: T): T {
    this.owned.push(thing)
    return thing
  }
}
