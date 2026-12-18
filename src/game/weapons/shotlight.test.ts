import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { CAMERA_FOV, RT_HEIGHT } from '../engine/renderer.ts'
import { mulberry32 } from '../engine/math.ts'
import { WEAPONS } from './definitions.ts'
import { PERKS, weaponFor } from './perks.ts'
import { BURSTS, bursts, lightKind, MAX_PULSES, ShotGlow } from './shotlight.ts'
import { CHIP_MAX_PIXELS, chipScale } from './tracers.ts'

// Intent (the task's goal, item 5): no weapon, with any perks, makes the
// room's light pulse more than three times in any second; faster weapons hold
// a steady glow, and reduced motion has no pulse at all.

const DT = 1 / 60
const SECONDS = 4

/** Every weapon, bare, with each of its perks alone, and with all of them. */
function loadouts(): { name: string; def: ReturnType<typeof weaponFor> }[] {
  return Object.keys(WEAPONS).flatMap((id) => {
    const own = PERKS.filter((p) => p.weapon === id)
    return [
      { name: id, def: weaponFor(new Set(), id) },
      ...own.map((p) => ({ name: `${id}+${p.id}`, def: weaponFor(new Set([p.id]), id) })),
      { name: `${id}+all`, def: weaponFor(new Set(own.map((p) => p.id)), id) },
    ]
  })
}

/**
 * Hold the trigger for SECONDS at the weapon's own cooldown and return the
 * strength of the room's light each tick, the blast landing with each shot.
 */
function held(def: ReturnType<typeof weaponFor>, still: boolean): number[] {
  const glow = new ShotGlow()
  const seen: number[] = []
  let next = 0
  for (let tick = 0; tick < SECONDS / DT; tick++) {
    if (tick * DT >= next - 1e-9) {
      glow.fired(def, still)
      if (def.lob) glow.blast(still)
      next += def.cooldown
    }
    glow.update(DT)
    seen.push(glow.shot + glow.boom)
  }
  return seen
}

/** Separate climbs of the light: a run of ticks where it rises by more than a hair. */
function pulsesIn(seen: number[], from: number, to: number): number {
  let count = 0
  let rising = false
  for (let i = Math.max(1, from); i < Math.min(seen.length, to); i++) {
    const up = seen[i] - seen[i - 1] > 0.5
    if (up && !rising) count++
    rising = up
  }
  return count
}

describe('the light a shot throws', () => {
  for (const { name, def } of loadouts()) {
    it(`${name} never pulses the room more than ${MAX_PULSES} times in a second`, () => {
      const seen = held(def, false)
      const second = Math.round(1 / DT)
      for (let from = 0; from + second <= seen.length; from += 5) {
        expect(pulsesIn(seen, from, from + second)).toBeLessThanOrEqual(MAX_PULSES)
      }
    })

    it(`${name} throws no light at all under reduced motion`, () => {
      expect(Math.max(...held(def, true))).toBe(0)
    })
  }

  it('a weapon that fires faster than three a second holds one steady glow', () => {
    const sprinkler = weaponFor(new Set(), 'sprinkler')
    expect(lightKind(sprinkler, false)).toBe('glow')
    const seen = held(sprinkler, false)
    // Once up, it stays within a tenth of itself for the rest of the hold.
    const settled = seen.slice(Math.round(0.5 / DT))
    expect(Math.min(...settled)).toBeGreaterThan(Math.max(...settled) * 0.9)
  })

  it('a slow weapon flashes and falls back to dark between shots', () => {
    const lobber = weaponFor(new Set(), 'saltlick')
    expect(lightKind(lobber, false)).toBe('pulse')
    const glow = new ShotGlow()
    glow.fired(lobber, false)
    const lit = glow.shot
    for (let i = 0; i < 30; i++) glow.update(DT)
    expect(lit).toBeGreaterThan(50)
    expect(glow.shot).toBeLessThan(lit * 0.05)
  })

  it('the Salt Saw, which has no flash, throws none', () => {
    expect(lightKind(WEAPONS.saltsaw, false)).toBe('none')
  })
})

describe('painted bursts', () => {
  const colours = (t: THREE.DataTexture) => {
    const data = t.image.data as Uint8Array
    const seen = new Set<string>()
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 3] > 0) seen.add(`${data[i]},${data[i + 1]},${data[i + 2]}`)
    return seen
  }

  for (const def of Object.values(WEAPONS).filter((w) => w.flash.size > 0)) {
    it(`${def.id} has four different bursts, each in three flat tones of its colour`, () => {
      const set = bursts(def)
      expect(set).toHaveLength(BURSTS)
      const pictures = new Set(
        set.map((t) => Buffer.from(t.image.data as Uint8Array).toString('base64')),
      )
      expect(pictures.size).toBe(BURSTS)
      const tint = [
        (def.flash.colour >> 16) & 255,
        (def.flash.colour >> 8) & 255,
        def.flash.colour & 255,
      ]
      for (const t of set) {
        expect(colours(t)).toEqual(
          new Set(['255,255,255', tint.join(','), tint.map((c) => Math.round(c * 0.8)).join(',')]),
        )
      }
    })
  }
})

describe('chips', () => {
  // Intent: hits throw chips that are never drawn wider than about five pixels.
  it('never cover more than five pixels of the picture, at any distance or turn', () => {
    const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 320 / RT_HEIGHT, 0.1, 200)
    camera.updateMatrixWorld()
    const rng = mulberry32(7)
    const octahedron = new THREE.OctahedronGeometry(0.62, 0).getAttribute('position')
    for (const distance of [0.3, 0.8, 1.5, 3, 6, 12, 30]) {
      for (let n = 0; n < 40; n++) {
        const size = chipScale(5, distance)
        const chip = new THREE.Object3D()
        chip.position.set((rng() - 0.5) * 0.1, (rng() - 0.5) * 0.1, -distance)
        chip.scale.set(size, size * 1.35, size)
        chip.rotation.set(rng() * 6, rng() * 6, rng() * 6)
        chip.updateMatrixWorld()
        const xs: number[] = []
        const ys: number[] = []
        const at = new THREE.Vector3()
        for (let v = 0; v < octahedron.count; v++) {
          at.fromBufferAttribute(octahedron, v).applyMatrix4(chip.matrixWorld).project(camera)
          xs.push(((at.x + 1) / 2) * 320)
          ys.push(((1 - at.y) / 2) * RT_HEIGHT)
        }
        const wide = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
        expect(wide).toBeLessThanOrEqual(CHIP_MAX_PIXELS + 0.5)
      }
    }
  })

  it('keeps a small chip at its own size where that is already under the limit', () => {
    expect(chipScale(0.01, 6)).toBeCloseTo(0.0115, 6)
  })
})
