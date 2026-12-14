import type { WeaponDef } from './types.ts'

/**
 * What a shot does to the picture: the view tipping up and the screen shaking.
 *
 * Neither touches the aim or the simulation, so both live apart from the
 * arsenal and take no random draws.
 */
export interface Feel {
  /** Radians the view is tipped up right now. */
  climb: number
  recover: number
  shakePixels: number
  shakeLeft: number
  /** Ticks since the shot, which picks the shake's direction. */
  tick: number
}

export function createFeel(): Feel {
  return { climb: 0, recover: 0, shakePixels: 0, shakeLeft: 0, tick: 0 }
}

export function kickFeel(feel: Feel, def: WeaponDef): void {
  feel.climb = def.recoil.climb
  feel.recover = def.recoil.recover
  feel.shakePixels = def.shake.pixels
  feel.shakeLeft = def.shake.seconds
  feel.tick = 0
}

export function tickFeel(feel: Feel, dt: number): void {
  feel.climb *= Math.exp(-feel.recover * dt)
  feel.shakeLeft = Math.max(0, feel.shakeLeft - dt)
  feel.tick++
}

/** Round the four diagonals, so consecutive frames never sit in the same place. */
const SHAKE_STEPS = [
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
] as const

/** Where the picture is displaced this tick, in pixels. */
export function shakeOffset(feel: Feel): { x: number; y: number } {
  if (feel.shakeLeft <= 0) return { x: 0, y: 0 }
  const [x, y] = SHAKE_STEPS[feel.tick % SHAKE_STEPS.length]
  return { x: x * feel.shakePixels, y: y * feel.shakePixels }
}

/** Seconds the ground shakes for a blast at your feet. */
const BLAST_SHAKE = 0.3
/** Pixels it moves the picture there. */
const BLAST_PIXELS = 4

/**
 * Shake for an explosion `near` from 1, on top of you, down to 0, too far to
 * feel. It never calms a stronger shake already running.
 */
export function shakeFeel(feel: Feel, near: number): void {
  const pixels = Math.round(BLAST_PIXELS * near)
  if (pixels <= 0 || (feel.shakeLeft > 0 && feel.shakePixels > pixels)) return
  feel.shakePixels = pixels
  feel.shakeLeft = BLAST_SHAKE
  feel.tick = 0
}
