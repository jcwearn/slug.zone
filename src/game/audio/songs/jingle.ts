/**
 * The level-clear jingle: two bars at 160, three seconds, played once over the
 * tally. The Damp Cellar's motif hurried up, landing on A major instead of A
 * minor.
 */

import { drums, melody } from '../notation.ts'
import { arrange, type Song } from '../song.ts'

export function jingle(): Song {
  const about = { id: 'clear', title: 'Level Clear', bpm: 160, loop: false }
  return arrange(about, [
    {
      name: 'fanfare',
      bars: 2,
      lead: melody('e5:2 d5:2 c5:2 d5:2 e5:4 a5:4 | ~c#6:10! r:6', 0.85),
      harmony: melody('c5:4 a4:4 c5:4 c5:4 | a4:2 c#5:2 e5:2 a5:4 r:6', 0.45),
      bass: melody('a2:4 c3:4 a2:4 e2:4 | a2:10 r:6', 0.9),
      drums: drums([
        { kick: 'x...x...x...x...', snare: '............xxXX', hat: 'x.x.x.x.x.x.....' },
        { kick: 'X...............', crash: 'X...............' },
      ]),
    },
  ])
}
