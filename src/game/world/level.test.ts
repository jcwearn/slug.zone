import { describe, expect, it } from 'vitest'
import {
  cellAt,
  isSolid,
  LevelParseError,
  parseLevel,
  reachableFromStart,
  unmarkableExits,
  unreachableWalkableCells,
} from './level.ts'
import type { LevelSource } from './types.ts'

const base: LevelSource = {
  id: 'test',
  name: 'Test',
  music: 'none',
  cellSize: 4,
  wallHeight: 4,
  floorTex: 'damp',
  ceilingTex: 'concrete',
  fog: 0.05,
  legend: {
    '#': { wall: 'brick' },
    '.': { floor: true },
    X: { exit: true },
    D: { door: {} },
  },
  grid: ['#####', '#...#', '#...#', '#..X#', '#####'],
  entities: [{ type: 'player', x: 1.5, z: 1.5, angle: 0 }],
  par: 1000,
}

const withGrid = (grid: string[], extra: Partial<LevelSource> = {}) =>
  ({ ...base, grid, ...extra }) as LevelSource

describe('parseLevel', () => {
  it('reads dimensions from the grid', () => {
    const level = parseLevel(base)
    expect(level.width).toBe(5)
    expect(level.height).toBe(5)
    expect(level.cells).toHaveLength(25)
  })

  it('extracts the player start and removes it from entities', () => {
    const level = parseLevel({
      ...base,
      entities: [
        { type: 'player', x: 1.5, z: 1.5, angle: 1.2 },
        { type: 'grub', x: 3.5, z: 3.5 },
      ],
    })
    expect(level.playerStart).toEqual({ x: 1.5, z: 1.5, angle: 1.2 })
    expect(level.entities).toHaveLength(1)
    expect(level.entities[0].type).toBe('grub')
  })

  it('defaults a missing start angle to 0', () => {
    const level = parseLevel({ ...base, entities: [{ type: 'player', x: 1.5, z: 1.5 }] })
    expect(level.playerStart.angle).toBe(0)
  })

  it('rejects a ragged grid, naming the row', () => {
    // A short row silently shifts every cell after it if this is not caught.
    expect(() => parseLevel(withGrid(['#####', '#..#', '#####']))).toThrow(/row 1 is 4 wide/)
  })

  it('rejects an unknown legend character', () => {
    expect(() => parseLevel(withGrid(['#####', '#.?.#', '#####']))).toThrow(LevelParseError)
    expect(() => parseLevel(withGrid(['#####', '#.?.#', '#####']))).toThrow(/"\?"/)
  })

  it('rejects a level with no player', () => {
    expect(() => parseLevel({ ...base, entities: [] })).toThrow(/no player entity/)
  })

  it('rejects a player start inside a wall', () => {
    expect(() => parseLevel({ ...base, entities: [{ type: 'player', x: 0.5, z: 0.5 }] })).toThrow(
      /inside a solid cell/,
    )
  })

  it('rejects entities placed outside the grid', () => {
    expect(() =>
      parseLevel({
        ...base,
        entities: [
          { type: 'player', x: 1.5, z: 1.5 },
          { type: 'grub', x: 99, z: 1.5 },
        ],
      }),
    ).toThrow(/outside the 5x5 grid/)
  })

  it('rejects an empty grid', () => {
    expect(() => parseLevel(withGrid([]))).toThrow(/grid is empty/)
  })
})

describe('isSolid', () => {
  const level = parseLevel(base)

  it('treats walls and doors as solid', () => {
    expect(isSolid(level, 0, 0)).toBe(true)
  })

  it('treats floor and exit as open', () => {
    expect(isSolid(level, 1, 1)).toBe(false)
    expect(isSolid(level, 3, 3)).toBe(false) // exit
  })

  it('treats everything off-grid as solid, so nothing can leave the map', () => {
    expect(isSolid(level, -1, 1)).toBe(true)
    expect(isSolid(level, 1, -1)).toBe(true)
    expect(isSolid(level, 5, 1)).toBe(true)
    expect(isSolid(level, 1, 5)).toBe(true)
  })
})

describe('cellAt', () => {
  const level = parseLevel(base)

  it('indexes row-major with z as the row', () => {
    expect(cellAt(level, 3, 3)?.exit).toBe(true)
    expect(cellAt(level, 2, 2)?.floor).toBe(true)
  })

  it('returns undefined off-grid rather than wrapping', () => {
    expect(cellAt(level, -1, 0)).toBeUndefined()
    expect(cellAt(level, 0, -1)).toBeUndefined()
    expect(cellAt(level, 5, 0)).toBeUndefined()
  })
})

describe('reachability', () => {
  it('finds the exit in a connected map', () => {
    const level = parseLevel(base)
    expect(unreachableWalkableCells(level)).toHaveLength(0)
  })

  it('reports cells sealed off from the start', () => {
    // Two rooms with no connection. This is the one-character mistake that a
    // hand-edited grid makes constantly and that is invisible until someone
    // plays to the end and finds nothing there.
    const level = parseLevel(
      withGrid(['#######', '#..#..#', '#..#..X', '#######'], {
        entities: [{ type: 'player', x: 1.5, z: 1.5 }],
      }),
    )
    const stranded = unreachableWalkableCells(level)
    expect(stranded.length).toBeGreaterThan(0)
    expect(stranded.some((c) => c.exit)).toBe(true)
  })

  it('treats a closed door as passable, since it can be opened', () => {
    const level = parseLevel(
      withGrid(['#####', '#.D.#', '#####'], {
        entities: [{ type: 'player', x: 1.5, z: 1.5 }],
      }),
    )
    const seen = reachableFromStart(level)
    expect(seen.has(1 * 5 + 3)).toBe(true)
  })

  it('still calls a pocket behind a plain wall stranded', () => {
    // The other half. Passing doors must not turn the check off: a cell
    // walled in with `#` is a typo and has to stay reported.
    const level = parseLevel(
      withGrid(['#####', '#.#.#', '#####'], {
        entities: [{ type: 'player', x: 1.5, z: 1.5 }],
      }),
    )
    expect(unreachableWalkableCells(level).map((c) => [c.x, c.z])).toEqual([[3, 1]])
  })
})

describe('unmarkableExits', () => {
  it('reports an exit standing in open floor', () => {
    // Nothing to mount a sign on, so the way out is invisible and the level
    // ends when somebody happens to walk over the right square.
    const level = parseLevel(
      withGrid(['#####', '#...#', '#.X.#', '#...#', '#####'], {
        entities: [{ type: 'player', x: 1.5, z: 1.5 }],
      }),
    )
    expect(unmarkableExits(level).map((c) => `${c.x},${c.z}`)).toEqual(['2,2'])
  })

  it('is happy with an exit in an alcove', () => {
    const level = parseLevel(
      withGrid(['#####', '#...#', '#.#.#', '#.X.#', '#####'], {
        entities: [{ type: 'player', x: 1.5, z: 1.5 }],
      }),
    )
    expect(unmarkableExits(level)).toEqual([])
  })

  it('needs only one wall, not four', () => {
    const level = parseLevel(
      withGrid(['#####', '#.#.#', '#.X.#', '#...#', '#####'], {
        entities: [{ type: 'player', x: 1.5, z: 1.5 }],
      }),
    )
    expect(unmarkableExits(level)).toEqual([])
  })
})

// The approved plan: reachability passes the sealed door once the objective's
// targets can all be reached, so a level that could never open it is caught.
describe('reachability past a sealed door', () => {
  const sealed = (spots: { x: number; z: number }[], extra: Partial<LevelSource> = {}) => {
    const [first, ...or] = spots
    return parseLevel(
      withGrid(['#######', '#..|.X#', '#.#####', '#.#.###', '#######'], {
        legend: { ...base.legend, '|': { door: { seal: true } } },
        entities: [
          { type: 'player', x: 1.5, z: 1.5 },
          { type: 'clutch', ...first, or },
        ],
        ...extra,
      }),
    )
  }
  const exit = (level: ReturnType<typeof sealed>) => reachableFromStart(level).has(7 + 5)

  it('gets through when every clutch can be got at', () => {
    expect(exit(sealed([{ x: 1.5, z: 3.5 }]))).toBe(true)
  })

  it('stays shut when a roll could put a clutch out of reach', () => {
    expect(exit(sealed([{ x: 3.5, z: 3.5 }]))).toBe(false)
    expect(
      exit(
        sealed([
          { x: 1.5, z: 3.5 },
          { x: 3.5, z: 3.5 },
        ]),
      ),
    ).toBe(false)
  })

  it('waits on a named boss in the same way', () => {
    const boss = sealed([{ x: 1.5, z: 3.5 }], {
      boss: 'grub',
      entities: [
        { type: 'player', x: 1.5, z: 1.5 },
        { type: 'grub', x: 3.5, z: 3.5 },
      ],
    })
    expect(exit(boss)).toBe(false)
  })
})
