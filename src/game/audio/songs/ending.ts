/**
 * Daylight -- the end of the episode. A minor opening into C major, 96 bpm.
 *
 * The Damp Cellar's motif at walking pace, then the same key's sunny side, the
 * motif again, and a close on A major before it loops.
 */

import { arpLine, bassLine, chart, drums, melody, type DrumPattern } from '../notation.ts'
import { arrange, type Song } from '../song.ts'

const A = chart('Am Am F G C G F E')
const B = chart('C G Am Em F C Dm G')
const CODA = chart('F G A A')

const SOFT: DrumPattern = { kick: 'x...............', hat: 'o...o...o...o...' }
const WALKING: DrumPattern = {
  kick: 'x.......x.......',
  snare: '........x.......',
  hat: 'x.o.x.o.x.o.x.o.',
}

export function ending(): Song {
  const about = { id: 'ending', title: 'Daylight', bpm: 96 }
  return arrange(about, [
    {
      name: 'a',
      bars: 8,
      lead: melody(
        `e5:6 d5:2 c5:4 d5:4 | e5:8 a4:8 | f5:6 g5:2 d5:4 c5:4 | d5:8 g4:8 |
         e5:6 d5:2 c5:4 d5:4 | g5:8 d5:8 | a5:6 g5:2 f5:4 c5:4 | e5:8 g#4:4 b4:4`,
        0.75,
      ),
      harmony: arpLine(A, [0, 1, 2, 8], 2, 57, 0.3, 0.8),
      bass: bassLine(A, 'R.......F.......', 40, 0.85, B[0][0]),
      drums: drums([SOFT, SOFT, SOFT, SOFT, SOFT, SOFT, SOFT, SOFT]),
    },
    {
      name: 'b',
      bars: 8,
      lead: melody(
        `g5:4 e5:4 c6:8 | b5:4 g5:4 d5:8 | c6:4 a5:4 e5:8 | g5:4 b4:4 e5:8 |
         a5:4 c6:4 f5:8 | g5:4 e5:4 c5:8 | f5:4 a5:4 d6:8 | d6:4 b5:4 g5:8`,
        0.8,
      ),
      harmony: arpLine(B, [0, 1, 2, 1], 2, 57, 0.36, 0.7),
      bass: bassLine(B, 'R...F...O...F...', 40, 0.85, A[0][0]),
      drums: drums([WALKING, WALKING, WALKING, WALKING, WALKING, WALKING, WALKING, WALKING]),
    },
    {
      name: 'return',
      bars: 8,
      lead: melody(
        `e5:4 e5:2 d5:2 c5:2 d5:2 e5:4 | a4:4 c5:4 e5:4 a5:4 | f5:4 a5:4 c6:8 | b5:4 a5:4 g5:4 d5:4 |
         e5:4 g5:4 c6:8 | b5:4 d6:4 g5:8 | a5:4 f5:4 c5:4 f5:4 | e5:4 g#5:4 b5:8`,
        0.82,
      ),
      harmony: arpLine(A, [8, 2, 1, 2], 2, 57, 0.36, 0.7),
      bass: bassLine(A, 'R...F...O...F...', 40, 0.85, CODA[0][0]),
      drums: drums([WALKING, WALKING, WALKING, WALKING, WALKING, WALKING, WALKING, WALKING]),
    },
    {
      name: 'coda',
      bars: 4,
      lead: melody('a5:8 c6:8 | b5:8 d6:8 | ~c#6:16 | r:4 e5:4 a4:8', 0.78),
      harmony: arpLine(CODA, [0, 1, 2, 8], 2, 57, 0.32, 0.8),
      bass: bassLine(CODA, 'R...............', 40, 0.85),
      drums: drums([
        { kick: 'X...............', crash: 'X...............' },
        SOFT,
        { kick: 'X...............', crash: 'X...............' },
        {},
      ]),
    },
  ])
}
