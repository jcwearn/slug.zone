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
  // The Sorting Floor: grey blockwork.
  e1m2: { wall: { brick: 'greybrick' } },
  // The Brine Vats: tiled.
  e1m3: { wall: { brick: 'tile' } },
  // The Cold Store: everything frosted.
  e1m4: { wall: { brick: 'coldbrick', metal: 'coldmetal' }, floor: { concrete: 'frost' } },
  // The Nest: the colony has taken the walls.
  e1m5: { wall: { brick: 'nest', metal: 'nestmetal' } },
}

export function textureFor(levelId: string, surface: Surface, kind: string): string {
  return THEMES[levelId]?.[surface]?.[kind] ?? kind
}
