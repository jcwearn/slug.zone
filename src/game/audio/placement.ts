import { aimDirection } from '../player/aim.ts'
import { movementDelta } from '../player/controller.ts'
import type { Sink } from './sfx.ts'

/** Where a sound is, in cells, and who is listening, in cells and radians. */
export interface Source {
  x: number
  z: number
}
export interface Listener extends Source {
  yaw: number
}

/** How a sound is heard: -1 hard left to 1 hard right, a gain and a low-pass cutoff in Hz. */
export interface Placement {
  pan: number
  gain: number
  cutoff: number
}

/** Cells of walking at which a sound is half as loud as it is beside you. */
export const HALF_VOLUME_CELLS = 8
/** Nothing is filtered when it is ahead or to the side; directly behind it sits here. */
const OPEN = 20000
const BEHIND = 1400
/** Inside this many cells the side a sound is on flips too fast to mean anything. */
const NEAR_FIELD = 1

/**
 * One function places a creature's sound. Facing comes from `aimDirection` and
 * `movementDelta`, the project's two statements of which way is forward and
 * which is right, so the side agrees with the picture.
 */
export function place(source: Source, listener: Listener): Placement {
  const dx = source.x - listener.x
  const dz = source.z - listener.z
  const distance = Math.hypot(dx, dz)
  const gain = 1 / (1 + distance / HALF_VOLUME_CELLS)
  if (!(distance > 1e-6)) return { pan: 0, gain: 1, cutoff: OPEN }

  const ahead = aimDirection(listener.yaw, 0)
  const right = movementDelta(listener.yaw, 1, 0)
  const toward = { x: dx / distance, z: dz / distance }
  const side = toward.x * right.x + toward.z * right.z
  const front = toward.x * ahead.x + toward.z * ahead.z

  const behind = Math.max(0, -front)
  return {
    pan: Math.max(-1, Math.min(1, side * Math.min(1, distance / NEAR_FIELD))),
    gain,
    cutoff: OPEN * (BEHIND / OPEN) ** behind,
  }
}

/** The nearest of `sources` to the listener, or null when there are none. */
export function nearest<T extends Source>(sources: readonly T[], listener: Source): T | null {
  let best: T | null = null
  let bestDistance = Infinity
  for (const s of sources) {
    const d = Math.hypot(s.x - listener.x, s.z - listener.z)
    if (d < bestDistance) {
      best = s
      bestDistance = d
    }
  }
  return best
}

/**
 * A sink whose sound arrives as `at` says. Only what a sound is connected to
 * changes, so every voice stays as written. It never throws: a context that
 * cannot pan plays the sound where it was.
 */
export function placedSink(sink: Sink, at: Placement | null | undefined): Sink {
  if (!at) return sink
  try {
    const { ac, out } = sink
    const bus = ac.createGain()
    bus.gain.value = at.gain
    const dull = ac.createBiquadFilter()
    dull.type = 'lowpass'
    dull.frequency.value = at.cutoff
    const panner = ac.createStereoPanner()
    panner.pan.value = at.pan
    bus.connect(dull).connect(panner).connect(out)
    return { ...sink, out: bus }
  } catch {
    return sink
  }
}
