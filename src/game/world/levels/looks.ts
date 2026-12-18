import type { Card } from '../../rooms/cards.ts'

/**
 * What makes each of the five levels itself: its name, song, surfaces, how
 * hard it is stocked and with what. The layout is drawn from the run's seed;
 * everything here is the same on every run.
 *
 * Position in `LOOKS` IS the progression, as it was for the hand-built levels
 * these replace. The ids stay `e1m1` to `e1m5` because `world/themes.ts`, the
 * lamps and the decor key their painting on them.
 */

export interface Look {
  id: string
  name: string
  music: string
  cellSize: number
  wallHeight: number
  floorTex: string
  ceilingTex: string
  /** THREE.Fog density hint; higher is thicker. */
  fog: number
  /** Par time in milliseconds. */
  par: number
  /** What `%` is on this level: vats, pipes and pillars. */
  second: string
  /**
   * What a room's strength budget is on the way, before the double and side
   * room extras and the scale. The lab's levels one to five were 5, 7, 8, 9, 10.
   */
  budget: number
  /** How likely each creature type is to be drawn for a room, by weight. */
  kinds: Record<string, number>
  /** What a side room is dealt from: one card each, the deck shuffled by the run's seed. */
  deck: readonly Card[]
  /** Places of floor the layout fills, which sets how many rooms there are. */
  slots: number
  /**
   * The creature this level is about: no creature but Grubs carries more weight in `kinds`
   * (Grubs themselves on level one), so most rooms hold it, and `showcase` is the room on the way built round it.
   */
  headliner: string
  /** What the one showcase room on the way holds before its budget fills the rest. */
  showcase: string[]
  /** The creature that holds the last room; the way out stays shut until it dies. */
  boss?: string
}

export const LOOKS: readonly Look[] = [
  {
    id: 'e1m1',
    name: 'The Damp Cellar',
    music: 'cellar',
    cellSize: 4,
    wallHeight: 4,
    floorTex: 'damp',
    ceilingTex: 'concrete',
    fog: 0.06,
    par: 150_000,
    second: 'metal',
    budget: 6,
    kinds: { grub: 8, spitter: 1.8, slimebloat: 1.2, brute: 0.36 },
    deck: [
      { card: 'pack', creatures: ['grub', 'grub', 'grub'] },
      { card: 'sleeper', creatures: ['brute'] },
      { card: 'chain', creatures: ['slimebloat', 'slimebloat'] },
      { card: 'gallery', creatures: ['spitter', 'grub'] },
    ],
    headliner: 'grub',
    showcase: ['grub', 'grub', 'grub', 'grub', 'grub'],
    slots: 7,
  },
  {
    id: 'e1m2',
    name: 'The Sorting Floor',
    music: 'sorting',
    cellSize: 4,
    wallHeight: 4,
    floorTex: 'concrete',
    ceilingTex: 'metal',
    fog: 0.045,
    par: 170_000,
    second: 'slime',
    budget: 7.5,
    kinds: { grub: 6, spitter: 1.8, slimebloat: 8, shellback: 0.9, brute: 0.36 },
    deck: [
      { card: 'pack', creatures: ['grub', 'grub', 'grub', 'grub'] },
      { card: 'sleeper', creatures: ['brute'] },
      { card: 'chain', creatures: ['slimebloat', 'slimebloat'] },
      { card: 'guard', creatures: ['shellback', 'grub'] },
      { card: 'gallery', creatures: ['spitter', 'spitter'] },
    ],
    headliner: 'slimebloat',
    showcase: ['slimebloat', 'slimebloat', 'grub', 'grub'],
    slots: 7,
  },
  {
    id: 'e1m3',
    name: 'The Brine Vats',
    music: 'brine',
    cellSize: 4,
    wallHeight: 4,
    floorTex: 'damp',
    ceilingTex: 'concrete',
    fog: 0.038,
    par: 210_000,
    second: 'slime',
    budget: 7.5,
    kinds: { grub: 5, spitter: 1.8, slimebloat: 1.8, shellback: 1.2, brute: 8 },
    deck: [
      { card: 'pack', creatures: ['grub', 'grub', 'grub', 'grub', 'grub'] },
      { card: 'sleeper', creatures: ['brute'] },
      { card: 'chain', creatures: ['slimebloat', 'slimebloat'] },
      { card: 'guard', creatures: ['shellback', 'grub'] },
      { card: 'gallery', creatures: ['spitter', 'spitter'] },
    ],
    headliner: 'brute',
    showcase: ['brute', 'grub', 'grub'],
    slots: 8,
  },
  {
    id: 'e1m4',
    name: 'The Cold Store',
    music: 'cold',
    cellSize: 4,
    wallHeight: 4,
    floorTex: 'concrete',
    ceilingTex: 'concrete',
    fog: 0.04,
    par: 240_000,
    second: 'metal',
    budget: 8,
    kinds: { grub: 5, spitter: 1.8, slimebloat: 1.5, shellback: 6, brute: 0.6 },
    deck: [
      { card: 'pack', creatures: ['grub', 'grub', 'grub', 'grub', 'grub'] },
      { card: 'sleeper', creatures: ['brute'] },
      { card: 'chain', creatures: ['slimebloat', 'slimebloat'] },
      { card: 'guard', creatures: ['shellback', 'grub'] },
      { card: 'gallery', creatures: ['spitter', 'spitter'] },
    ],
    headliner: 'shellback',
    showcase: ['shellback', 'grub', 'grub'],
    slots: 8,
  },
  {
    id: 'e1m5',
    name: 'The Nest',
    music: 'nest',
    cellSize: 4,
    wallHeight: 4,
    floorTex: 'damp',
    ceilingTex: 'metal',
    fog: 0.035,
    par: 270_000,
    second: 'metal',
    budget: 6.25,
    kinds: { grub: 5, spitter: 5, slimebloat: 1.5, shellback: 1.2, brute: 0.72 },
    deck: [
      { card: 'pack', creatures: ['grub', 'grub', 'grub'] },
      { card: 'pack', creatures: ['grub', 'grub', 'grub'] },
      { card: 'sleeper', creatures: ['brute'] },
      { card: 'chain', creatures: ['slimebloat', 'slimebloat'] },
      { card: 'guard', creatures: ['shellback', 'grub'] },
      { card: 'gallery', creatures: ['spitter', 'grub'] },
    ],
    headliner: 'spitter',
    showcase: ['spitter', 'spitter', 'grub', 'grub', 'grub'],
    slots: 9,
    boss: 'matriarch',
  },
]
