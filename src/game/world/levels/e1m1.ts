import type { LevelSource } from '../types.ts'

/** Facing +x, down the hall and away from the spawn. */
const EAST = -Math.PI / 2

// Rows are z, columns are x. Kept as a string grid rather than a nested array
// because a level you can read in the editor is a level you will actually
// edit -- and level.test.ts parses every file in this directory, so a typo
// here fails the suite rather than shipping.
const level: LevelSource = {
  id: 'e1m1',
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
    D: { door: { key: null } },
    R: { door: { key: 'red' } },
    '|': { door: { key: null, seal: true } },
    S: { secretWall: 'brick' },
    X: { exit: true },
  },
  // A hall with a wing to the north and one to the south, each entered by two
  // doors so it can be walked as a loop, and a red room to the east in front
  // of the sealed way out. The wing doors stay shut until opened, which keeps
  // a shot in the hall from waking a whole wing.
  grid: [
    '          ###############      ',
    '          #.....##......####   ',
    '          #..#......#...S..#   ',
    '          #..#..........#..#   ',
    '          #.....##......####   ',
    '          #####D######D##      ',
    '###############.######.######  ',
    '#......................#....#  ',
    '#......................#....###',
    '#......................R....|X#',
    '#......................#....###',
    '###############D######D#....#  ',
    '          #####.######.######  ',
    '          #......##.....#      ',
    '          #...#......#..#      ',
    '          #...#.........#      ',
    '          #......##.....#      ',
    '          ###############      ',
  ],
  entities: [
    // angle -PI/2 faces +x, down the length of the hall.
    { type: 'player', x: 1.5, z: 8.5, angle: -Math.PI / 2 },

    // The first fight. All of these spots are in the open hall, so whichever
    // the roll picks is in sight from the spawn. They face away from it, down the
    // hall, so that they are busy rather than staring at the player.
    {
      type: 'grub',
      x: 6.5,
      z: 7.5,
      angle: EAST,
      or: [
        { x: 7.5, z: 10.5, angle: EAST },
        { x: 8.5, z: 8.5, angle: EAST },
      ],
    },
    {
      type: 'grub',
      x: 8.5,
      z: 10.5,
      angle: EAST,
      or: [
        { x: 9.5, z: 7.5, angle: EAST },
        { x: 6.5, z: 9.5, angle: EAST },
      ],
    },
    {
      type: 'grub',
      x: 9.5,
      z: 9.5,
      angle: EAST,
      or: [
        { x: 10.5, z: 7.5, angle: EAST },
        { x: 7.5, z: 8.5, angle: EAST },
      ],
    },
    {
      type: 'spitter',
      x: 10.5,
      z: 8.5,
      angle: EAST,
      or: [
        { x: 10.5, z: 10.5, angle: EAST },
        { x: 8.5, z: 7.5, angle: EAST },
      ],
    },

    // North wing. The egg clutch is round the pillar from the door, so it has
    // to be walked to rather than shot from the threshold.
    {
      type: 'clutch',
      x: 11.5,
      z: 1.5,
      or: [
        { x: 11.5, z: 2.5 },
        { x: 11.5, z: 3.5 },
      ],
    },
    {
      type: 'brute',
      x: 19.5,
      z: 3.5,
      or: [
        { x: 18.5, z: 3.5 },
        { x: 21.5, z: 4.5 },
      ],
    },
    {
      type: 'spitter',
      x: 22.5,
      z: 3.5,
      or: [
        { x: 23.5, z: 4.5 },
        { x: 22.5, z: 4.5 },
      ],
    },

    // South wing.
    { type: 'slimebloat', x: 14.5, z: 13.5, or: [{ x: 12.5, z: 13.5 }] },
    { type: 'grub', x: 15.5, z: 13.5, or: [{ x: 16.5, z: 13.5 }] },
    {
      type: 'slimebloat',
      x: 22.5,
      z: 13.5,
      or: [
        { x: 19.5, z: 16.5 },
        { x: 23.5, z: 14.5 },
      ],
    },

    // The red room, last before the way out.
    {
      type: 'clutch',
      x: 26.5,
      z: 11.5,
      or: [
        { x: 26.5, z: 7.5 },
        { x: 27.5, z: 11.5 },
      ],
    },
    {
      type: 'grub',
      x: 26.5,
      z: 8.5,
      or: [
        { x: 25.5, z: 7.5 },
        { x: 25.5, z: 10.5 },
      ],
    },

    { type: 'pickup', item: 'grinder', x: 14.5, z: 4.5 },
    { type: 'pickup', item: 'armour', x: 13.5, z: 9.5 },
    { type: 'pickup', item: 'armour', x: 15.5, z: 8.5 },
    { type: 'pickup', item: 'coarse', x: 14.5, z: 9.5 },
    { type: 'pickup', item: 'health', x: 15.5, z: 4.5 },
    { type: 'pickup', item: 'health', x: 16.5, z: 2.5 },
    { type: 'pickup', item: 'coarse', x: 17.5, z: 2.5 },
    { type: 'pickup', item: 'medkit', x: 25.5, z: 2.5 },
    { type: 'pickup', item: 'armourshard', x: 26.5, z: 3.5 },
    { type: 'pickup', item: 'health', x: 22.5, z: 7.5 },
    { type: 'pickup', item: 'coarsebox', x: 22.5, z: 9.5 },
    { type: 'pickup', item: 'health', x: 2.5, z: 10.5 },
    { type: 'pickup', item: 'health', x: 12.5, z: 13.5 },
    { type: 'pickup', item: 'coarsebox', x: 15.5, z: 13.5 },
    { type: 'pickup', item: 'armour', x: 15.5, z: 15.5 },
    { type: 'pickup', item: 'redkey', x: 11.5, z: 16.5 },
    { type: 'pickup', item: 'coarsebox', x: 19.5, z: 16.5 },
    { type: 'pickup', item: 'armour', x: 24.5, z: 9.5 },
    { type: 'pickup', item: 'medkit', x: 24.5, z: 11.5 },
  ],
  // Taking the red card lets three more in behind the player.
  ambushes: [
    {
      on: { key: 'red' },
      creatures: ['grub', 'grub', 'grub'],
      vents: [
        { x: 15.5, z: 12.5 },
        { x: 22.5, z: 12.5 },
        { x: 11.5, z: 13.5 },
      ],
    },
  ],
  par: 150_000,
}

export default level
