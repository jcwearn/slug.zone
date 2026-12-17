import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { DeathSounds, type DeathVoices } from './deathsounds.ts'
import { HALF_VOLUME_CELLS, nearest, place, placedSink, type Placement } from './placement.ts'
import type { Sink } from './sfx.ts'

// The approved polish plan, "Sound with direction": creature sounds pan by
// side relative to where the player faces, fall to half volume at 8 cells and
// are duller from behind.

/** Three.js's own right and forward for a camera yawed by `yaw`, as (x, z). */
function camera(yaw: number) {
  const cam = new THREE.PerspectiveCamera()
  cam.rotation.set(0, yaw, 0, 'YXZ')
  cam.updateMatrixWorld()
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion)
  const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion)
  return { right, ahead }
}

describe('side and dullness', () => {
  for (const yaw of [0, 0.7, Math.PI / 2, 2.4, -1.3]) {
    it(`agrees with three.js's camera at yaw ${yaw}`, () => {
      const { right, ahead } = camera(yaw)
      const me = { x: 10, z: 20, yaw }
      const at = (f: number, r: number) => ({
        x: me.x + ahead.x * f + right.x * r,
        z: me.z + ahead.z * f + right.z * r,
      })
      expect(place(at(0, 4), me).pan).toBeCloseTo(1, 5)
      expect(place(at(0, -4), me).pan).toBeCloseTo(-1, 5)
      expect(place(at(4, 0), me).pan).toBeCloseTo(0, 5)
      expect(place(at(-4, 0), me).pan).toBeCloseTo(0, 5)

      const front = place(at(4, 0), me).cutoff
      const side = place(at(0, 4), me).cutoff
      const back = place(at(-4, 0), me).cutoff
      expect(front).toBe(side)
      expect(back).toBeLessThan(front / 10)
    })
  }

  it('puts a creature off the left shoulder to the left and dull', () => {
    // Facing yaw 0 is facing -Z, so +X is to the right.
    const p = place({ x: -3, z: 2 }, { x: 0, z: 0, yaw: 0 })
    expect(p.pan).toBeLessThan(-0.5)
    expect(p.cutoff).toBeLessThan(20000)
  })

  it('keeps a creature standing on the player in the middle', () => {
    expect(place({ x: 3, z: 3 }, { x: 3, z: 3, yaw: 1 })).toMatchObject({ pan: 0, gain: 1 })
  })
})

describe('loudness', () => {
  const me = { x: 0, z: 0, yaw: 0 }
  it('is full beside the player and half at eight cells', () => {
    expect(HALF_VOLUME_CELLS).toBe(8)
    expect(place({ x: 0, z: 0.0001 }, me).gain).toBeCloseTo(1, 3)
    expect(place({ x: 8, z: 0 }, me).gain).toBeCloseTo(0.5, 10)
    expect(place({ x: 0, z: -8 }, me).gain).toBeCloseTo(0.5, 10)
  })
  it('keeps falling with distance', () => {
    const gains = [1, 4, 8, 16, 32].map((d) => place({ x: d, z: 0 }, me).gain)
    for (let i = 1; i < gains.length; i++) expect(gains[i]).toBeLessThan(gains[i - 1])
  })
})

describe('nearest', () => {
  it('is the closest of several, and null of none', () => {
    const a = { x: 9, z: 0 }
    const b = { x: -2, z: 1 }
    expect(nearest([a, b], { x: 0, z: 0 })).toBe(b)
    expect(nearest([], { x: 0, z: 0 })).toBeNull()
  })
})

describe('placedSink', () => {
  const at: Placement = { pan: -1, gain: 0.5, cutoff: 1400 }
  it('hands back the sink untouched when there is no placement', () => {
    const sink = { ac: {}, out: {}, now: 0 } as unknown as Sink
    expect(placedSink(sink, undefined)).toBe(sink)
  })
  it('never throws into the caller, and plays the sound where it was', () => {
    const ac = {
      createGain: () => {
        throw new Error('no audio')
      },
    }
    const sink = { ac, out: {}, now: 0 } as unknown as Sink
    expect(() => placedSink(sink, at)).not.toThrow()
    expect(placedSink(sink, at)).toBe(sink)
  })
})

describe('death sounds are placed', () => {
  function recorded() {
    const placements: (Placement | undefined)[] = []
    const voices: DeathVoices = {
      cry: (_t, _v, _s, _scale, at) => placements.push(at),
      remains: (_b, _big, _scale, at) => placements.push(at),
    }
    return { sounds: new DeathSounds(voices), placements }
  }
  const me = { x: 0, z: 0, yaw: 0 }

  it('places one cry of a type where the nearest died', () => {
    const { sounds, placements } = recorded()
    sounds.cry('grub', false, { x: 12, z: 0 })
    sounds.cry('grub', false, { x: -2, z: 0 })
    sounds.flush(1 / 60, me)
    expect(placements).toHaveLength(1)
    expect(placements[0]).toEqual(place({ x: -2, z: 0 }, me))
  })

  it('places a body beat too, and centres what has no position', () => {
    const { sounds, placements } = recorded()
    sounds.body('pop', false, { x: 0, z: 3 })
    sounds.cry('brute', false)
    sounds.flush(1 / 60, me)
    expect(placements[0]).toBeUndefined()
    expect(placements[1]).toEqual(place({ x: 0, z: 3 }, me))
  })
})
