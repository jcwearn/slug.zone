import * as THREE from 'three'
import { RAMPS } from '../data/palette.ts'
import { WEAPONS } from '../weapons/definitions.ts'
import type { Tracers } from '../weapons/tracers.ts'
import type { Grain } from '../weapons/types.ts'
import type { Level } from './level.ts'

/**
 * What a secret does as it gives way: dust shaken off the leaf, gold glints,
 * and a gold light that dies away.
 */

/** Seconds the light takes to die. */
export const GLOW_TIME = 1.4
const GLOW = 30

const SALT = WEAPONS.saltshaker.grain
const DUST: Grain = { ...SALT, colour: RAMPS.stone[6], gravity: 3 }
/** Rises, where the dust falls. */
const GLINT: Grain = { ...SALT, colour: RAMPS.lamp[6], gravity: -0.8 }

export class Reveal {
  /**
   * In the scene from the start at no strength: adding a light later would
   * recompile every material at the moment of opening.
   */
  readonly light = new THREE.PointLight(RAMPS.lamp[4], 0, 14, 1.6)
  private left = 0

  /** `from` is the player, in grid units: the dust falls on their side. */
  burst(
    level: Level,
    door: { x: number; z: number },
    from: { x: number; z: number },
    tracers: Tracers,
    rng: () => number,
  ): void {
    const s = level.cellSize
    const dx = from.x - (door.x + 0.5)
    const dz = from.z - (door.z + 0.5)
    // The face of the leaf the player is in front of.
    const nx = Math.abs(dx) >= Math.abs(dz) ? Math.sign(dx) : 0
    const nz = nx === 0 ? Math.sign(dz) : 0
    const faceX = (door.x + 0.5 + nx * 0.55) * s
    const faceZ = (door.z + 0.5 + nz * 0.55) * s

    const throwOne = (style: Grain, y: number, up: number, size: number, life: number) => {
      const along = (rng() - 0.5) * s
      const out = 0.2 + rng() * 1.2
      tracers.spawn(
        faceX + nz * along,
        y,
        faceZ + nx * along,
        nx * out + (rng() - 0.5) * 0.6,
        up,
        nz * out + (rng() - 0.5) * 0.6,
        size,
        life,
        style,
      )
    }
    for (let i = 0; i < 70; i++) {
      // Half off the lintel, half kicked up from the sill.
      const top = i % 2 === 0
      const y = top ? level.wallHeight * (0.8 + rng() * 0.2) : rng() * 0.6
      throwOne(DUST, y, top ? -rng() : 0.5 + rng() * 1.5, 0.03 + rng() * 0.05, 0.6 + rng() * 0.8)
    }
    for (let i = 0; i < 30; i++) {
      const y = level.wallHeight * (0.15 + rng() * 0.6)
      throwOne(GLINT, y, rng() * 0.8, 0.025 + rng() * 0.035, 0.5 + rng() * 1.1)
    }

    this.light.position.set(faceX, level.wallHeight * 0.55, faceZ)
    this.left = GLOW_TIME
    this.light.intensity = GLOW
  }

  update(dt: number): void {
    this.left = Math.max(0, this.left - dt)
    this.light.intensity = GLOW * (this.left / GLOW_TIME)
  }

  clear(): void {
    this.left = 0
    this.light.intensity = 0
  }
}
