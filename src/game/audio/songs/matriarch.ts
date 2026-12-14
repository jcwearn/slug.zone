/**
 * The Matriarch -- the boss. C# minor, 168 bpm, the one place menace is the point.
 *
 * The tune grinds a semitone against its own chord (c#-d-c#, then the tritone)
 * and never leaves the sixteenth arpeggio or the octave bass for long. A states
 * it, the climb takes it up an octave, B stretches it over half time, the break
 * drops it low and bare, and the last two sections bring it back at full size.
 */

import { arpLine, bassLine, chart, drums, melody, type DrumPattern } from '../notation.ts'
import { arrange, type Song } from '../song.ts'

const INTRO = chart('C#m G#7')
const A = chart('C#m C#m D C#m C#m C#m A G#7')
const B = chart('F#m F#m C#m C#m A B G#7 G#7')
const BREAK = chart('C#m D C#m D')

const DRIVE = 'R.O.R.O.R.O.R.O.'
const SPIN = [0, 1, 2, 1]

const GROOVE: DrumPattern = {
  kick: 'X.x.X.x.X.x.X.x.',
  snare: '....X.......X...',
  hat: 'x.x.x.x.x.x.x.x.',
}
const FILL: DrumPattern = {
  kick: 'X.x.X.x.X.......',
  snare: '....X...xxxxXXXX',
  hat: 'x.x.x.x.........',
}
const HALF: DrumPattern = {
  kick: 'X.x.....X.x.....',
  snare: '........X.......',
  hat: 'x.x.x.x.x.x.x.x.',
}
/**
 * Meant: the tune's tritones, G over C# minor and G# over D, rubbing against the
 * arpeggio for as long as they are held.
 */
const RUBS = [
  ...[3, 7, 11, 39].map((bar) => `bar ${bar} beat 4.5: lead G5 / harmony G#4`),
  ...[5, 41].map((bar) => `bar ${bar} beat 4.5: lead G#5 / harmony A4`),
  'bar 15 beat 4.5: lead G6 / harmony G#4',
  ...['4.25', '4.75'].flatMap((beat) => [
    `bar 31 beat ${beat}: lead G6 / harmony G#4`,
    `bar 33 beat ${beat}: lead G#5 / harmony A4`,
    `bar 35 beat ${beat}: lead G5 / harmony G#4`,
  ]),
]

const crashing = (pattern: DrumPattern): DrumPattern => ({ ...pattern, crash: 'X...............' })

const verse = (groove: DrumPattern) =>
  drums([crashing(groove), groove, groove, groove, crashing(groove), groove, groove, FILL])

export function matriarch(): Song {
  const about = { id: 'matriarch', title: 'The Matriarch', bpm: 168, allowedClashes: RUBS }
  return arrange(about, [
    {
      name: 'intro',
      bars: 2,
      lead: melody('r:16 | r:8 g#4:2 c5:2 d#5:2 f#5:2', 0.85),
      harmony: arpLine(INTRO, SPIN, 1, 61, 0.3, 0.55),
      bass: bassLine(INTRO, 'R.R.R.R.R.R.R.R.', 37, 0.9, A[0][0]),
      drums: drums([
        { kick: 'X...x...x...x...', crash: 'X...............' },
        { kick: 'x...x...x...x...', snare: 'o.o.o.o.xxxxXXXX' },
      ]),
    },
    {
      name: 'a',
      bars: 8,
      lead: melody(
        `c#5:2! c#5:2 d5:2 c#5:2 g#5:4 g5:4 | f#5:2 e5:2 d#5:2 e5:2 c#5:8 |
         d5:2! d5:2 d#5:2 d5:2 a5:4 g#5:4 | g#5:2 f#5:2 e5:2 d#5:2 e5:4 g#4:4 |
         c#5:2! c#5:2 d5:2 c#5:2 g#5:4 g5:4 | f#5:2 e5:2 d#5:2 e5:2 ~c#6:8 |
         a5:4 g#5:2 f#5:2 e5:4 c#5:4 | c5:4 d#5:4 f#5:4 g#5:4`,
        0.85,
      ),
      harmony: arpLine(A, SPIN, 1, 61, 0.33, 0.55),
      bass: bassLine(A, DRIVE, 37, 0.9),
      drums: verse(GROOVE),
    },
    {
      name: 'a-climb',
      bars: 8,
      lead: melody(
        `c#5:2! c#5:2 d5:2 c#5:2 g#5:4 g5:4 | f#5:2 e5:2 d#5:2 e5:2 c#6:8 |
         d5:2! d5:2 d#5:2 d5:2 a5:4 d6:4 | c#6:2 b5:2 a5:2 g#5:2 e5:4 g#5:4 |
         c#6:2! c#6:2 d6:2 c#6:2 g#6:4 g6:4 | f#6:2 e6:2 d#6:2 e6:2 c#6:8 |
         e6:4 c#6:2 a5:2 e5:4 a5:4 | g#5:4 c6:4 d#6:4 f#6:4`,
        0.85,
      ),
      harmony: arpLine(A, SPIN, 1, 61, 0.35, 0.55),
      bass: bassLine(A, DRIVE, 37, 0.9, B[0][0]),
      drums: verse(GROOVE),
    },
    {
      name: 'b',
      bars: 8,
      lead: melody(
        `a5:8 f#5:8 | ~c#6:12 b5:4 | g#5:8 e5:8 | c#5:16 |
         a5:4 c#6:4 e6:8 | d#6:4 b5:4 f#5:8 | g#5:4 c6:4 d#6:8 | f#6:8 g#6:4 c6:4`,
        0.85,
      ),
      harmony: arpLine(B, [0, 1, 2, 8], 2, 61, 0.35, 0.6),
      bass: bassLine(B, 'R...R...R...O...', 37, 0.9, BREAK[0][0]),
      drums: drums([crashing(HALF), HALF, HALF, HALF, HALF, HALF, HALF, FILL]),
    },
    {
      name: 'break',
      bars: 4,
      lead: melody(
        `c#4:2! c#4:2 d4:2 c#4:2 g#4:4 g4:4 | r:16 |
         c#5:2! c#5:2 d5:2 c#5:2 g#5:4 g5:4 | d5:2 d#5:2 f5:2 f#5:2 g#5:2 a5:2 b5:2 c6:2`,
        0.75,
      ),
      bass: bassLine(BREAK, 'R.R.R.R.R.R.R.R.', 37, 0.85, A[0][0]),
      drums: drums([
        { kick: 'X.......X.......' },
        { kick: 'X.......X.......', hat: 'o...o...o...o...' },
        { kick: 'x...x...x...x...', hat: 'x.x.x.x.x.x.x.x.' },
        { kick: 'x...x...x...x...', snare: 'o.o.o.o.xxxxXXXX' },
      ]),
    },
    {
      name: 'return',
      bars: 8,
      lead: melody(
        `c#6:2! c#6:1 c#6:1 d6:2 c#6:2 g#6:4 g6:4 | f#6:2 e6:2 d#6:2 e6:2 c#6:8 |
         d6:2! d6:2 d#6:2 d6:2 a5:4 g#5:4 | g#5:2 f#5:2 e5:2 d#5:2 e5:4 g#5:4 |
         c#5:2! e5:2 g#5:2 c#6:2 g#5:4 g5:4 | f#5:2 g#5:2 a5:2 b5:2 c#6:8 |
         a5:4 c#6:2 e6:2 a6:4 e6:4 | d#6:4 c6:4 g#5:4 c5:4`,
        0.88,
      ),
      harmony: arpLine(A, [8, 2, 1, 2], 1, 61, 0.35, 0.55),
      bass: bassLine(A, DRIVE, 37, 0.9),
      drums: verse(GROOVE),
    },
    {
      name: 'last',
      bars: 8,
      lead: melody(
        `c#5:2! c#5:2 d5:2 c#5:2 g#5:4 g5:4 | f#5:2 e5:2 d#5:2 e5:2 c#5:8 |
         d5:2! d5:2 d#5:2 d5:2 a5:4 g#5:4 | g#5:2 f#5:2 e5:2 d#5:2 e5:4 g#4:4 |
         e6:4 c#6:4 g#5:4 e5:4 | g#5:4 c#6:4 e6:8 |
         a5:2 c#6:2 e6:4 c#6:2 a5:2 e5:4 | g#5:2 c6:2 d#6:2 f#6:2 g#6:4 g#4:4`,
        0.88,
      ),
      harmony: arpLine(A, SPIN, 1, 61, 0.35, 0.55),
      bass: bassLine(A, DRIVE, 37, 0.9, INTRO[0][0]),
      drums: verse(GROOVE),
    },
  ])
}
