/**
 * The Cold Store -- E1M4. F# minor, 92 bpm, sparse and icy.
 *
 * High broken chords over one bass note a bar, with a lot of air in the tune.
 * It opens on The Damp Cellar's motif (c#-b-a-b-c#, down to f#) stretched over
 * two bars. No drums are heard until B, the warmest stretch; they stay for the
 * return and leave again in the outro, so the loop comes back to silence.
 */

import { arpLine, bassLine, chart, drums, melody, type DrumPattern } from '../notation.ts'
import { arrange, type Song } from '../song.ts'

const INTRO = chart('F#madd9 Dmaj7 Bm C#')
const A = chart('F#madd9 F#madd9 Bm C# F#madd9 A Bm C#')
const B = chart('Dmaj7 E A F#m Dmaj7 E C#sus4 C#')
const OUTRO = chart('F#madd9 F#madd9 Bm C#')

const ICE = [0, 2, 8, 2]

const PULSE: DrumPattern = {
  kick: 'X.......x.......',
  snare: '............o...',
  hat: '..o...o...o...o.',
}
const PULSE_FULL: DrumPattern = {
  kick: 'X.......x.x.....',
  snare: '........x.......',
  hat: '..o...o...o...x.',
}
const SWELL: DrumPattern = {
  kick: 'X.......x.......',
  snare: '........o.o.xxXX',
  hat: '..o...o.........',
}

export function cold(): Song {
  return arrange({ id: 'cold', title: 'The Cold Store', bpm: 92 }, [
    {
      name: 'intro',
      bars: 4,
      harmony: arpLine(INTRO, ICE, 2, 78, 0.38, 0.4),
      bass: bassLine(INTRO, 'R...............', 38, 0.7),
    },
    {
      name: 'a',
      bars: 8,
      lead: melody(
        `c#6:6 b5:2 a5:4 b5:4 | c#6:8 f#5:8 | r:4 d5:4 f#5:4 b5:4 | g#5:8 f5:8 |
         r:4 c#5:4 f#5:4 a5:4 | ~c#6:12 a5:4 | b5:4 a5:4 f#5:4 d5:4 | f5:8 g#5:4 c#6:4`,
        0.85,
      ),
      harmony: arpLine(A, ICE, 2, 78, 0.4, 0.4),
      bass: bassLine(A, 'R...........O...', 38, 0.85, B[0][0]),
    },
    {
      name: 'b',
      bars: 8,
      lead: melody(
        `f#5:4 a5:4 d6:6 e6:2 | b5:4 g#5:4 e5:8 | e5:4 a5:4 c#6:6 b5:2 | a5:8 f#5:8 |
         a5:4 d6:4 f#6:6 e6:2 | e6:4 b5:4 g#5:8 | f#5:4 g#5:4 c#6:8 | f5:4 g#5:4 c#6:4 r:4`,
        0.9,
      ),
      harmony: arpLine(B, [0, 1, 2, 1], 4, 66, 0.38, 0.6),
      bass: bassLine(B, 'R.......F...O...', 38, 0.9, A[0][0]),
      drums: drums([PULSE, PULSE, PULSE, PULSE, PULSE, PULSE, PULSE, SWELL]),
    },
    {
      name: 'return',
      bars: 8,
      lead: melody(
        `c#6:4 c#6:2 b5:2 a5:4 b5:4 | c#6:4 e6:4 f#6:8 | r:4 f#6:4 d6:4 b5:4 | g#5:4 c#6:4 f5:8 |
         f#5:4 g#5:4 a5:4 c#6:4 | ~f#6:12 c#6:4 | d6:4 b5:4 a5:4 f#5:4 | g#5:8 f5:8`,
        0.9,
      ),
      harmony: arpLine(A, ICE, 2, 78, 0.42, 0.4),
      bass: bassLine(A, 'R.......F...O...', 38, 0.9, OUTRO[0][0]),
      drums: drums([
        { ...PULSE_FULL, crash: 'x...............' },
        PULSE_FULL,
        PULSE_FULL,
        PULSE_FULL,
        PULSE_FULL,
        PULSE_FULL,
        PULSE_FULL,
        SWELL,
      ]),
    },
    {
      name: 'outro',
      bars: 4,
      lead: melody('c#5:6 b4:2 a4:4 b4:4 | c#5:8 f#4:8 | r:16 | r:16', 0.72),
      harmony: arpLine(OUTRO, ICE, 2, 78, 0.36, 0.4),
      bass: bassLine(OUTRO, 'R...............', 38, 0.7, INTRO[0][0]),
      drums: drums([{ hat: '....o.......o...' }, { hat: '....o.......o...' }, {}, {}]),
    },
  ])
}
