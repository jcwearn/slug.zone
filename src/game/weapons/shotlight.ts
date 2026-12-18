import * as THREE from 'three'
import { mulberry32 } from '../engine/math.ts'
import type { WeaponDef } from './types.ts'

/**
 * The light a shot throws on the room, and the painted bursts at the muzzle.
 * Picture only: nothing here reads or draws from the game's random stream.
 */

/** No weapon may make the room's light pulse more often than this a second. */
export const MAX_PULSES = 3

export type LightKind = 'pulse' | 'glow' | 'none'

/**
 * How a shot lights the room. A weapon that can fire more than `MAX_PULSES`
 * times a second holds a steady glow while the trigger is down, since a flash
 * at ten a second strobes. Reduced motion has no change of light at all.
 * Read from the weapon as a player holds it, so a perk that speeds one up
 * moves it from a pulse to a glow.
 */
export function lightKind(def: WeaponDef, still: boolean): LightKind {
  if (still || def.flash.size === 0) return 'none'
  return def.cooldown * MAX_PULSES >= 1 - 1e-9 ? 'pulse' : 'glow'
}

/** Lantern units of a shot's light, by weapon. */
const PULSE: Record<string, { peak: number; fade: number }> = {
  saltshaker: { peak: 55, fade: 20 },
  saltlick: { peak: 90, fade: 13 },
}
const PULSE_DEFAULT = { peak: 150, fade: 13 }
/** Seconds a pulse stays at full before it fades: three ticks. */
const PULSE_HOLD = 0.05
/** Seconds a glow outlasts the last shot, longer than the slowest glow weapon's cooldown, or each gap would dim it and every shot would pulse. */
const GLOW_HOLD = 1 / MAX_PULSES + 0.02
/** Strength of a glow, and how quickly it comes up and goes away. */
const GLOW = 34
const GLOW_RATE = 14
const BOOM = 120
const BOOM_FADE = 7

/** The strengths alone, so the rule above can be measured without a scene. */
export class ShotGlow {
  pulse = 0
  boom = 0
  steady = 0
  private fade = 1
  private hold = 0
  private held = 0
  private glow = 0

  fired(def: WeaponDef, still: boolean): void {
    const kind = lightKind(def, still)
    if (kind === 'none') return
    if (kind === 'glow') {
      this.held = GLOW_HOLD
      this.glow = def.id === 'icemelter' ? GLOW * 0.75 : GLOW
      return
    }
    const style = PULSE[def.id] ?? PULSE_DEFAULT
    this.pulse = style.peak
    this.fade = style.fade
    this.hold = PULSE_HOLD
  }

  blast(still: boolean): void {
    if (!still) this.boom = BOOM
  }

  update(dt: number): void {
    if (this.hold > 0) this.hold -= dt
    else this.pulse *= Math.exp(-this.fade * dt)
    this.held = Math.max(0, this.held - dt)
    this.steady += ((this.held > 0 ? 1 : 0) - this.steady) * (1 - Math.exp(-GLOW_RATE * dt))
    this.boom *= Math.exp(-BOOM_FADE * dt)
  }

  /** What the light at the camera gives now. */
  get shot(): number {
    return this.pulse + this.steady * this.glow
  }
}

const TO_MUZZLE = new THREE.Vector3(0.15, 0.25, 0.7)
const WARM = new THREE.Color(0xffd9a0)
/** A glob's light stays under this, so a volley of them is not a lamp. */
const GLOB_LIGHT = 13

/**
 * Two lights that are always in the scene, mostly at nothing, so lighting a
 * shot never changes how many lights a material compiles with: the camera's
 * for a shot, and a travelling one for a glob or a Salt Lick's blast.
 */
export class ShotLight {
  readonly shot = new THREE.PointLight(0xffffff, 0, 46, 1.15)
  readonly other = new THREE.PointLight(0x8cff30, 0, 24, 1.4)
  private readonly glow = new ShotGlow()
  private readonly blastAt = new THREE.Vector3()
  private readonly offset = new THREE.Vector3()

  constructor(scene: THREE.Scene) {
    scene.add(this.shot, this.other)
  }

  fired(def: WeaponDef, still: boolean): void {
    if (lightKind(def, still) === 'none') return
    this.shot.color.setHex(def.flash.colour)
    if (!def.automatic) this.shot.color.lerp(WARM, 0.35)
    this.glow.fired(def, still)
  }

  blast(at: { x: number; y: number; z: number }, still: boolean): void {
    if (still) return
    this.glow.blast(still)
    this.blastAt.set(at.x, at.y + 0.6, at.z)
  }

  update(
    dt: number,
    camera: THREE.Camera,
    globs: readonly { active: boolean; x: number; z: number; worldY: number }[],
    cellSize: number,
  ): void {
    this.glow.update(dt)
    this.shot.intensity = this.glow.shot
    this.shot.position
      .copy(camera.position)
      .add(this.offset.copy(TO_MUZZLE).applyQuaternion(camera.quaternion))

    if (this.glow.boom > 2) {
      this.other.color.setHex(0xffc890)
      this.other.intensity = this.glow.boom
      this.other.position.copy(this.blastAt)
      return
    }
    // The nearest glob lights the floor and walls it flies past.
    let nearest: (typeof globs)[number] | null = null
    let best = Infinity
    for (const glob of globs) {
      if (!glob.active) continue
      const d = Math.hypot(
        glob.x * cellSize - camera.position.x,
        glob.z * cellSize - camera.position.z,
      )
      if (d < best) {
        best = d
        nearest = glob
      }
    }
    this.other.color.setHex(0x8cff30)
    // A glob's light follows it, so it moves with the glob and never flashes.
    this.other.intensity = nearest ? GLOB_LIGHT : 0
    if (nearest) this.other.position.set(nearest.x * cellSize, nearest.worldY, nearest.z * cellSize)
  }
}

const SIDE = 32
/**
 * One burst drawn in three flat tones: a white heart, the weapon's colour,
 * then a darker rim. `points` spikes of uneven length make each of the four
 * different from the others.
 */
function paint(seed: number, points: number, colour: number): THREE.DataTexture {
  const tint = [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255]
  const rng = mulberry32(seed)
  const spokes = Array.from({ length: points }, (_, i) => ({
    a: ((i + (rng() - 0.5) * 0.5) / points) * Math.PI * 2,
    r: 0.62 + rng() * 0.36,
    w: 0.16 + rng() * 0.12,
  }))
  const data = new Uint8Array(SIDE * SIDE * 4)
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      const u = ((x + 0.5) / SIDE) * 2 - 1
      const v = ((y + 0.5) / SIDE) * 2 - 1
      const a = Math.atan2(v, u)
      let edge = 0.3
      for (const s of spokes) {
        let d = Math.abs(a - s.a) % (Math.PI * 2)
        if (d > Math.PI) d = Math.PI * 2 - d
        edge = Math.max(edge, s.r * Math.max(0, 1 - (d / s.w) ** 0.8 * 0.75))
      }
      const t = Math.hypot(u, v) / edge
      const tone = t < 0.42 ? 2 : t < 0.72 ? 1 : t < 1 ? 0 : -1
      const i = (y * SIDE + x) * 4
      for (let c = 0; c < 3; c++)
        data[i + c] = tone === 2 ? 255 : Math.round(tint[c] * (tone === 1 ? 1 : 0.8))
      data[i + 3] = tone < 0 ? 0 : tone === 0 ? 150 : 255
    }
  }
  const texture = new THREE.DataTexture(data, SIDE, SIDE)
  texture.magFilter = texture.minFilter = THREE.NearestFilter
  texture.needsUpdate = true
  return texture
}

export const BURSTS = 4

/** The four bursts of a weapon, in its colour. Pouring weapons get a ring of narrow spikes. */
export function bursts(def: WeaponDef): THREE.DataTexture[] {
  return def.automatic
    ? [
        paint(5, 12, def.flash.colour),
        paint(13, 13, def.flash.colour),
        paint(17, 11, def.flash.colour),
        paint(29, 12, def.flash.colour),
      ]
    : [
        paint(3, 7, def.flash.colour),
        paint(8, 8, def.flash.colour),
        paint(21, 6, def.flash.colour),
        paint(34, 9, def.flash.colour),
      ]
}
