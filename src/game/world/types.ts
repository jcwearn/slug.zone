/** What a single legend character means. Exactly one field should be set. */
export interface CellSpec {
  /** Solid wall with this texture key. */
  wall?: string
  /** Open, walkable floor. */
  floor?: true
  /** Looks like a wall, opens when used. `key` gates it on a keycard. */
  /** `seal` marks the way out: no key or hand opens it, only the level's objective. */
  door?: { key: string | null; seal?: true }
  /** Looks like a wall; counts toward the level's secret total when opened. */
  secretWall?: string
  /** Walkable, and touching it ends the level. */
  exit?: true
  /** Nothing -- outside the map. Solid, never drawn. */
  void?: true
}

export interface Spot {
  x: number
  z: number
}

/** What sets an ambush off, once. */
export type Trigger =
  | { key: string }
  /** The cell of a door or secret panel. */
  | { door: Spot }
  /** A rectangle of cells, both corners included. */
  | { room: { x0: number; z0: number; x1: number; z1: number } }

export interface AmbushSpec {
  on: Trigger
  /** Creature types released, one per vent at a time. */
  creatures: string[]
  vents: Spot[]
}

export interface EntitySpec {
  type: string
  x: number
  z: number
  /**
   * The way the player or a creature faces, radians: 0 is -z, -PI/2 is +x. A
   * creature without one faces into its room.
   */
  angle?: number
  /**
   * A creature that stays where it is put, with no routine, for a spot its walk
   * would carry it out of.
   */
  holds?: boolean
  /** For `type: 'pickup'`. */
  item?: string
  /** A creature's other posts: each attempt picks one of these or (x, z). */
  or?: (Spot & { angle?: number })[]
}

export interface LevelSource {
  id: string
  name: string
  music: string
  /** World units per grid cell. */
  cellSize: number
  wallHeight: number
  floorTex: string
  ceilingTex: string
  /** THREE.Fog density hint; higher is thicker. */
  fog: number
  legend: Record<string, CellSpec>
  /** Rows of legend characters. Row 0 is z = 0. */
  grid: string[]
  entities: EntitySpec[]
  ambushes?: AmbushSpec[]
  /** A creature type the sealed exit also waits for. */
  boss?: string
  /** Par time in milliseconds. */
  par: number
}
