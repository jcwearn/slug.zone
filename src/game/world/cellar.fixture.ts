import type { LevelSource } from './types.ts'

/**
 * The first cellar as it was first shipped, for tests that need a small real
 * map and name cells on it. Frozen: a level being redesigned is no reason for a
 * test of collision or projectiles to move.
 */
export const CELLAR: LevelSource = {
  id: 'cellar',
  name: 'The Damp Cellar',
  music: 'cellar',
  cellSize: 4,
  wallHeight: 4,
  floorTex: 'damp',
  ceilingTex: 'concrete',
  fog: 0.06,
  legend: {
    '#': { wall: 'brick' },
    '=': { wall: 'metal' },
    '.': { floor: true },
    ' ': { void: true },
    D: { door: {} },
    X: { exit: true },
  },
  grid: [
    '####################',
    '#........#.........#',
    '#.####...#...####..#',
    '#.#..#...D...#..#..#',
    '#.#..#####...#..#..#',
    '#.#......#...#..#..#',
    '#.####...#####..####',
    '#....#.............#',
    '####.#####D#########',
    '#..................#',
    '#.########.#.#####.#',
    '#.#......#.#.#...#.#',
    '#.#.####.#.#.#...#.#',
    '#.#.#..#...#.D.#.#.#',
    '#.#.#..#####.#.#.#.#',
    '#...#........#...#X#',
    '####################',
  ],
  entities: [{ type: 'player', x: 1.5, z: 1.5, angle: -Math.PI / 2 }],
  par: 90_000,
}
