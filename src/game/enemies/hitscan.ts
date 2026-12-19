/**
 * Ray-versus-enemy intersection.
 *
 * Enemies are treated as upright cylinders rather than boxes or spheres. A
 * sphere makes a tall creature impossible to hit in the legs and a short one
 * hittable above its head; a box needs an orientation nobody wants to maintain
 * for something that turns constantly. A cylinder is the shape a Doom-style
 * enemy actually behaves as, and it reduces to a 2D circle test plus a height
 * check.
 *
 * All pure, all in world units.
 */

export interface Cylinder {
  x: number
  z: number
  radius: number
  /** World Y of the base and top. */
  yMin: number
  yMax: number
}

/**
 * Distance along the ray to the cylinder, or null for a miss.
 *
 * Solves the 2D circle intersection in XZ, then checks the hit's height, and
 * the top and bottom faces for a ray that enters through one. The ray direction must be normalised -- callers already have one from
 * aimDirection, and normalising here would hide a caller that forgot.
 */
export function rayCylinder(
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  cyl: Cylinder,
  maxDistance: number,
): number | null {
  const ox = originX - cyl.x
  const oz = originZ - cyl.z

  // Quadratic in the XZ plane. `a` is zero for a perfectly vertical shot, and
  // dividing by it would produce NaN, so that case is handled separately.
  const a = dirX * dirX + dirZ * dirZ
  if (a < 1e-12) {
    // Straight up or down: inside the circle or nothing.
    if (ox * ox + oz * oz > cyl.radius * cyl.radius) return null
    if (dirY > 0) {
      const t = (cyl.yMin - originY) / dirY
      return t >= 0 && t <= maxDistance && originY + dirY * t <= cyl.yMax ? t : null
    }
    if (dirY < 0) {
      const t = (cyl.yMax - originY) / dirY
      return t >= 0 && t <= maxDistance && originY + dirY * t >= cyl.yMin ? t : null
    }
    return null
  }

  const b = 2 * (ox * dirX + oz * dirZ)
  const c = ox * ox + oz * oz - cyl.radius * cyl.radius
  const disc = b * b - 4 * a * c
  if (disc < 0) return null

  const root = Math.sqrt(disc)
  const near = (-b - root) / (2 * a)
  const far = (-b + root) / (2 * a)
  const onSide = (t: number) => {
    const y = originY + dirY * t
    return t >= 0 && t <= maxDistance && y >= cyl.yMin && y <= cyl.yMax
  }
  if (onSide(near)) return near

  // Looking down on something short and close, the ray clears the near side
  // and comes in through the top.
  if (dirY !== 0) {
    const face = ((dirY < 0 ? cyl.yMax : cyl.yMin) - originY) / dirY
    if (face >= near && face <= far && face >= 0 && face <= maxDistance) return face
  }

  // Otherwise only an origin inside the cylinder can meet it, on the way out:
  // an enemy pressed against the player, or the muzzle of brine inside one.
  if (onSide(far)) return far
  if (dirY === 0) return null
  const exit = ((dirY < 0 ? cyl.yMin : cyl.yMax) - originY) / dirY
  return exit >= near && exit <= far && exit >= 0 && exit <= maxDistance ? exit : null
}

export interface HitCandidate<T> {
  target: T
  cylinder: Cylinder
  /**
   * Helps the aim only where the heading runs through it, and never while a creature stands
   * anywhere along that heading: a brine drum, which must not pull down a shot meant for
   * something beyond it.
   */
  crossOnly?: boolean
  /**
   * A wall stands between the shooter and it. Read only against a `crossOnly`
   * target: what cannot be seen is not what a shot at a drum was meant for.
   */
  hidden?: () => boolean
}

/** How far above level an aim can be and still be brought down onto a drum, radians. */
const DRUM_PITCH = 0.15

/** Whether the line of the heading passes through a body that lies ahead of the origin. */
function crossed(dirX: number, dirZ: number, dx: number, dz: number, radius: number): boolean {
  const horizontal = Math.hypot(dirX, dirZ)
  if (horizontal < 1e-6 || dx * dirX + dz * dirZ <= 0) return false
  return Math.abs(dx * dirZ - dz * dirX) <= radius * horizontal
}

export interface NearestHit<T> {
  target: T
  distance: number
}

/**
 * Nearest candidate along the ray, ignoring anything past `wallDistance`.
 *
 * The wall check is what stops shots killing things through walls -- the most
 * obvious possible bug in a hitscan weapon, and one that is invisible until
 * someone notices they are clearing rooms they have not entered.
 */
export function nearestHit<T>(
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  candidates: Iterable<HitCandidate<T>>,
  wallDistance: number,
): NearestHit<T> | null {
  let best: NearestHit<T> | null = null
  for (const candidate of candidates) {
    const t = rayCylinder(
      originX,
      originY,
      originZ,
      dirX,
      dirY,
      dirZ,
      candidate.cylinder,
      wallDistance,
    )
    if (t === null) continue
    if (!best || t < best.distance) best = { target: candidate.target, distance: t }
  }
  return best
}

/** How far off the middle of a creature the aim can be and still be helped, radians. */
export const AUTOAIM_CONE = 0.25

/**
 * How far over the top of a creature in its way an aim can pass and still be
 * brought down onto it, radians. The cone alone cannot do this close up: the
 * middle of a Grub one cell off is 0.36 below a level aim. A level aim passes
 * 0.26 over a Grub pressed against the player at the top of a walking step,
 * and the rest is for a hand that is not quite level.
 */
const OVER = 0.3

/**
 * Whether an aim meets a body, or passes over its top by no more than `OVER`.
 *
 * Only a body the heading crosses counts. One beside the line would otherwise
 * pull down a shot meant for something behind it, and the shot would hit
 * neither. A shot that meets the floor short of the body is left alone too, or
 * a salt lick could not be thrown at your own feet.
 */
function inTheWay(
  dirX: number,
  dirY: number,
  dirZ: number,
  dx: number,
  dz: number,
  originY: number,
  { radius, yMin, yMax }: Cylinder,
): boolean {
  const horizontal = Math.hypot(dirX, dirZ)
  if (horizontal < 1e-6 || dx * dirX + dz * dirZ <= 0) return false
  if (Math.abs(dx * dirZ - dz * dirX) > radius * horizontal) return false

  const flat = Math.hypot(dx, dz)
  const near = Math.max(0, flat - radius)
  const top = yMax - originY
  // From above its top, the highest part of a body in view is the far rim.
  const highest = Math.atan2(top, top < 0 ? flat + radius : near)
  const lowest = Math.atan2(yMin - originY, near)
  const pitch = Math.atan2(dirY, horizontal)
  return pitch >= lowest && pitch <= highest + OVER
}

/**
 * The nearest creature inside the aim cone or in the way of the aim, as its flat
 * distance and the height of its middle above the origin. With none, the nearest
 * `crossOnly` target the heading crosses, unless it crosses a creature too.
 * A creature that is `hidden` gives way to such a target. Otherwise null.
 */
export function aimTarget<T>(
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  candidates: Iterable<HitCandidate<T>>,
  maxDistance: number,
  cone: number,
): { flat: number; rise: number } | null {
  let best: { flat: number; rise: number } | null = null
  let drum: { flat: number; rise: number } | null = null
  let bestHidden: (() => boolean) | undefined
  /** A creature in sight on the heading, at whatever height: the shot is its, not a drum's. */
  let creatureAhead = false

  for (const { cylinder, crossOnly, hidden } of candidates) {
    const dx = cylinder.x - originX
    const dz = cylinder.z - originZ
    const midY = (cylinder.yMin + cylinder.yMax) / 2
    const dy = midY - originY

    const flat = Math.hypot(dx, dz)
    const full = Math.hypot(dx, dy, dz)
    if (flat < 1e-6 || full < 1e-6 || flat > maxDistance) continue

    if (crossOnly) {
      if (!crossed(dirX, dirZ, dx, dz, cylinder.radius)) continue
      // Aimed into the floor short of it or up at the ceiling, a shot is left as it was.
      const pitch = Math.atan2(dirY, Math.hypot(dirX, dirZ))
      const lowest = Math.atan2(cylinder.yMin - originY, Math.max(0, flat - cylinder.radius))
      if (pitch < lowest || pitch > DRUM_PITCH) continue
      if (!drum || flat < drum.flat) drum = { flat, rise: dy }
      continue
    }
    if (crossed(dirX, dirZ, dx, dz, cylinder.radius) && !hidden?.()) creatureAhead = true

    // Angle between the player's aim and the direction to this target.
    const dot = (dirX * dx + dirY * dy + dirZ * dz) / full
    if (dot < Math.cos(cone) && !inTheWay(dirX, dirY, dirZ, dx, dz, originY, cylinder)) continue

    if (!best || flat < best.flat) {
      best = { flat, rise: dy }
      bestHidden = hidden
    }
  }

  if (drum && !creatureAhead && (!best || bestHidden?.())) return drum
  return best
}

/**
 * Doom-style vertical aim assist.
 *
 * A Grub tops out at 1.4 world units and the player's eye sits at 2.2, so a
 * perfectly level shot sails over its head. Doom solved this by not letting the
 * player look up or down at all and auto-aiming everything. With free look the
 * equivalent is to keep the player's HORIZONTAL aim exactly as given -- so
 * shotgun spread and mouse precision still mean something -- and let only the
 * vertical component snap onto a target.
 *
 * The cone is a full 3D angle, not just horizontal, so deliberately aiming at
 * the ceiling does not still hit the slug by your feet. Close up that slug is
 * below the cone of a level shot, so one in the way of the shot is also helped
 * while the shot passes near its top (`inTheWay`). For any of these the assist
 * is total; otherwise the player's aim is untouched.
 */
export function verticalAutoAim<T>(
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  candidates: Iterable<HitCandidate<T>>,
  maxDistance: number,
  cone: number,
): { x: number; y: number; z: number } {
  const horizontal = Math.hypot(dirX, dirZ)
  if (horizontal < 1e-6) return { x: dirX, y: dirY, z: dirZ }

  const target = aimTarget(
    originX,
    originY,
    originZ,
    dirX,
    dirY,
    dirZ,
    candidates,
    maxDistance,
    cone,
  )
  if (!target) return { x: dirX, y: dirY, z: dirZ }
  const bestSlope = target.rise / target.flat

  // Same horizontal heading, corrected elevation, renormalised.
  const hx = dirX / horizontal
  const hz = dirZ / horizontal
  const length = Math.hypot(1, bestSlope)
  return { x: hx / length, y: bestSlope / length, z: hz / length }
}
