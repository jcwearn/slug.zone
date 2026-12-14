/**
 * The Damp Cellar -- E1M1. A minor, 132 bpm.
 *
 * The tune is one motif (e-d-c-d, up to e) stated, answered, and brought back:
 * A states it and half-closes, A' repeats it and climbs to the peak, B calms
 * into long notes over half-time drums, the breakdown leaves the motif alone at
 * half speed, the return ornaments it, and the coda lands on A so the loop
 * starts from home.
 */

import { arpLine, bassLine, chart, drums, melody, type DrumPattern } from '../notation.ts'
import { arrange, type Song } from '../song.ts'

const INTRO = chart('Am Am F E')
const A = chart('Am Am F G Am Am Dm E')
const A_CLIMB = chart('Am Am F G C G F E')
const B = chart('F G Em Am Dm G E E')
const BREAKDOWN = chart('Am F C G Dm Am F E')
const CODA = chart('Am F C G F G E Am')

const GROOVE: DrumPattern = {
  kick: 'X.......x.x.....',
  snare: '....X.......X...',
  hat: 'x.o.x.o.x.o.x.o.',
}
/** The groove with a push in the kick and the hat opening at the end. */
const GROOVE_OPEN: DrumPattern = {
  kick: 'X.....x.x.x.....',
  snare: '....X.......X...',
  hat: 'x.o.x.o.x.o.x...',
  open: '..............o.',
}
const FILL: DrumPattern = {
  kick: 'X.......x.......',
  snare: '....X.......xxXX',
  hat: 'x.o.x.o.x.o.....',
}
const HALF: DrumPattern = {
  kick: 'X.........x.....',
  snare: '........X.......',
  hat: 'x.x.x.x.x.x.x.o.',
}
const crashing = (pattern: DrumPattern): DrumPattern => ({ ...pattern, crash: 'X...............' })

/** A section of one groove: a crash to arrive, a fill to leave. */
const verse = (groove: DrumPattern, other: DrumPattern = groove) =>
  drums([crashing(groove), other, groove, other, groove, other, groove, FILL])

const WALK = 'R.O.R.O.R.O.R.A.'

/**
 * All one thing: the walk's last eighth, a semitone below the next bar's root,
 * passing under a melody note that is still being held.
 */
const WALK_INS = [
  'bar 5 beat 4.5: lead A4 / bass G#2',
  'bar 9 beat 4.5: lead A5 / bass G#2',
  'bar 13 beat 4.5: lead A4 / bass G#2',
  'bar 22 beat 4: lead D5 / bass D#2',
  'bar 23 beat 4: lead G5 / bass G#2',
  'bar 37 beat 4.5: lead A4 / bass G#2',
  'bar 41 beat 4.5: lead A5 / bass G#2',
  'bar 46 beat 4.5: lead C5 / bass B2',
  'bar 50 beat 4.5: lead D5 / bass D#2',
]

export function cellar(): Song {
  const about = { id: 'cellar', title: 'The Damp Cellar', bpm: 132, allowedClashes: WALK_INS }
  return arrange(about, [
    {
      name: 'intro',
      bars: 4,
      lead: melody('r:16 | r:16 | r:16 | r:8 a4:2 b4:2 c5:2 d5:2', 0.8),
      harmony: arpLine(INTRO, [0, 1, 2, 8], 2, 52, 0.36),
      bass: bassLine(INTRO, 'R...O...R...O...', 40, 0.9),
      drums: drums([
        {},
        {},
        { hat: 'x.o.x.o.x.o.x.o.' },
        { kick: 'x...x...x.......', snare: '............xxXX', hat: 'x.o.x.o.x.o.....' },
      ]),
    },
    {
      name: 'a',
      bars: 8,
      lead: melody(
        `e5:3 d5:1 c5:2 d5:2 e5:4 a4:4 | c5:2 b4:2 a4:2 b4:2 c5:8 |
         f5:3 e5:1 d5:2 e5:2 f5:4 c5:4 | d5:2 c5:2 b4:2 c5:2 d5:8 |
         e5:3 d5:1 c5:2 d5:2 e5:4 a5:4 | g5:2 e5:2 d5:2 c5:2 e5:8 |
         f5:3 e5:1 d5:2 c5:2 d5:4 f5:4 | e5:4 d5:2 c5:2 b4:4 g#4:4`,
        0.8,
      ),
      harmony: arpLine(A, [0, 1, 2, 8], 1, 52, 0.42),
      bass: bassLine(A, WALK, 40, 0.9, A_CLIMB[0][0]),
      drums: verse(GROOVE),
    },
    {
      name: 'a-climb',
      bars: 8,
      lead: melody(
        `e5:3 d5:1 c5:2 d5:2 e5:4 a4:4 | c5:2 b4:2 a4:2 b4:2 c5:8 |
         f5:3 e5:1 d5:2 e5:2 f5:4 c5:4 | d5:2 c5:2 b4:2 c5:2 d5:4 g5:4 |
         ~c6:6! b5:2 a5:2 g5:2 e5:4 | d5:2 g5:2 b5:4 a5:4 g5:4 |
         a5:6 g5:2 f5:2 e5:2 d5:2 c5:2 | b4:4 d5:2 c5:2 b4:4 g#4:4`,
        0.82,
      ),
      harmony: arpLine(A_CLIMB, [0, 1, 2, 8], 1, 52, 0.45),
      bass: bassLine(A_CLIMB, WALK, 40, 0.9, B[0][0]),
      drums: verse(GROOVE),
    },
    {
      name: 'b',
      bars: 8,
      lead: melody(
        `c5:4 f5:4 a5:8 | g5:4 f5:2 e5:2 d5:8 | b4:4 e5:4 g5:8 | g5:4 e5:4 c5:4 a4:4 |
         d5:4 f5:4 ~a5:8 | f5:4 e5:2 d5:2 b4:8 | b4:4 e5:4 ~g#5:8 | b5:4 a5:2 g#5:2 e5:4 b4:4`,
        0.85,
      ),
      // The second channel stops arpeggiating and answers in long notes, which
      // is what makes this section sound like it has opened out.
      harmony: melody(
        `a4:8 c5:8 | b4:8 g4:8 | g4:8 b4:8 | c5:8 e4:8 |
         a4:8 d5:8 | b4:8 g4:8 | g#4:8 b4:8 | d5:8 g#4:8`,
        0.5,
      ),
      bass: bassLine(B, 'R.....R.F...A...', 40, 0.9, BREAKDOWN[0][0]),
      drums: drums([crashing(HALF), HALF, HALF, HALF, HALF, HALF, HALF, FILL]),
    },
    {
      name: 'breakdown',
      bars: 8,
      lead: melody(
        `e5:6 d5:2 c5:8 | r:4 a4:4 c5:8 | g5:6 f5:2 e5:8 | d5:8 r:8 |
         f5:6 e5:2 d5:8 | c5:6 b4:2 a4:8 | r:4 a4:4 c5:4 f5:4 | e5:8 g#4:4 b4:4`,
        0.6,
      ),
      harmony: arpLine(BREAKDOWN, [0, 1, 2, 1], 4, 64, 0.3, 0.5),
      bass: bassLine(BREAKDOWN, 'R.......F.......', 40, 0.8),
      drums: drums([
        { hat: 'o.......o.......' },
        { hat: 'o.......o.......' },
        { hat: 'o.......o.......' },
        { hat: 'o.......o.......' },
        { kick: 'x...............', hat: 'o...o...o...o...' },
        { kick: 'x...............', hat: 'o...o...o...o...' },
        { kick: 'x.......x.......', snare: 'o...o...o...o...', hat: 'x...x...x...x...' },
        { kick: 'X.......x.......', snare: 'o.o.o.o.xxxxXXXX' },
      ]),
    },
    {
      name: 'return',
      bars: 8,
      lead: melody(
        `e5:2 e5:1 d5:1 c5:2 d5:2 e5:2 g5:2 a4:4 | c5:2 b4:2 a4:2 b4:2 c5:4 e5:4 |
         f5:3 e5:1 d5:2 e5:2 f5:2 g5:2 a5:4 | g5:2 f5:2 e5:2 f5:2 g5:4 d5:4 |
         e5:3 d5:1 c5:2 d5:2 e5:4 a5:4 | ~c6:4! b5:2 a5:2 e5:8 |
         f5:3 e5:1 d5:2 c5:2 d5:2 f5:2 a5:4 | g#5:4 f5:2 e5:2 d5:2 c5:2 b4:4`,
        0.85,
      ),
      harmony: arpLine(A, [8, 2, 1, 2], 1, 52, 0.45),
      bass: bassLine(A, 'R.O.R.OOR.O.F.A.', 40, 0.9, CODA[0][0]),
      drums: verse(GROOVE, GROOVE_OPEN),
    },
    {
      name: 'coda',
      bars: 8,
      lead: melody(
        `a5:6 g5:2 e5:4 a4:4 | c5:2 d5:2 e5:2 c5:2 a4:4 c5:4 |
         g5:6 e5:2 d5:2 e5:2 c5:4 | d5:4 b4:4 d5:4 g5:4 |
         a5:6 g5:2 f5:4 c5:4 | b5:4 a5:2 g5:2 d5:8 |
         e5:4 g#5:4 b5:4 g#5:4 | a5:4 e5:4 a4:8`,
        0.85,
      ),
      harmony: arpLine(CODA, [0, 1, 2, 8, 2, 1], 1, 52, 0.42),
      bass: bassLine(CODA, [WALK, WALK, WALK, WALK, WALK, WALK, WALK, 'R...O...R.......'], 40, 0.9),
      drums: drums([
        crashing(GROOVE),
        GROOVE_OPEN,
        GROOVE,
        GROOVE_OPEN,
        GROOVE,
        GROOVE_OPEN,
        FILL,
        { kick: 'X.......X.......', hat: 'x...x...x.......', crash: 'X...............' },
      ]),
    },
  ])
}
