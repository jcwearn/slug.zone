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
  /** Radians the view is rolled and pitched by the last hit, at its start. */
  hitRoll: number
  hitPitch: number
  /** Seconds the hit's kick has left. */
  hitLeft: number
}

export function createFeel(): Feel {
  return {
    climb: 0,
    recover: 0,
    shakePixels: 0,
    shakeLeft: 0,
    tick: 0,
    hitRoll: 0,
    hitPitch: 0,
    hitLeft: 0,
  }
}

/** Under reduced motion `still` leaves the view alone, as the hit kick does. */
export function kickFeel(feel: Feel, def: WeaponDef, still = false): void {
  if (still) return
  feel.climb = def.recoil.climb
  feel.recover = def.recoil.recover
  feel.shakePixels = def.shake.pixels
  feel.shakeLeft = def.shake.seconds
  feel.tick = 0
}

export function tickFeel(feel: Feel, dt: number): void {
  feel.climb *= Math.exp(-feel.recover * dt)
  feel.shakeLeft = Math.max(0, feel.shakeLeft - dt)
  feel.hitLeft = Math.max(0, feel.hitLeft - dt)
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
export function shakeFeel(feel: Feel, near: number, still = false): void {
  if (still) return
  const pixels = Math.round(BLAST_PIXELS * near)
  if (pixels <= 0 || (feel.shakeLeft > 0 && feel.shakePixels > pixels)) return
  feel.shakePixels = pixels
  feel.shakeLeft = BLAST_SHAKE
  feel.tick = 0
}

/** Seconds a hit's kick takes to die away. */
export const HIT_KICK_SECONDS = 0.35
/** Degrees the view tips for a hit of 6 health, the smallest there is. */
export const HIT_KICK_BASE = 2.5
/** Degrees more for each point of health above 6, up to the most. */
export const HIT_KICK_PER_POINT = 0.19
export const HIT_KICK_MOST = 7

/** Degrees the view tips away from a hit that cost `health`. */
export function hitKickDegrees(health: number): number {
  return Math.min(HIT_KICK_MOST, HIT_KICK_BASE + Math.max(0, health - 6) * HIT_KICK_PER_POINT)
}

/**
 * Tip the drawn view away from a blow: pitched up for one from ahead, down for
 * one from behind, and rolled to the side opposite one from the side. `rel` is
 * where the blow came from against where the player faces, 0 ahead and
 * positive to the right.
 *
 * A picture offset like the shake: the aim, the crosshair and the status bar
 * never move, and nothing here takes a random draw.
 */
export function hitKick(feel: Feel, rel: number, health: number): void {
  const radians = (hitKickDegrees(health) * Math.PI) / 180
  feel.hitRoll = Math.sin(rel) * radians
  feel.hitPitch = Math.cos(rel) * radians
  feel.hitLeft = HIT_KICK_SECONDS
}

/** The roll and pitch added to the drawn camera this tick, in radians. */
export function hitKickAngles(feel: Feel): { roll: number; pitch: number } {
  const left = feel.hitLeft / HIT_KICK_SECONDS
  // Squared, so it snaps away at the start and settles gently.
  const ease = left * left
  return { roll: feel.hitRoll * ease, pitch: feel.hitPitch * ease }
}

/**
 * What the drawn camera takes from the feel this frame. With screen shake off
 * all three are still: the recoil's climb, the shake and the hit's kick go
 * together, and nothing else in the picture moves for them.
 */
export function viewFeel(
  feel: Feel,
  shake: boolean,
): { climb: number; kick: { roll: number; pitch: number }; offset: { x: number; y: number } } {
  if (!shake) return { climb: 0, kick: { roll: 0, pitch: 0 }, offset: { x: 0, y: 0 } }
  return { climb: feel.climb, kick: hitKickAngles(feel), offset: shakeOffset(feel) }
}
