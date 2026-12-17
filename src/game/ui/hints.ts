import type { Arsenal } from '../weapons/arsenal.ts'
import { weaponOf } from '../weapons/arsenal.ts'
import { reached } from '../weapons/melee.ts'
import type { Enemy } from '../enemies/enemy.ts'
import type { Level } from '../world/level.ts'
import type { Notice } from './message.ts'

/**
 * A key, said once, at the moment it first matters.
 *
 * Held in memory for the page's visit and never saved: someone who reloads is
 * told again, which is the right amount of nagging for a game with no manual.
 */

export type HintId = 'saw' | 'dry'

/** Both ride the prompt line under the crosshair; a real prompt there always wins. */
export const HINTS: Record<HintId, Notice> = {
  saw: { text: 'SALT SAW', kind: 'use', key: 'F' },
  dry: { text: '1 TO 5 OR WHEEL', kind: 'pickup' },
}

/** Seconds a hint stays up: long enough to read mid-fight, then gone. */
export const HINT_TIME = 3

export interface Hints {
  seen: Set<HintId>
  active: { id: HintId; left: number } | null
}

export const createHints = (): Hints => ({ seen: new Set(), active: null })

/**
 * Ask to show a hint. Refused, and NOT counted as seen, while another is up, so
 * it gets its turn later. Returns whether it started.
 */
export function offer(hints: Hints, id: HintId): boolean {
  if (hints.seen.has(id) || hints.active) return false
  hints.seen.add(id)
  hints.active = { id, left: HINT_TIME }
  return true
}

export function tickHints(hints: Hints, dt: number): void {
  if (!hints.active) return
  hints.active.left -= dt
  if (hints.active.left <= 0) hints.active = null
}

/** Put the hint away without spending the next one, for a new level or run. */
export function dismiss(hints: Hints): void {
  hints.active = null
}

export const hintNow = (hints: Hints): Notice =>
  hints.active ? HINTS[hints.active.id] : { text: '', kind: 'pickup' }

/** A gun is in hand and something the saw would bite is within its reach. */
export function sawWouldReach(
  level: Level,
  from: { x: number; z: number; yaw: number },
  enemies: Enemy[],
  arsenal: Arsenal,
): boolean {
  if (weaponOf(arsenal, arsenal.current).melee) return false
  const melee = weaponOf(arsenal, 'saltsaw').melee
  return melee !== null && reached(level, from, enemies, melee).length > 0
}
