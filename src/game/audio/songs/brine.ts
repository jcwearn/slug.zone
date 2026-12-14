/**
 * The Brine Vats -- E1M3. D dorian, 108 bpm, shuffled.
 *
 * The bass walks a note a beat under everything. The tune opens on The Damp
 * Cellar's motif (a-g-f-g-a, down to d), slowed to a swung stroll; B trades
 * the bubbling arpeggios for two long notes a bar, and the coda takes the
 * motif down an octave before the loop.
 */

import { arpLine, bassLine, chart, drums, melody, type DrumPattern } from '../notation.ts'
import { arrange, type Song } from '../song.ts'

const INTRO = chart('Dm7 G7 Dm7 A7')
const A = chart('Dm7 G7 Dm7 G7 Bbmaj7 Am7 Gm7 A7')
const B = chart('Fmaj7 Em7 Dm7 Cmaj7 Bbmaj7 Am7 E7 A7')
const CODA = chart('Dm7 G7 F A7 Dm7 G7 Em7 A7')

// The approach is only the last off-beat, so the shuffle leans it into the bar.
const WALK = 'R...T...F...T.A.'
const BUBBLES = [0, 1, 2, 3, 8, 3, 2, 1]

const GROOVE: DrumPattern = {
  kick: 'X.......x.x.....',
  snare: '........X.......',
  hat: 'x.o.x.o.x.o.x.o.',
}
const GROOVE_OPEN: DrumPattern = {
  kick: 'X.......x.x.....',
  snare: '........X.......',
  hat: 'x.o.x.o.x.o.x...',
  open: '..............o.',
}
const FILL: DrumPattern = {
  kick: 'X.......x.......',
  snare: '........X...x.xX',
  hat: 'x.o.x.o.x.o.....',
}
const RIDE: DrumPattern = {
  kick: 'X.........x.....',
  snare: '....o.......X...',
  hat: 'o...x.o.o...x.o.',
}
const crashing = (pattern: DrumPattern): DrumPattern => ({ ...pattern, crash: 'X...............' })

/** The walk's off-beat, a semitone below the next root, under a note still held. */
const WALK_INS = [
  'bar 13 beat 4.5: lead E5 / bass D#2',
  'bar 14 beat 4.5: lead D5 / bass C#2',
  'bar 15 beat 4.5: lead C5 / bass B2',
  'bar 17 beat 4.5: harmony A4 / bass G#2',
  'bar 18 beat 4.5: lead E5 / bass D#2',
  'bar 26 beat 4.5: lead G5 / bass F#2',
  'bar 27 beat 4.5: lead G5 / bass G#2',
  'bar 34 beat 4.5: lead D5 / bass D#2',
]
/** Bbmaj7's own major seventh, arpeggiated over its root. */
const CHORD_TONES = ['bar 25 beat 1.5: harmony A4 / bass A#2']

const verse = () =>
  drums([crashing(GROOVE), GROOVE_OPEN, GROOVE, GROOVE_OPEN, GROOVE, GROOVE_OPEN, GROOVE, FILL])

export function brine(): Song {
  const about = { id: 'brine', title: 'The Brine Vats', bpm: 108, swing: 0.55 }
  return arrange({ ...about, allowedClashes: [...WALK_INS, ...CHORD_TONES] }, [
    {
      name: 'intro',
      bars: 4,
      lead: melody('r:16 | r:16 | r:16 | r:8 a4:2 c#5:2 e5:2 g5:2', 0.8),
      harmony: arpLine(INTRO, BUBBLES, 2, 55, 0.32, 0.5),
      bass: bassLine(INTRO, WALK, 38, 0.9, A[0][0]),
      drums: drums([
        {},
        {},
        { hat: 'x.o.x.o.x.o.x.o.' },
        { kick: 'x.......x.......', snare: '............x.xX', hat: 'x.o.x.o.x.o.....' },
      ]),
    },
    {
      name: 'a',
      bars: 8,
      lead: melody(
        `a5:6 g5:2 f5:2 g5:2 a5:2 d5:2 | r:2 b4:2 d5:2 f5:2 g5:8 |
         d5:3 f5:1 a5:4 ~c6:4 a5:4 | g5:2 f5:2 e5:2 d5:2 b4:8 |
         d5:4 f5:4 ~c6:8 | e5:4 g5:4 c6:4 a5:4 |
         f5:4 d5:2 bb4:2 d5:4 f5:4 | e5:2 c#5:2 a4:4 c#5:4 e5:4`,
        0.8,
      ),
      harmony: arpLine(A, BUBBLES, 2, 55, 0.42, 0.5),
      bass: bassLine(A, WALK, 38, 0.9, B[0][0]),
      drums: verse(),
    },
    {
      name: 'b',
      bars: 8,
      lead: melody(
        `c6:6 a5:2 e5:8 | b5:6 g5:2 d5:8 | a5:6 f5:2 c5:8 | g5:4 e5:4 b4:4 c5:4 |
         d5:2 f5:2 a5:4 d6:8 | c6:2 a5:2 g5:4 e5:8 | g#5:6 b5:2 d6:8 | c#6:4 a5:4 g5:4 e5:4`,
        0.82,
      ),
      harmony: melody(
        `a4:8 c5:8 | g4:8 b4:8 | f4:8 a4:8 | e4:8 g4:8 |
         f4:8 a4:8 | e4:8 c5:8 | g#4:8 b4:8 | a4:8 g4:8`,
        0.5,
      ),
      bass: bassLine(B, WALK, 38, 0.9, A[0][0]),
      drums: drums([crashing(RIDE), RIDE, RIDE, RIDE, RIDE, RIDE, RIDE, FILL]),
    },
    {
      name: 'return',
      bars: 8,
      lead: melody(
        `a5:4 a5:2 g5:2 f5:2 g5:2 a5:2 d6:2 | r:2 d5:2 f5:2 b5:2 ~g5:8 |
         d5:2 e5:2 f5:2 g5:2 a5:2 c6:2 d6:4 | d6:2 b5:2 g5:2 f5:2 d5:8 |
         c6:4 d6:4 ~f6:8 | e6:4 c6:4 a5:4 g5:4 |
         bb5:4 g5:2 f5:2 d5:4 g5:4 | a5:2 g5:2 e5:4 c#5:4 a4:4`,
        0.85,
      ),
      harmony: arpLine(A, [8, 3, 2, 1, 0, 1, 2, 3], 2, 55, 0.45, 0.5),
      bass: bassLine(A, WALK, 38, 0.9, CODA[0][0]),
      drums: verse(),
    },
    {
      name: 'coda',
      bars: 8,
      lead: melody(
        `a4:6 g4:2 f4:2 g4:2 a4:2 d4:2 | r:2 b4:2 d5:2 f5:2 g5:8 |
         a5:6 g5:2 f5:2 g5:2 a5:2 d5:2 | c#5:4 e5:4 g5:4 a5:4 |
         f5:4 a5:4 d6:8 | b5:4 g5:4 d5:8 |
         g5:4 e5:4 b4:4 d5:4 | c#5:4 e5:4 a5:4 r:4`,
        0.8,
      ),
      harmony: arpLine(CODA, BUBBLES, 2, 55, 0.4, 0.5),
      bass: bassLine(CODA, WALK, 38, 0.9, INTRO[0][0]),
      drums: verse(),
    },
  ])
}
