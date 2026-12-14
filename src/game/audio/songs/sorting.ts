/**
 * The Sorting Floor -- E1M2. E dorian, 144 bpm, a machine groove.
 *
 * Off-beat chords and a three-three-two bass run like a belt. The tune opens on
 * The Damp Cellar's motif (b-a-g-a-b, down to e) cut into that rhythm, B slows
 * the machine to half time, the break leaves it running almost empty, and the
 * return ornaments the opening.
 */

import { arpLine, bassLine, chart, drums, melody, offbeats, type DrumPattern } from '../notation.ts'
import { arrange, type Song } from '../song.ts'

const INTRO = chart('Em Em A B7')
const A = chart('Em A Em A C D Em B7')
const B = chart('C D Bm Em Am C F#m B7')
const BREAK = chart('Em Em C B7')
const TAG = chart('C D Em Em C D B7 B7')

const BELT = 'R..O..R.R..O..F.'

const GROOVE: DrumPattern = {
  kick: 'X...x...X...x...',
  snare: '....X.......X...',
  hat: 'xoxoxoxoxoxoxoxo',
}
const GROOVE_OPEN: DrumPattern = {
  kick: 'X...x...X...x.x.',
  snare: '....X.......X...',
  hat: 'xoxoxoxoxoxoxo..',
  open: '..............x.',
}
const FILL: DrumPattern = {
  kick: 'X...x...X.......',
  snare: '....X.......xXxX',
  hat: 'xoxoxoxoxoxo....',
}
const HALF: DrumPattern = {
  kick: 'X.........x.....',
  snare: '........X.......',
  hat: 'x...x...x...x...',
}
const IDLE: DrumPattern = { kick: 'x...x...x...x...', hat: 'x.o.x.o.x.o.x.o.' }
const crashing = (pattern: DrumPattern): DrumPattern => ({ ...pattern, crash: 'X...............' })

const verse = (groove: DrumPattern, other: DrumPattern = groove) =>
  drums([crashing(groove), other, groove, other, groove, other, groove, FILL])

export function sorting(): Song {
  return arrange({ id: 'sorting', title: 'The Sorting Floor', bpm: 144 }, [
    {
      name: 'intro',
      bars: 4,
      lead: melody('r:16 | r:16 | r:16 | r:8 b4:2 d5:2 e5:2 f#5:2', 0.8),
      harmony: offbeats(INTRO, 55, 0.4),
      bass: bassLine(INTRO, BELT, 40, 0.9, A[0][0]),
      drums: drums([
        { hat: 'x.o.x.o.x.o.x.o.' },
        IDLE,
        IDLE,
        { kick: 'x...x...x.......', snare: '............xxXX', hat: 'xoxoxoxoxoxo....' },
      ]),
    },
    {
      name: 'a',
      bars: 8,
      lead: melody(
        `b5:3 a5:3 g5:2 a5:2 b5:2 r:2 e5:2 | f#5:3 e5:3 c#5:2 e5:4 r:4 |
         e5:2 r:1 e5:1 g5:2 r:1 e5:1 b5:3 d6:3 b5:2 | c#6:3 b5:3 a5:2 b5:8 |
         g5:3 e5:3 c5:2 g5:4 a5:2 g5:2 | f#5:3 d5:3 a4:2 f#5:4 g5:2 f#5:2 |
         e5:3 g5:3 b5:2 ~e6:6 d6:2 | b5:4 a5:2 f#5:2 d#5:4 b4:4`,
        0.8,
      ),
      harmony: offbeats(A, 55, 0.5),
      bass: bassLine(A, BELT, 40, 0.9),
      drums: verse(GROOVE),
    },
    {
      name: 'a-climb',
      bars: 8,
      lead: melody(
        `b5:3 a5:3 g5:2 a5:2 b5:2 r:2 e6:2 | c#6:3 a5:3 e5:2 a5:4 r:4 |
         e5:2 r:1 e5:1 g5:2 r:1 e5:1 b5:3 d6:3 e6:2 | ~c#6:6 e6:2 a5:8 |
         g5:3 e5:3 c5:2 e6:4 d6:2 c6:2 | a5:3 f#5:3 d5:2 a5:4 b5:2 c#6:2 |
         e6:3 d6:3 b5:2 ~e6:8 | f#6:4 d#6:2 b5:2 a5:4 f#5:4`,
        0.82,
      ),
      harmony: offbeats(A, 55, 0.5),
      bass: bassLine(A, BELT, 40, 0.9, B[0][0]),
      drums: verse(GROOVE, GROOVE_OPEN),
    },
    {
      name: 'b',
      bars: 8,
      lead: melody(
        `e5:6 g5:2 c6:8 | d6:6 b5:2 a5:8 | b5:6 a5:2 f#5:8 | g5:4 b5:4 e6:8 |
         e6:6 c6:2 a5:8 | g5:6 e5:2 c6:8 | c#6:4 a5:4 f#5:8 | b5:4 a5:4 d#5:4 f#5:4`,
        0.85,
      ),
      harmony: arpLine(B, [0, 1, 2, 1], 2, 55, 0.38, 0.7),
      bass: bassLine(B, 'R.......F.......', 40, 0.9, BREAK[0][0]),
      drums: drums([crashing(HALF), HALF, HALF, HALF, HALF, HALF, HALF, FILL]),
    },
    {
      name: 'break',
      bars: 4,
      lead: melody(
        `b4:3 a4:3 g4:2 a4:2 b4:2 r:2 e4:2 | r:16 |
         e5:3 d5:3 c5:2 d5:2 e5:6 | r:8 b4:2 d#5:2 f#5:2 a5:2`,
        0.65,
      ),
      bass: bassLine(BREAK, 'R..-..R.-..R....', 40, 0.85, A[0][0]),
      drums: drums([
        IDLE,
        IDLE,
        { ...IDLE, snare: '....x.......x...' },
        { kick: 'x...x...x...x...', snare: 'o.o.o.o.xxxxXXXX' },
      ]),
    },
    {
      name: 'return',
      bars: 8,
      lead: melody(
        `b5:2 b5:1 a5:1 g5:2 a5:2 b5:2 d6:2 e6:4 | c#6:2 b5:2 a5:2 f#5:2 e5:4 a5:4 |
         e5:2 g5:2 a5:2 b5:2 d6:3 e6:3 d6:2 | c#6:3 b5:3 a5:2 e6:8 |
         e6:3 c6:3 g5:2 c6:4 d6:2 e6:2 | d6:3 a5:3 f#5:2 a5:4 b5:2 a5:2 |
         g5:3 b5:3 d6:2 ~e6:6 f#6:2 | d#6:4 b5:2 a5:2 f#5:4 b4:4`,
        0.85,
      ),
      harmony: offbeats(A, 64, 0.45),
      bass: bassLine(A, BELT, 40, 0.9, TAG[0][0]),
      drums: verse(GROOVE_OPEN, GROOVE),
    },
    {
      name: 'tag',
      bars: 8,
      lead: melody(
        `g5:4 e5:4 c5:4 e5:4 | a5:4 f#5:4 d5:4 f#5:4 |
         b5:3 a5:3 g5:2 a5:2 b5:2 r:2 e5:2 | b5:8 e5:8 |
         c6:4 g5:4 e5:4 g5:4 | d6:4 a5:4 f#5:4 a5:4 |
         b5:4 d#6:4 f#6:4 d#6:4 | b5:4 a5:4 f#5:4 d#5:4`,
        0.82,
      ),
      harmony: offbeats(TAG, 55, 0.5),
      bass: bassLine(TAG, BELT, 40, 0.9, INTRO[0][0]),
      drums: verse(GROOVE, GROOVE_OPEN),
    },
  ])
}
