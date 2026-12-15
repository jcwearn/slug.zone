import { HUD_HEIGHT } from '../ui/hud.ts'
import { CAMERA_FOV, RT_HEIGHT } from '../engine/renderer.ts'

/**
 * How far below the eye a point `d` ahead can be and still show above the
 * status bar, per unit of `d`: the bar covers the bottom HUD_HEIGHT of the
 * picture's RT_HEIGHT rows.
 */
export const VIEW_BELOW_EYE =
  Math.tan((CAMERA_FOV / 2) * (Math.PI / 180)) * (1 - HUD_HEIGHT / (RT_HEIGHT / 2))

/** Where a bite's chips and gore start, and how far that is from the eye. */
export interface CutPoint {
  x: number
  y: number
  z: number
  gap: number
  /** How far the start is below the eye. */
  rise: number
}

/**
 * The start of a bite's spray: on the line from the player to the creature, at
 * the top of its body, or the eye if that is lower. At the near edge that is behind the status bar when the
 * creature is close, so it moves back over the body until it shows, and no
 * further than the middle. Coordinates are world units; `scale` is the cell size.
 */
export function cutPoint(
  player: { x: number; z: number },
  enemy: { x: number; z: number; def: { radius: number } },
  scale: number,
  eyeY: number,
  topY: number,
): CutPoint {
  const y = Math.min(topY * 0.95, eyeY)
  const dx = (enemy.x - player.x) * scale
  const dz = (enemy.z - player.z) * scale
  const middle = Math.hypot(dx, dz) || 1e-6
  const edge = Math.max(0, middle - enemy.def.radius * scale)
  const shows = ((eyeY - y) / VIEW_BELOW_EYE) * 1.05
  const gap = Math.min(Math.max(edge, shows), middle)
  return {
    x: player.x * scale + (dx / middle) * gap,
    y,
    z: player.z * scale + (dz / middle) * gap,
    gap,
    rise: eyeY - y,
  }
}
