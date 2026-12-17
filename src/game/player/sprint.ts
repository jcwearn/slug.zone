/**
 * The sprint meter and the stride it gives the picture.
 *
 * Plain state ticked by `updatePlayer`, so the game and the test players that
 * walk whole levels share one meter and cannot disagree about how far a
 * sprint goes.
 *
 * The picture's difference between a walk and a sprint lives here too, as
 * functions of `bobPhase` and `stride`. They are for the camera and the held
 * weapon only: what a shot or a glob reads is still the walk's rise.
 */

/** Seconds of sprinting a full meter holds. */
export const SPRINT_SECONDS = 6
/** Seconds an empty meter takes to fill, once it has rested. */
export const REFILL_SECONDS = 4
/** Seconds after a sprint ends before the meter starts to fill. */
export const REST_SECONDS = 0.5
/** Once dry, the player walks until the meter is this fraction full. */
export const RESUME_FRACTION = 0.5
/** Seconds the picture takes to move between a walk's stride and a sprint's. */
export const STRIDE_EASE = 0.2

/** The walk's bob, per cell and as a rise in fractions of the wall height. */
export const WALK_BOB_FREQUENCY = 9
export const WALK_BOB_RISE = 0.035
/** How much faster a sprint goes than a walk, which the bob is slowed by. */
export const RUN_MULTIPLIER = 1.75
/**
 * Phase radians a cell in a sprint. Dividing by the speed ratio keeps the beat
 * at bounces a second where the walk has it: at 1.75 times the speed the walk's
 * own frequency played 6.5 bounces a second, which is what looked goofy.
 */
export const SPRINT_BOB_FREQUENCY = WALK_BOB_FREQUENCY / RUN_MULTIPLIER
/** The sprint's bounce, as a rise in fractions of the wall height, and its roll in radians. */
export const SPRINT_BOB_RISE = 0.058
export const SPRINT_ROLL = 0.012

/** The weapon's swing in a sprint: sideways and up, and how much lower it is carried. */
export const SPRINT_SWAY = 0.034
export const SPRINT_LIFT = 0.022
export const SPRINT_CARRY = 0.012

export interface SprintState {
  /** Seconds of sprint left, 0 to SPRINT_SECONDS. */
  charge: number
  /** Seconds before the meter starts to refill. */
  rest: number
  /** Ran dry: walking until the meter is half full. */
  dry: boolean
  /** Whether this tick was a sprint. */
  sprinting: boolean
  /** 0 for a walk's picture to 1 for a sprint's, eased over STRIDE_EASE. */
  stride: number
}

export function createSprint(): SprintState {
  return { charge: SPRINT_SECONDS, rest: 0, dry: false, sprinting: false, stride: 0 }
}

/**
 * One tick of the meter. `wants` is the run key and `moving` whether the player
 * is trying to go anywhere: standing still while holding Shift costs nothing.
 * Returns whether the player sprints this tick.
 */
export function tickSprint(
  sprint: SprintState,
  wants: boolean,
  moving: boolean,
  dt: number,
): boolean {
  if (sprint.dry && sprint.charge >= SPRINT_SECONDS * RESUME_FRACTION) sprint.dry = false

  sprint.sprinting = wants && moving && !sprint.dry && sprint.charge > 0
  if (sprint.sprinting) {
    sprint.charge -= dt
    sprint.rest = REST_SECONDS
    if (sprint.charge <= 0) {
      sprint.charge = 0
      sprint.dry = true
    }
  } else if (sprint.rest > 0) {
    sprint.rest = Math.max(0, sprint.rest - dt)
  } else {
    sprint.charge = Math.min(SPRINT_SECONDS, sprint.charge + (dt * SPRINT_SECONDS) / REFILL_SECONDS)
  }

  const step = dt / STRIDE_EASE
  sprint.stride = sprint.sprinting
    ? Math.min(1, sprint.stride + step)
    : Math.max(0, sprint.stride - step)
  return sprint.sprinting
}

/** Phase radians a cell at this stride. */
export const bobFrequency = (stride: number): number =>
  WALK_BOB_FREQUENCY + (SPRINT_BOB_FREQUENCY - WALK_BOB_FREQUENCY) * stride

/**
 * What the camera adds to the walk's rise, in fractions of the wall height.
 * `eyeOffset` carries the walk's rise on its own, which shots and globs read.
 */
export function sprintLift(bobPhase: number, stride: number): number {
  return Math.sin(bobPhase) * (SPRINT_BOB_RISE - WALK_BOB_RISE) * stride
}

/** The camera's roll in a sprint, one lean each way for every two bounces. */
export function sprintRoll(bobPhase: number, stride: number): number {
  return Math.sin(bobPhase / 2) * SPRINT_ROLL * stride
}

/** The meter as a fraction of full, and whether the RUN plate is up. */
export const sprintFraction = (sprint: SprintState): number => sprint.charge / SPRINT_SECONDS
export const sprintShown = (sprint: SprintState): boolean => sprint.charge < SPRINT_SECONDS
