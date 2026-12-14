import type { Song } from '../song.ts'
import { brine } from './brine.ts'
import { cellar } from './cellar.ts'
import { cold } from './cold.ts'
import { ending } from './ending.ts'
import { jingle } from './jingle.ts'
import { matriarch } from './matriarch.ts'
import { nest } from './nest.ts'
import { sorting } from './sorting.ts'

/** Keyed by the `music` id a level names, or the one `cue.ts` asks for. */
export const SONGS: Record<string, () => Song> = {
  cellar,
  sorting,
  brine,
  cold,
  nest,
  matriarch,
  clear: jingle,
  ending,
}

export const songFor = (id: string): Song | undefined => SONGS[id]?.()
