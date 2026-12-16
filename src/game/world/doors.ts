import { raycast } from '../engine/collision.ts'
import { aimDirection } from '../player/aim.ts'
import { cellAt, type Cell, type Level } from './level.ts'

/**
 * Doors and secret walls: what is shut, what is rising, and what a keycard
 * opens.
 *
 * Pure apart from two writes: a `Door`'s own phase, and `cell.open` on the
 * level. This module is the ONLY place permitted to write `cell.open` --
 * `isSolid` reads it, and everything that collides, raycasts or checks line of
 * sight goes through `isSolid`, so one write here reaches all of them.
 */

export type DoorPhase = 'closed' | 'opening' | 'open' | 'closing'

export interface Door {
  x: number
  z: number
  /** null for an unkeyed door. Secrets are always null. */
  key: string | null
  /** Counts toward the level's secret tally when opened. */
  secret: boolean
  /** The way out, which only `unseal` opens. */
  seal: boolean
  /** Texture key for the leaf: 'door', 'seal', or the secret's own wall texture. */
  texture: string
  phase: DoorPhase
  /** 0 shut, 1 fully risen. */
  openness: number
  /**
   * A room holds it shut until the room is cleared. Only `dropGate` and
   * `liftGate` write it, and no hand opens a door that has one.
   */
  gate: boolean
  /** It stood open when the gate came down, so it goes back up with it. */
  raise: boolean
  /** How far down the bars of a hallway's gate are, 0 up to 1. Only a doorway with a hallway moves it. */
  bars: number
}

/** Seconds for the bars of a hallway to fall. */
export const GATE_TIME = 0.25

/** Seconds for a leaf to travel its full height. */
export const OPEN_TIME = 1.1

/**
 * How far a leaf must have risen before you can walk under it.
 *
 * Below 1 on purpose: waiting for the animation to finish means bouncing off a
 * door that has visibly opened, which reads as the door being broken rather
 * than as you being early. Above a half, so you are never walking through a
 * leaf that still fills most of the doorway.
 */
export const PASSABLE_AT = 0.55

/**
 * How far the use key reaches, in grid units from the player's centre.
 *
 * The player's radius is 0.28, so pressed flush against a door the centre is
 * a shade over 0.28 away; standing at the far edge of the adjacent cell it is
 * 1.0. This covers the whole neighbouring cell with slack and never reaches
 * into the one beyond it.
 */
export const USE_RANGE = 1.25

/** Doors open and stay open. See the note on `tickDoors`. */
export function buildDoors(level: Level): Door[] {
  const doors: Door[] = []
  for (const cell of level.cells) {
    if (cell.door) {
      doors.push({
        x: cell.x,
        z: cell.z,
        key: cell.door.key,
        secret: false,
        seal: Boolean(cell.door.seal),
        texture: cell.door.seal ? 'seal' : 'door',
        phase: 'closed',
        openness: 0,
        gate: false,
        raise: false,
        bars: 0,
      })
    } else if (cell.secretWall) {
      // The secret keeps the texture of the wall it is hiding among: the leaf
      // is painted from it, with only a faint tell added.
      doors.push({
        x: cell.x,
        z: cell.z,
        key: null,
        secret: true,
        seal: false,
        texture: cell.secretWall,
        phase: 'closed',
        openness: 0,
        gate: false,
        raise: false,
        bars: 0,
      })
    }
  }
  return doors
}

export function doorAt(doors: Door[], x: number, z: number): Door | undefined {
  return doors.find((d) => d.x === x && d.z === z)
}

export type UseOutcome = 'opened' | 'locked' | 'sealed' | 'gated' | 'already' | 'none'

export interface UseResult {
  outcome: UseOutcome
  door?: Door
}

/**
 * What pressing use at (x, z) would do, without doing it.
 *
 * Split out so the on-screen prompt and the use key cannot disagree about
 * whether a door will open. Asking the same function is the only way to be
 * sure the hint is telling the truth.
 *
 * `locked` and `none` are deliberately different answers: one deserves a thud
 * and a message naming the key, the other deserves silence. A wall that grunts
 * at you every time you press the use key is worse than one that does nothing.
 */
export function peekUse(doors: Door[], x: number, z: number, keys: ReadonlySet<string>): UseResult {
  const door = doorAt(doors, x, z)
  if (!door) return { outcome: 'none' }
  if (door.gate) return { outcome: 'gated', door }
  if (door.phase !== 'closed') return { outcome: 'already', door }
  if (door.seal) return { outcome: 'sealed', door }
  if (door.key !== null && !keys.has(door.key)) return { outcome: 'locked', door }
  return { outcome: 'opened', door }
}

/** Open whatever is at (x, z), if `peekUse` says it can be opened. */
export function tryOpen(doors: Door[], x: number, z: number, keys: ReadonlySet<string>): UseResult {
  const result = peekUse(doors, x, z, keys)
  if (result.outcome === 'opened' && result.door) result.door.phase = 'opening'
  return result
}

/** The objective is met: start the way out rising. True only on the call that does. */
export function unseal(doors: Door[]): boolean {
  const shut = doors.filter((d) => d.seal && d.phase === 'closed')
  for (const door of shut) door.phase = 'opening'
  return shut.length > 0
}

/**
 * Hold a door shut until `liftGate`. Only a room's gates close: a door the
 * player opens stays open. `closing` is the other way round from `opening`
 * and the leaf comes down at the same speed.
 */
export function dropGate(door: Door): void {
  if (door.gate) return
  door.gate = true
  door.raise = door.phase !== 'closed'
  if (door.phase === 'opening' || door.phase === 'open') door.phase = 'closing'
}

/** Let go of a gate and raise it, so the way is open to whoever cleared the room. */
export function liftGate(door: Door): void {
  if (!door.gate) return
  door.gate = false
  if (door.raise && !door.seal) door.phase = door.openness >= 1 ? 'open' : 'opening'
}

/**
 * Advance every moving leaf and publish passability onto the level's cells.
 *
 * A closing leaf stops where it is while `blocked` says something stands in
 * its doorway, so a gate never comes down on a body. `blocked` is read for
 * every closing door on every tick, not only when the gate is dropped: a
 * creature can walk into a doorway while the leaf is half down.
 */
export function tickDoors(
  doors: Door[],
  level: Level,
  dt: number,
  blocked?: (door: Door) => boolean,
): void {
  for (const door of doors) {
    const hall = cellAt(level, door.x, door.z)?.hall
    if (hall) {
      door.bars = door.gate
        ? Math.min(1, door.bars + dt / GATE_TIME)
        : Math.max(0, door.bars - dt / OPEN_TIME)
      // The bars rise slowly; the leaf waits for the bars behind the player to be down.
      if (door.phase === 'opening' && !(door.gate && door.bars < 1)) {
        door.openness = Math.min(1, door.openness + dt / OPEN_TIME)
        if (door.openness >= 1) door.phase = 'open'
      }
      publish(level, door)
      continue
    }
    if (door.phase === 'opening') {
      door.openness = Math.min(1, door.openness + dt / OPEN_TIME)
      if (door.openness >= 1) door.phase = 'open'
    } else if (door.phase === 'closing' && !blocked?.(door)) {
      door.openness = Math.max(0, door.openness - dt / OPEN_TIME)
      if (door.openness <= 0) door.phase = 'closed'
    }
    publish(level, door)
  }
}

/** Shut everything and clear every `cell.open`, for a restart. */
export function resetDoors(doors: Door[], level: Level): void {
  for (const door of doors) {
    door.phase = 'closed'
    door.openness = 0
    door.gate = false
    door.raise = false
    door.bars = 0
    publish(level, door)
  }
}

function publish(level: Level, door: Door): void {
  const cell: Cell | undefined = cellAt(level, door.x, door.z)
  if (!cell) return
  cell.open = door.openness >= PASSABLE_AT
  if (!cell.hall) return
  cell.leafShut = !cell.open
  cell.gateShut = door.gate || door.bars > 1 - PASSABLE_AT
}

/**
 * Which cell the player is using, or null.
 *
 * The existing DDA rather than a check of the four neighbours: it handles
 * diagonal approaches and corners for free, and it refuses to open a door
 * through the wall in front of it because it stops at the first solid cell.
 *
 * Pitch is deliberately ignored, exactly as `movementDelta` ignores it --
 * looking at the floor must not stop you opening a door. `aimDirection(yaw, 0)`
 * is the horizontal facing vector and is the single source of the convention;
 * re-deriving `(-sin, -cos)` here is how the two drift apart.
 *
 * An already-open door is transparent to `isSolid`, so the ray passes straight
 * through it to whatever is behind -- which is why using an open door does
 * nothing rather than shutting it.
 */
export function useTarget(
  level: Level,
  x: number,
  z: number,
  yaw: number,
): { x: number; z: number } | null {
  const dir = aimDirection(yaw, 0)
  const hit = raycast(level, x, z, dir.x, dir.z, USE_RANGE)
  if (!hit) return null
  return { x: hit.cellX, z: hit.cellZ }
}

/**
 * What to tell the player about the thing they are standing in front of.
 *
 * `none` covers three different situations that all deserve the same silence:
 * there is nothing in reach, it is an ordinary wall, or it is a door already
 * open.
 *
 * A closed SECRET also returns `none`, and that is the whole point of it. A
 * prompt would turn every secret in the game into a signpost -- the reward for
 * finding one is finding it, and a wall that announces itself has already been
 * found for you. Secrets are meant to be discovered by pressing use on
 * ordinary-looking walls, which costs nothing and is exactly how Doom taught
 * people to look for them.
 */
export type UseHint =
  | { kind: 'none' }
  | { kind: 'open' }
  | { kind: 'sealed' }
  | { kind: 'gated' }
  | { kind: 'locked'; key: string }

export function useHint(
  level: Level,
  doors: Door[],
  x: number,
  z: number,
  yaw: number,
  keys: ReadonlySet<string>,
): UseHint {
  const target = useTarget(level, x, z, yaw)
  if (!target) return { kind: 'none' }

  const result = peekUse(doors, target.x, target.z, keys)
  if (result.door?.secret) return { kind: 'none' }
  if (result.outcome === 'gated') return { kind: 'gated' }

  if (result.outcome === 'opened') return { kind: 'open' }
  if (result.outcome === 'sealed') return { kind: 'sealed' }
  if (result.outcome === 'locked' && result.door?.key) {
    return { kind: 'locked', key: result.door.key }
  }
  return { kind: 'none' }
}
