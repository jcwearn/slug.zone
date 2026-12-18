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
  // The Damp Cellar is the plain set: brown brick, flagstones, concrete.
  e1m1: {},
  // The Sorting Floor: grey blockwork, with racks of parcels where the second wall goes.
  e1m2: { wall: { brick: 'greybrick', slime: 'racks' } },
  // The Brine Vats: tiled, with glass tanks of brine where the generator puts its second wall.
  e1m3: { wall: { brick: 'tile', slime: 'tank0' } },
  // The Cold Store: everything frosted.
  e1m4: { wall: { brick: 'coldbrick', metal: 'coldmetal' }, floor: { concrete: 'frost' } },
  // The Nest: the colony has taken the walls.
  e1m5: { wall: { brick: 'nest', metal: 'nestmetal' } },
}

export function textureFor(levelId: string, surface: Surface, kind: string): string {
  return THEMES[levelId]?.[surface]?.[kind] ?? kind
}

/** A wall that is a fitting, a tank or a rack: it carries no lamp and no pipe, and a tank spills light. */
export function fittingAt(levelId: string, kind: string | undefined): 'tank' | 'rack' | null {
  if (kind === undefined) return null
  const key = textureFor(levelId, 'wall', kind)
  return key === 'racks' ? 'rack' : key.startsWith('tank') ? 'tank' : null
}
