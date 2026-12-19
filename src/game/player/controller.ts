import {
  moveWithCollision,
  PLAYER_RADIUS,
  slideAlongDiscs,
  type Disc,
} from '../engine/collision.ts'
import { moveVector, type PlayerInput } from '../engine/input.ts'
import { clamp } from '../engine/math.ts'
import type { Level } from '../world/level.ts'
import {
  bobFrequency,
  createSprint,
  RUN_MULTIPLIER,
  tickSprint,
  WALK_BOB_RISE,
  type SprintState,
} from './sprint.ts'

/**
 * Player state and movement, in GRID units. The renderer scales by cellSize.
 *
 * Head bob is driven by distance travelled rather than elapsed time, so it
 * stops when you stop and does not keep swaying while you stand still reading
 * the map.
 */

export const EYE_HEIGHT = 0.55
export const WALK_SPEED = 2.6
const PITCH_LIMIT = 1.45

export interface PlayerState {
  x: number
  z: number
  yaw: number
  pitch: number
  bobPhase: number
  /** The walk's rise only: shots and globs read this. The camera adds a sprint's on top. */
  eyeOffset: number
  sprint: SprintState
  /** Cells still to be thrown by a blow, and the seconds left to travel them. */
  push: { x: number; z: number; time: number } | null
}

/** How long a blow takes to throw the player. */
const PUSH_SECONDS = 0.15

/** Throw the player (x, z) cells. Walls still stop them. */
export function pushPlayer(player: { push?: PlayerState['push'] }, x: number, z: number): void {
  player.push = { x, z, time: PUSH_SECONDS }
}

export function createPlayer(level: Level): PlayerState {
  return {
    x: level.playerStart.x,
    z: level.playerStart.z,
    yaw: level.playerStart.angle,
    pitch: 0,
    bobPhase: 0,
    eyeOffset: 0,
    sprint: createSprint(),
    push: null,
  }
}

export function updatePlayer(
  player: PlayerState,
  level: Level,
  input: PlayerInput,
  dt: number,
  /** Creatures the player cannot walk through. */
  blockers: Disc[] = [],
): void {
  const look = input.consumeLook()
  player.yaw += look.yaw
  // Just shy of straight up/down: at exactly +/-PI/2 the camera basis
  // degenerates and the view rolls.
  player.pitch = clamp(player.pitch + look.pitch, -PITCH_LIMIT, PITCH_LIMIT)

  const move = moveVector((a) => input.isDown(a))
  const sprinting = tickSprint(player.sprint, input.isDown('run'), move.x !== 0 || move.z !== 0, dt)
  const speed = WALK_SPEED * (sprinting ? RUN_MULTIPLIER : 1)

  const delta = movementDelta(player.yaw, move.x, move.z)
  const dx = delta.x * speed * dt
  const dz = delta.z * speed * dt

  const before = { x: player.x, z: player.z }
  const after = moveWithCollision(level, player.x, player.z, dx, dz, PLAYER_RADIUS)
  // Walls first, then creatures. Doing it the other way lets a slug press you
  // into a wall and then the wall pass resolves you back out through the slug.
  // The crates go in with the creatures: the slide off a creature takes one
  // axis of the step, and on a crate's round edge that can end inside it.
  const clear = slideAlongDiscs(before.x, before.z, after.x, after.z, PLAYER_RADIUS, [
    ...blockers,
    ...level.crates,
  ])
  player.x = clear.x
  player.z = clear.z

  const travelled = Math.hypot(player.x - before.x, player.z - before.z)
  // After the walk is measured, so being thrown does not swing the head bob.
  thrown(player, level, dt)
  if (travelled > 1e-5) {
    player.bobPhase += travelled * bobFrequency(player.sprint.stride)
    player.eyeOffset = Math.sin(player.bobPhase) * WALK_BOB_RISE
  } else {
    // Settle back to level rather than freezing mid-bob.
    player.eyeOffset += (0 - player.eyeOffset) * Math.min(1, dt * 8)
  }
}

function thrown(player: PlayerState, level: Level, dt: number): void {
  const push = player.push
  if (!push) return
  const share = Math.min(1, dt / push.time)
  const moved = moveWithCollision(
    level,
    player.x,
    player.z,
    push.x * share,
    push.z * share,
    PLAYER_RADIUS,
  )
  player.x = moved.x
  player.z = moved.z
  push.x *= 1 - share
  push.z *= 1 - share
  push.time -= dt
  // A sliver of a tick left over is float error, not another step.
  if (share === 1 || push.time < 1e-9) player.push = null
}

/**
 * Turn local movement intent into a world-space delta on the ground plane.
 *
 * The camera is `rotation.set(pitch, yaw, 0, 'YXZ')`, and a three.js camera
 * looks down its own -Z. So for a given yaw the basis is:
 *
 *   forward = (-sin(yaw), 0, -cos(yaw))
 *   right   = ( cos(yaw), 0, -sin(yaw))
 *
 * Both z terms are negative, and that is the whole subtlety. This originally
 * negated neither, which mirrors the movement about the x axis rather than
 * simply reversing it -- so W was not merely backwards, it was a different
 * wrong direction at every yaw, and the controls felt like they rotated
 * independently of the camera.
 *
 * Pitch is deliberately ignored: looking at the floor should not slow you
 * down or push you into it.
 *
 * movementDelta.test.ts checks this against three.js's own camera basis rather
 * than against a re-derivation of it, so the two cannot drift apart.
 */
export function movementDelta(yaw: number, moveX: number, moveZ: number): { x: number; z: number } {
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  return {
    x: moveX * cos - moveZ * sin,
    z: -moveX * sin - moveZ * cos,
  }
}
