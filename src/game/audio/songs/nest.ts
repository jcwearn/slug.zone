/**
 * The Nest -- E1M5. C minor (harmonic), 150 bpm, the last push.
 *
 * Sixteenth arpeggios and an octave bass that never stop for long. It opens on
 * The Damp Cellar's motif (g-f-eb-f-g, down to c) as a driving syncopation, A
 * comes back an octave up, B holds long notes over half time, the break drops
 * to the motif alone and rolls back up, and the last section states it at the
 * top of the range.
 */

import { arpLine, bassLine, chart, drums, melody, type DrumPattern } from '../notation.ts'
import { arrange, type Song } from '../song.ts'

const INTRO = chart('Cm Cm Ab G')
const A = chart('Cm Ab Bb G Cm Ab Fm G')
const B = chart('Fm Cm Db Ab Fm Cm Ab G')
const BREAK = chart('Cm Cm G G')
const LAST = chart('Cm Cm Ab Bb Cm Ab Fm G')

const DRIVE = 'R.O.R.O.R.O.R.A.'
const SPIN = [0, 2, 8, 2]

const GROOVE: DrumPattern = {
  kick: 'X.....x.X.....x.',
  snare: '....X.......X...',
  hat: 'x.x.x.x.x.x.x.x.',
}
const GROOVE_OPEN: DrumPattern = {
  kick: 'X.....x.X.x...x.',
  snare: '....X.......X...',
  hat: 'x.x.x.x.x.x.x...',
  open: '..............x.',
}
const FILL: DrumPattern = {
  kick: 'X.....x.X.......',
  snare: '....X.......XxXX',
  hat: 'x.x.x.x.x.x.....',
}
const HALF: DrumPattern = {
  kick: 'X.....x...x.....',
  snare: '........X.......',
  hat: 'x.o.x.o.x.o.x.o.',
}
const crashing = (pattern: DrumPattern): DrumPattern => ({ ...pattern, crash: 'X...............' })

/** The bass's last eighth, a semitone below the next root, under a held note. */
const WALK_INS = ['bar 46 beat 4.5: lead D#6 / bass E2', 'bar 47 beat 4.5: lead F5 / bass F#2']

const verse = (groove: DrumPattern, other: DrumPattern = groove) =>
  drums([crashing(groove), other, groove, other, crashing(groove), other, groove, FILL])

export function nest(): Song {
  const about = { id: 'nest', title: 'The Nest', bpm: 150, allowedClashes: WALK_INS }
  return arrange(about, [
    {
      name: 'intro',
      bars: 4,
      lead: melody('r:16 | r:16 | r:16 | r:8 g4:2 b4:2 d5:2 f5:2', 0.82),
      harmony: arpLine(INTRO, SPIN, 1, 48, 0.3, 0.55),
      bass: bassLine(INTRO, 'R.R.R.R.R.R.R.R.', 36, 0.9, A[0][0]),
      drums: drums([
        { kick: 'x...x...x...x...' },
        { kick: 'x...x...x...x...', hat: 'x.x.x.x.x.x.x.x.' },
        { kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
        { kick: 'x...x...x...x...', snare: 'o.o.o.o.xxxxXXXX' },
      ]),
    },
    {
      name: 'a',
      bars: 8,
      lead: melody(
        `g5:3! f5:3 eb5:2 f5:3 g5:3 c5:2 | eb5:4 c5:6 bb4:2 c5:2 eb5:2 |
         d5:4 f5:6 bb5:4 ab5:2 | g5:8 b4:4 d5:4 |
         c5:4! ~g5:6 f5:2 eb5:2 f5:2 | ab5:4 ~c6:6 bb5:2 ab5:2 g5:2 |
         f5:4 ab5:4 c6:6 bb5:2 | b5:4 g5:2 f5:2 d5:4 b4:4`,
        0.82,
      ),
      harmony: arpLine(A, SPIN, 1, 48, 0.38, 0.55),
      bass: bassLine(A, DRIVE, 36, 0.9),
      drums: verse(GROOVE),
    },
    {
      name: 'a-climb',
      bars: 8,
      lead: melody(
        `g5:3! f5:3 eb5:2 f5:3 g5:3 c6:2 | c6:4 ab5:6 g5:2 ab5:2 c6:2 |
         d6:4 bb5:6 f5:4 bb5:2 | d6:8 b5:4 g5:4 |
         c6:4! ~g6:6 f6:2 eb6:2 f6:2 | eb6:4 c6:6 bb5:2 ab5:2 c6:2 |
         f6:4 eb6:4 c6:6 ab5:2 | g5:4 b5:4 d6:4 g6:4`,
        0.82,
      ),
      harmony: arpLine(A, SPIN, 1, 48, 0.4, 0.55),
      bass: bassLine(A, DRIVE, 36, 0.9, B[0][0]),
      drums: verse(GROOVE, GROOVE_OPEN),
    },
    {
      name: 'b',
      bars: 8,
      lead: melody(
        `f5:8 ab5:8 | g5:8 eb5:8 | f5:4 ab5:4 db6:8 | c6:12 ab5:4 |
         ab5:8 c6:8 | eb6:8 c6:8 | c6:4 bb5:4 ab5:4 g5:4 | b5:8 d6:8`,
        0.85,
      ),
      harmony: arpLine(B, [0, 1, 2, 1], 2, 55, 0.38, 0.6),
      bass: bassLine(B, 'R.......R...F...', 36, 0.9, BREAK[0][0]),
      drums: drums([crashing(HALF), HALF, HALF, HALF, HALF, HALF, HALF, FILL]),
    },
    {
      name: 'break',
      bars: 4,
      lead: melody(
        `g4:3 f4:3 eb4:2 f4:3 g4:3 c4:2 | r:16 |
         d5:3 c5:3 b4:2 c5:3 d5:3 g4:2 | g4:2 b4:2 d5:2 f5:2 g5:2 b5:2 d6:2 g6:2`,
        0.7,
      ),
      bass: bassLine(BREAK, 'R.......R.......', 36, 0.85, A[0][0]),
      drums: drums([
        { kick: 'x.......x.......' },
        { kick: 'x.......x.......', hat: 'o...o...o...o...' },
        { kick: 'x...x...x...x...', hat: 'x.x.x.x.x.x.x.x.' },
        { kick: 'x...x...x...x...', snare: 'o.o.o.o.xxxxXXXX' },
      ]),
    },
    {
      name: 'return',
      bars: 8,
      lead: melody(
        `g5:2! g5:1 f5:2 eb5:1 f5:2 g5:2 g5:2 c6:4 | eb6:4 c6:6 bb5:2 c6:2 eb6:2 |
         d6:4 f6:6 bb5:4 d6:2 | d6:4 b5:4 g5:4 d6:4 |
         c6:4! ~eb6:6 d6:2 c6:2 d6:2 | eb6:4 ~c6:6 bb5:2 ab5:2 c6:2 |
         f6:4 ab5:4 c6:6 f6:2 | d6:4 b5:2 ab5:2 g5:4 b4:4`,
        0.85,
      ),
      harmony: arpLine(A, [8, 2, 1, 2], 1, 48, 0.4, 0.55),
      bass: bassLine(A, DRIVE, 36, 0.9, LAST[0][0]),
      drums: verse(GROOVE_OPEN, GROOVE),
    },
    {
      name: 'last',
      bars: 8,
      lead: melody(
        `g5:3! f5:3 eb5:2 f5:3 g5:3 c5:2 | g6:3! f6:3 eb6:2 f6:3 g6:3 c6:2 |
         c6:2 eb6:2 ab5:2 c6:2 eb6:8 | d6:2 f6:2 bb5:2 d6:2 f6:8 |
         eb6:6 d6:2 c6:4 g5:4 | ab5:4 c6:4 eb6:8 |
         f6:4 eb6:2 c6:2 ab5:4 f5:4 | g5:4 b5:4 d6:2 b5:2 g5:2 d5:2`,
        0.85,
      ),
      harmony: arpLine(LAST, SPIN, 1, 60, 0.36, 0.55),
      bass: bassLine(LAST, DRIVE, 36, 0.9, INTRO[0][0]),
      drums: verse(GROOVE, GROOVE_OPEN),
    },
  ])
}
