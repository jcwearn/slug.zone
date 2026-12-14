import type { Song } from '../song.ts'
import { cellar } from './cellar.ts'

/** Keyed by the `music` id a level names. */
export const SONGS: Record<string, () => Song> = { cellar }

export const songFor = (id: string): Song | undefined => SONGS[id]?.()
