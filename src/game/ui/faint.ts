/**
 * The red fade: when something hurts the player, the view drains of colour and
 * darkens to red from the side the blow came from, as if light-headed. Ahead is
 * the top of the picture and behind is the bottom, so a player with the sound
 * off can still tell where it came from.
 *
 * Pure. The palette pass in `engine/quantize.ts` draws it from what `toward`
 * hands back, and `shutAt` is that same drawing in TypeScript so the limits
 * below can be tested.
 */

/**
 * How hard the fade closes in, as a fraction of its design strength. The one
 * number to change if it is too faint or too strong; the player's own pick of
 * 100% for the plan is 1.
 */
export const HIT_STRENGTH = 1

/** Seconds to close in, to stay fully in, and until the fade has cleared. */
export const CLOSE_IN = 0.07
export const HOLD_UNTIL = 0.3
export const CLEAR_BY = 1.1

/** Fades alive at once, one per side. The shader reads this many. */
export const MOST_FADES = 8

/** A hit this close (radians) to a fade that is already up carries it on. */
export const CARRY_ON = (30 * Math.PI) / 180

/**
 * Health lost at which a hit counts as a Grub's bite (the smallest), and the
 * span above it over which the fade grows to a Brute-sized blow.
 */
const SMALLEST_HIT = 6
const HIT_SPAN = 24
/** A bite closes the fade this far; the biggest blow closes it fully. */
const SMALLEST_DEPTH = 0.86

/**
 * The play view on the 320x200 picture, as a centre and half-height in
 * fractions of its height. The status bar covers the rows under it, and the
 * fade is laid across what is left so its top really is the top of the view.
 */
export const SCREEN_HEIGHT = 200
export const BAR_HEIGHT = 46
export const PLAY_HALF = (SCREEN_HEIGHT - BAR_HEIGHT) / SCREEN_HEIGHT / 2
export const PLAY_CENTRE = BAR_HEIGHT / SCREEN_HEIGHT + PLAY_HALF

export interface Fade {
  /** World bearing of what hit, in the same sense as the player's yaw. */
  bearing: number
  /** 0 for the smallest hit, 1 for a Brute-sized one. */
  size: number
  age: number
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const smooth = (e: number) => e * e * (3 - 2 * e)
/** The inverse of `smooth` on 0..1. */
const unsmooth = (v: number) => 0.5 - Math.sin(Math.asin(1 - 2 * v) / 3)

const sizeOf = (health: number) => Math.min(1, Math.max(0, health - SMALLEST_HIT) / HIT_SPAN)
const depthOf = (size: number) => SMALLEST_DEPTH + (1 - SMALLEST_DEPTH) * size

/** How far this fade has closed in right now, 0 to 1, before strength. */
export function level(fade: Fade): number {
  const t = fade.age
  const shape =
    t < CLOSE_IN
      ? t / CLOSE_IN
      : t < HOLD_UNTIL
        ? 1
        : Math.max(0, 1 - (t - HOLD_UNTIL) / (CLEAR_BY - HOLD_UNTIL))
  return smooth(shape) * depthOf(fade.size)
}

/**
 * Start a fade for a hit that cost `health`, from `bearing`. A hit within
 * `CARRY_ON` of one already up goes on from where that one has got to rather
 * than from nothing, so a pack biting in turn never makes it blink.
 */
export function addFade(fades: Fade[], bearing: number, health: number): void {
  const size = sizeOf(health)
  const near = fades.find((f) => Math.abs(wrap(f.bearing - bearing)) < CARRY_ON)
  if (near) {
    const now = level(near)
    near.size = Math.max(near.size, size)
    near.bearing = bearing
    // Back into the close-in at the level it is at, so the hold starts over
    // without the picture dipping or jumping.
    near.age = unsmooth(Math.min(1, now / depthOf(near.size))) * CLOSE_IN
    return
  }
  if (fades.length >= MOST_FADES) {
    let weakest = 0
    for (let i = 1; i < fades.length; i++) if (level(fades[i]) < level(fades[weakest])) weakest = i
    fades.splice(weakest, 1)
  }
  fades.push({ bearing, size, age: 0 })
}

export function tickFades(fades: Fade[], dt: number): void {
  for (const f of fades) f.age += dt
  for (let i = fades.length - 1; i >= 0; i--) if (fades[i].age >= CLEAR_BY) fades.splice(i, 1)
}

/**
 * What the palette pass reads: x across the view (right is +), y up it, and how
 * shut, with the bearing taken against where the player now faces so it keeps
 * its place in the world as they turn.
 */
export function toward(fade: Fade, yaw: number): [number, number, number] {
  const rel = wrap(yaw - fade.bearing)
  return [Math.sin(rel), Math.cos(rel), Math.min(1, level(fade) * HIT_STRENGTH)]
}

const step = (a: number, b: number, x: number) =>
  smooth(Math.min(1, Math.max(0, (x - a) / (b - a))))

/** Where across the view the fade begins and is full, along its own side. */
export const SIDE_FROM = -0.25
export const SIDE_TO = 0.95
/** The corners are closed in a little more, between these distances from the middle. */
export const RING_FROM = 0.6
export const RING_TO = 1.4
export const RING_WEIGHT = 0.4
/** No pixel ever goes fully dark: something of the world stays to be seen. */
export const MOST_SHUT = 0.97

/**
 * How shut the view is at a point, with `px` -1..1 across the play view and
 * `py` -1..1 up it. The palette pass computes the same thing per pixel.
 */
export function shutAt(px: number, py: number, hurt: readonly (readonly number[])[]): number {
  let shut = 0
  for (const [x, y, k] of hurt) {
    const edge =
      step(SIDE_FROM, SIDE_TO, px * x + py * y) +
      RING_WEIGHT * step(RING_FROM, RING_TO, Math.hypot(px, py))
    shut = Math.max(shut, k * Math.min(MOST_SHUT, edge))
  }
  return shut
}
