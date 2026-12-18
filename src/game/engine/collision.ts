import { cellAt, isSolid, type Cell, type Level } from '../world/level.ts'

/**
 * Circle-vs-grid collision in cell space, plus a DDA raycast.
 *
 * Everything here is pure and takes the level as an argument, so the awkward
 * cases -- corners, thresholds, grazing a wall at a shallow angle -- are unit
 * tests rather than something you find by walking into scenery.
 *
 * Positions are in GRID units, not world units: cell (3,4) spans x 3..4. The
 * renderer multiplies by cellSize. Keeping collision in cell space means the
 * maths never has to divide by it, and an off-by-one in the scale cannot make
 * a body fall through the floor.
 */

export const PLAYER_RADIUS = 0.28

/** How deep the door and the bars of a hallway are, in cells: an eighth of the square, and a little less. */
export const LEAF = 0.125
export const GATE = 0.08

type Box = readonly [number, number, number, number]
/** The thin solid parts of a hallway cell, as x0,z0,x1,z1 within the cell: the door at its far end, the bars at its near. */
export function strips(cell: Cell): Box[] {
  const out: Box[] = []
  const { dx, dz } = cell.hall!
  const at = (forward: number, deep: number): Box =>
    dx !== 0
      ? forward > 0
        ? [1 - deep, 0, 1, 1]
        : [0, 0, deep, 1]
      : forward > 0
        ? [0, 1 - deep, 1, 1]
        : [0, 0, 1, deep]
  if (cell.leafShut) out.push(at(dx + dz, LEAF))
  if (cell.gateShut) out.push(at(-(dx + dz), GATE))
  return out
}
const hallAt = (level: Level, x: number, z: number): Cell | null => {
  const cell = cellAt(level, x, z)
  return cell?.hall ? cell : null
}
/** Whether a point is inside something solid, a hallway's door and bars included. */
export function solidAt(level: Level, x: number, z: number): boolean {
  const cx = Math.floor(x)
  const cz = Math.floor(z)
  const hall = hallAt(level, cx, cz)
  if (!hall) return isSolid(level, cx, cz)
  return strips(hall).some(
    ([x0, z0, x1, z1]) => x - cx >= x0 && x - cx <= x1 && z - cz >= z0 && z - cz <= z1,
  )
}

/** Keeps a resting body a hair off the surface it stopped against. */
const EPSILON = 1e-6

/** Crates to pass through: the player's, since crates stop only creatures. */
export const NO_CRATES: readonly Disc[] = []

/**
 * Resolve movement one axis at a time.
 *
 * Axis separation is what produces wall-sliding: run diagonally into a wall
 * and the blocked axis is cancelled while the other survives, so you slide
 * along instead of stopping dead. Resolving both together would need the
 * contact normal and would stick on corners.
 *
 * Then the level's crates, which are round: see `offCrates`. An axis a crate
 * shortened reports a hit as a wall would, so a charge that runs into one ends
 * there and a body thrown into one is slammed.
 */
export function moveWithCollision(
  level: Level,
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius = PLAYER_RADIUS,
  crates: readonly Disc[] = level.crates,
): { x: number; z: number; hitX: boolean; hitZ: boolean } {
  const afterX = sweepAxis(level, x, z, dx, radius, 'x')
  const afterZ = sweepAxis(level, afterX.value, z, dz, radius, 'z')

  let nx = afterX.value
  let nz = afterZ.value

  // Belt and braces for the diagonal corner case: each axis is exact on its
  // own, but a body can clear both faces and still clip the corner point
  // between them.
  if (!circleFits(level, nx, nz, radius, NO_CRATES)) {
    if (circleFits(level, nx, z, radius, NO_CRATES)) nz = z
    else if (circleFits(level, x, nz, radius, NO_CRATES)) nx = x
    else {
      nx = x
      nz = z
    }
  }

  const clear = offCrates(level, x, z, nx, nz, radius, crates)
  return {
    x: clear.x,
    z: clear.z,
    hitX: afterX.blocked || Math.abs(clear.x - nx) > EPSILON,
    hitZ: afterZ.blocked || Math.abs(clear.z - nz) > EPSILON,
  }
}

/**
 * Where a body that walls let move from (fromX, fromZ) to (toX, toZ) ends up
 * against the crates. One that would end inside a crate is put on its edge,
 * out along the line from the crate's middle: what of the step went round the
 * crate is kept, so a body walking into one at a slant slides round it, and
 * only one walking at its middle stops dead. A body that already stood inside
 * one, put there by something that does not ask, comes out the same way. If
 * that edge is in a wall or another crate, the body stays where it was.
 */
function offCrates(
  level: Level,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  radius: number,
  crates: readonly Disc[],
): { x: number; z: number } {
  let x = toX
  let z = toZ
  let moved = false
  for (const crate of crates) {
    const reach = radius + crate.radius
    let dx = x - crate.x
    let dz = z - crate.z
    let distance = Math.hypot(dx, dz)
    if (distance >= reach) continue
    if (distance < 1e-9) {
      // Onto its very middle: out the way it came in.
      dx = fromX - crate.x
      dz = fromZ - crate.z
      distance = Math.hypot(dx, dz)
      if (distance < 1e-9) [dx, dz, distance] = [1, 0, 1]
    }
    x = crate.x + (dx / distance) * (reach + EPSILON)
    z = crate.z + (dz / distance) * (reach + EPSILON)
    moved = true
  }
  if (moved && !circleFits(level, x, z, radius, crates)) return { x: fromX, z: fromZ }
  return { x, z }
}

/**
 * Move along one axis and stop flush against the first blocking cell.
 *
 * Scans cell by cell from where the body is to where it wants to be, rather
 * than snapping to the boundary of the destination cell. Snapping to the
 * destination is wrong for any step longer than one cell: it lands past
 * intervening geometry, fails its own fit check, and the whole move gets
 * reverted -- so a fast body stops dead in open floor instead of sliding.
 *
 * Because it scans every cell crossed, it also cannot tunnel.
 */
function sweepAxis(
  level: Level,
  x: number,
  z: number,
  delta: number,
  radius: number,
  axis: 'x' | 'z',
): { value: number; blocked: boolean } {
  const position = axis === 'x' ? x : z
  if (delta === 0) return { value: position, blocked: false }

  const target = position + delta
  const other = axis === 'x' ? z : x
  // Cells the body spans on the perpendicular axis.
  const perpMin = Math.floor(other - radius)
  const perpMax = Math.floor(other + radius)

  const solidAtCell = (along: number, perp: number) =>
    axis === 'x' ? isSolid(level, along, perp) : isSolid(level, perp, along)

  const forward = delta > 0
  const leadingEdge = forward ? position + radius : position - radius
  const targetEdge = forward ? target + radius : target - radius

  const from = Math.floor(leadingEdge)
  const to = Math.floor(targetEdge)
  const step = forward ? 1 : -1

  for (let cell = from; forward ? cell <= to : cell >= to; cell += step) {
    let blocked = false
    // The nearest thin face in this cell, as how far into it along the axis.
    let thin = Infinity
    for (let perp = perpMin; perp <= perpMax; perp++) {
      const hall = axis === 'x' ? hallAt(level, cell, perp) : hallAt(level, perp, cell)
      if (hall) {
        for (const b of strips(hall)) {
          const [lo, hi, plo, phi] =
            axis === 'x' ? [b[0], b[2], b[1], b[3]] : [b[1], b[3], b[0], b[2]]
          if (other + radius <= perp + plo || other - radius >= perp + phi) continue
          const face = forward ? cell + lo : cell + hi
          // Behind the body's middle, or not reached by this step.
          if (forward ? face < position : face > position) continue
          if (forward ? face >= targetEdge : face <= targetEdge) continue
          thin = Math.min(thin, forward ? face - cell : cell + 1 - face)
        }
        continue
      }
      if (solidAtCell(cell, perp)) {
        blocked = true
        break
      }
    }
    if (!blocked && thin < Infinity) {
      const at = forward ? cell + thin - radius - EPSILON : cell + 1 - thin + radius + EPSILON
      return { value: forward ? Math.max(at, position) : Math.min(at, position), blocked: true }
    }
    if (!blocked) continue

    // Rest against the face of this cell. EPSILON keeps the body a hair off
    // the surface so the next frame's fit check does not see a touch as an
    // overlap.
    const face = forward ? cell - radius - EPSILON : cell + 1 + radius + EPSILON
    // Guard the already-overlapping case: if the face is behind where the body
    // already is, hold position rather than teleporting it backwards through
    // the wall it is stuck in.
    const clamped = forward ? Math.max(face, position) : Math.min(face, position)
    return { value: clamped, blocked: true }
  }

  return { value: target, blocked: false }
}

/**
 * Whether a circle at (x,z) overlaps any solid cell, or any of `crates`.
 *
 * Tests the cells the bounding box touches rather than just the centre cell:
 * a radius-0.28 circle straddles a cell boundary most of the time, and
 * checking only the centre lets a body's edge sink into a wall.
 */
export function circleFits(
  level: Level,
  x: number,
  z: number,
  radius = PLAYER_RADIUS,
  crates: readonly Disc[] = level.crates,
): boolean {
  if (overlapsDisc(x, z, radius, crates)) return false
  const minX = Math.floor(x - radius)
  const maxX = Math.floor(x + radius)
  const minZ = Math.floor(z - radius)
  const maxZ = Math.floor(z + radius)

  for (let cz = minZ; cz <= maxZ; cz++) {
    for (let cx = minX; cx <= maxX; cx++) {
      const hall = hallAt(level, cx, cz)
      if (hall) {
        for (const [x0, z0, x1, z1] of strips(hall)) {
          const px = x - Math.min(Math.max(x, cx + x0), cx + x1)
          const pz = z - Math.min(Math.max(z, cz + z0), cz + z1)
          if (px * px + pz * pz < radius * radius) return false
        }
        continue
      }
      if (!isSolid(level, cx, cz)) continue
      // Closest point on the cell's AABB to the circle centre.
      const closestX = Math.min(Math.max(x, cx), cx + 1)
      const closestZ = Math.min(Math.max(z, cz), cz + 1)
      const ddx = x - closestX
      const ddz = z - closestZ
      if (ddx * ddx + ddz * ddz < radius * radius) return false
    }
  }
  return true
}

export interface RayHit {
  /** Distance travelled, in grid units. */
  distance: number
  /** The solid cell that was hit. */
  cellX: number
  cellZ: number
  /** Face normal of the hit, one axis +/-1 and the other 0. */
  normalX: number
  normalZ: number
}

/**
 * Amanatides-Woo DDA. Steps cell boundary to cell boundary rather than
 * sampling along the ray, so it cannot miss a thin wall or step past a corner
 * -- both of which fixed-step sampling does, and both of which show up as
 * shots passing through geometry.
 *
 * Returns null if nothing solid is hit within maxDistance.
 */
export function raycast(
  level: Level,
  originX: number,
  originZ: number,
  dirX: number,
  dirZ: number,
  maxDistance = 64,
): RayHit | null {
  const length = Math.hypot(dirX, dirZ)
  if (length === 0) return null
  const rdx = dirX / length
  const rdz = dirZ / length

  let cellX = Math.floor(originX)
  let cellZ = Math.floor(originZ)

  /** Where the ray meets a thin leaf or gate in this cell, between two distances along it. */
  const thinHit = (cell: Cell, from: number, to: number): RayHit | null => {
    let best: RayHit | null = null
    for (const [x0, z0, x1, z1] of strips(cell)) {
      const inX =
        rdx === 0
          ? [-Infinity, Infinity]
          : [(cell.x + x0 - originX) / rdx, (cell.x + x1 - originX) / rdx]
      const inZ =
        rdz === 0
          ? [-Infinity, Infinity]
          : [(cell.z + z0 - originZ) / rdz, (cell.z + z1 - originZ) / rdz]
      if (rdx === 0 && (originX < cell.x + x0 || originX > cell.x + x1)) continue
      if (rdz === 0 && (originZ < cell.z + z0 || originZ > cell.z + z1)) continue
      const nearX = Math.min(inX[0], inX[1])
      const nearZ = Math.min(inZ[0], inZ[1])
      const enter = Math.max(nearX, nearZ, from)
      const leave = Math.min(Math.max(inX[0], inX[1]), Math.max(inZ[0], inZ[1]), to)
      if (enter > leave || leave < 0) continue
      if (best && best.distance <= enter) continue
      const onX = nearX >= nearZ
      best = {
        distance: Math.max(0, enter),
        cellX: cell.x,
        cellZ: cell.z,
        normalX: onX ? -Math.sign(rdx) : 0,
        normalZ: onX ? 0 : -Math.sign(rdz),
      }
    }
    return best
  }

  const startHall = hallAt(level, cellX, cellZ)
  if (!startHall && isSolid(level, cellX, cellZ)) {
    return { distance: 0, cellX, cellZ, normalX: 0, normalZ: 0 }
  }

  const stepX = rdx > 0 ? 1 : -1
  const stepZ = rdz > 0 ? 1 : -1

  // Guard the axis-aligned case: 1/0 is Infinity, which compares correctly in
  // the loop below, but 0/0 would be NaN and every comparison would be false.
  const deltaX = rdx === 0 ? Infinity : Math.abs(1 / rdx)
  const deltaZ = rdz === 0 ? Infinity : Math.abs(1 / rdz)

  let sideX = rdx === 0 ? Infinity : (rdx > 0 ? cellX + 1 - originX : originX - cellX) * deltaX
  let sideZ = rdz === 0 ? Infinity : (rdz > 0 ? cellZ + 1 - originZ : originZ - cellZ) * deltaZ

  let normalX = 0
  let normalZ = 0
  let distance = 0
  if (startHall) {
    const hit = thinHit(startHall, 0, Math.min(sideX, sideZ))
    if (hit) return hit.distance > maxDistance ? null : hit
  }

  while (distance <= maxDistance) {
    if (sideX < sideZ) {
      distance = sideX
      sideX += deltaX
      cellX += stepX
      normalX = -stepX
      normalZ = 0
    } else {
      distance = sideZ
      sideZ += deltaZ
      cellZ += stepZ
      normalX = 0
      normalZ = -stepZ
    }

    if (distance > maxDistance) return null
    const hall = hallAt(level, cellX, cellZ)
    if (hall) {
      const hit = thinHit(hall, distance, Math.min(sideX, sideZ))
      if (hit) return hit.distance > maxDistance ? null : hit
      continue
    }
    if (isSolid(level, cellX, cellZ)) {
      return { distance, cellX, cellZ, normalX, normalZ }
    }
  }

  return null
}

/** Line of sight between two points, used for enemy awareness. */
export function hasLineOfSight(
  level: Level,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): boolean {
  const dx = bx - ax
  const dz = bz - az
  const distance = Math.hypot(dx, dz)
  if (distance === 0) return true
  const hit = raycast(level, ax, az, dx, dz, distance)
  return hit === null
}

/** Clearance left between bodies after a push, so they end up properly apart. */
const SEPARATION_MARGIN = 1e-3

/** A circular obstacle in the horizontal plane: a creature, the player, or a crate. */
export interface Disc {
  x: number
  z: number
  radius: number
}

/** Whether a circle at (x,z) overlaps any of the discs. */
export function overlapsDisc(x: number, z: number, radius: number, discs: Iterable<Disc>): boolean {
  for (const disc of discs) {
    const dx = x - disc.x
    const dz = z - disc.z
    const reach = radius + disc.radius
    if (dx * dx + dz * dz < reach * reach) return true
  }
  return false
}

/**
 * Move from `from` to `to`, blocked by discs, sliding along them.
 *
 * Blocking rather than pushing, and it matters which. Two bodies that each
 * shove the other apart end up separated by twice the overlap every frame, so
 * brushing against a slug flings you off it. Blocking just stops you, and the
 * axis-at-a-time fallback is what turns "stopped" into "slid around", exactly
 * as the wall collision does.
 *
 * Order matters on the diagonal: the axis carrying more of the movement is
 * tried first, so a glancing approach keeps the component that was doing the
 * work.
 */
export function slideAlongDiscs(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  radius: number,
  discs: Iterable<Disc>,
): { x: number; z: number; blocked: boolean } {
  const list = [...discs]
  if (list.length === 0) return { x: toX, z: toZ, blocked: false }

  if (!overlapsDisc(toX, toZ, radius, list)) return { x: toX, z: toZ, blocked: false }

  // Already inside something before moving -- an enemy walked onto us, or one
  // spawned here. Refusing to move would trap the player inside a slug, so let
  // the move through and let the enemy's own push-out resolve it.
  if (overlapsDisc(fromX, fromZ, radius, list)) {
    return { x: toX, z: toZ, blocked: false }
  }

  const preferX = Math.abs(toX - fromX) >= Math.abs(toZ - fromZ)
  const first = preferX ? { x: toX, z: fromZ } : { x: fromX, z: toZ }
  const second = preferX ? { x: fromX, z: toZ } : { x: toX, z: fromZ }

  if (!overlapsDisc(first.x, first.z, radius, list)) {
    return { x: first.x, z: first.z, blocked: true }
  }
  if (!overlapsDisc(second.x, second.z, radius, list)) {
    return { x: second.x, z: second.z, blocked: true }
  }
  return { x: fromX, z: fromZ, blocked: true }
}

/**
 * Push a circle out of the discs it overlaps, without leaving the level.
 *
 * Used for the enemy side, where a slug that has ended up on top of the player
 * -- because the player walked backwards into it, or it spawned there -- has to
 * be moved out rather than merely stopped.
 */
export function pushOutOfDiscs(
  level: Level,
  x: number,
  z: number,
  radius: number,
  discs: Iterable<Disc>,
): { x: number; z: number } {
  let px = x
  let pz = z

  for (const disc of discs) {
    const dx = px - disc.x
    const dz = pz - disc.z
    const distance = Math.hypot(dx, dz)
    const reach = radius + disc.radius
    if (distance >= reach) continue

    // Direction and magnitude computed separately, deliberately. Folding the
    // coincident fallback into `distance` and then deriving the push from it
    // makes the push NEGATIVE -- reach minus the substituted distance -- so
    // two bodies in exactly the same spot pull together instead of apart.
    let nx: number
    let nz: number
    if (distance < 1e-6) {
      // The direction has to come from somewhere deterministic, or the same
      // situation resolves differently on every run.
      const angle = (disc.x * 12.9898 + disc.z * 78.233) % (Math.PI * 2)
      nx = Math.cos(angle)
      nz = Math.sin(angle)
    } else {
      nx = dx / distance
      nz = dz / distance
    }

    // A hair beyond touching. Pushing exactly `reach` lands on the boundary,
    // where floating point leaves the body a fraction inside and the overlap
    // test still reports a hit -- so it gets pushed again every single frame.
    const push = reach - distance + SEPARATION_MARGIN
    const moved = moveWithCollision(level, px, pz, nx * push, nz * push, radius)
    px = moved.x
    pz = moved.z
  }

  return { x: px, z: pz }
}
