/**
 * Which painted texture each level's surfaces wear.
 *
 * A level file says what a surface IS -- brick wall, metal ceiling -- and this
 * says how that looks on that level. A kind with no entry wears the texture of
 * its own name.
 */

export type Surface = 'wall' | 'floor' | 'ceil'

type Theme = Partial<Record<Surface, Record<string, string>>>

const THEMES: Record<string, Theme> = {
  // The Damp Cellar: brown brick, flagstones, boards between joists overhead.
  e1m1: { ceil: { concrete: 'boards' } },
  // The Sorting Floor: grey blockwork, and painted lanes across the concrete.
  // With racks of parcels where the second wall goes.
  e1m2: { wall: { brick: 'greybrick', slime: 'racks' } },
  // The Brine Vats: tiled, a wet tiled floor, and glass tanks of brine where the generator puts its second wall.
  e1m3: { wall: { brick: 'tile', slime: 'tank0' }, floor: { damp: 'wetfloor' } },
  // The Cold Store: everything frosted, rime overhead.
  e1m4: {
    wall: { brick: 'coldbrick', metal: 'coldmetal' },
    floor: { concrete: 'frost' },
    ceil: { concrete: 'rime' },
  },
  // The Nest: the colony has taken the walls, the floor and the ceiling.
  e1m5: {
    wall: { brick: 'nest', metal: 'nestmetal' },
    floor: { damp: 'nestfloor' },
    ceil: { metal: 'nestceil' },
  },
}

/** The painted lane on The Sorting Floor, which the geometry lays on one column of cells in four. */
const LANES: Record<string, string> = { e1m2: 'lane' }

/** The masonry walls that also come mended, broken or fitted: `~1` and `~2` on the key. */
const VARIED = new Set(['brick', 'greybrick', 'tile', 'coldbrick', 'nest'])

/**
 * `way` picks among a surface's looks: a wall's 0 is plain, 1 mended or broken and 2 fitted; a
 * floor's 1 is the level's painted lane, where it has one.
 */
export function textureFor(levelId: string, surface: Surface, kind: string, way = 0): string {
  const key = THEMES[levelId]?.[surface]?.[kind] ?? kind
  if (surface === 'wall' && way > 0 && VARIED.has(key)) return `${key}~${way}`
  if (surface === 'floor' && way === 1) return LANES[levelId] ?? key
  return key
}

/** A wall that is a fitting, a tank or a rack: it carries no lamp and no pipe, and a tank spills light. */
export function fittingAt(levelId: string, kind: string | undefined): 'tank' | 'rack' | null {
  if (kind === undefined) return null
  const key = textureFor(levelId, 'wall', kind)
  return key === 'racks' ? 'rack' : key.startsWith('tank') ? 'tank' : null
}
