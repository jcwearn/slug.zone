import { STEPS_PER_BAR, type Hit, type Note, type Part } from './notation.ts'

export interface Section {
  name: string
  /** First bar of the section. */
  bar: number
  bars: number
}

export interface Song {
  id: string
  title: string
  bpm: number
  /** 0 is straight, 1 a full triplet shuffle. */
  swing: number
  /** False for a piece that plays once and stops. */
  loop: boolean
  bars: number
  sections: Section[]
  /** The tune: pulse channel one. Monophonic, like every channel here. */
  lead: Note[]
  /** Arpeggios and counter-lines: pulse channel two. */
  harmony: Note[]
  /** Triangle channel. */
  bass: Note[]
  /** Noise channel. */
  drums: Hit[]
  /** Semitone clashes that are meant, in the wording `songs.test.ts` reports. */
  allowedClashes: string[]
}

/** One section as it is written. A missing channel is silent. */
export interface SectionScore {
  name: string
  bars: number
  lead?: Part<Note>
  harmony?: Part<Note>
  bass?: Part<Note>
  drums?: Part<Hit>
}

/** Lay the sections end to end. */
export function arrange(
  about: {
    id: string
    title: string
    bpm: number
    swing?: number
    loop?: boolean
    allowedClashes?: string[]
  },
  scores: SectionScore[],
): Song {
  const song: Song = {
    ...about,
    swing: about.swing ?? 0,
    loop: about.loop ?? true,
    allowedClashes: about.allowedClashes ?? [],
    bars: 0,
    sections: [],
    lead: [],
    harmony: [],
    bass: [],
    drums: [],
  }

  for (const score of scores) {
    const offset = song.bars * STEPS_PER_BAR
    const place = <T extends { step: number }>(into: T[], channel: string, part?: Part<T>) => {
      if (!part) return
      // A short part would leave a hole and a long one would play over the next
      // section, and neither is audible until that bar comes round.
      if (part.bars !== score.bars) {
        throw new Error(`${score.name} ${channel} is ${part.bars} bars, not ${score.bars}`)
      }
      for (const event of part.events) into.push({ ...event, step: event.step + offset })
    }
    place(song.lead, 'lead', score.lead)
    place(song.harmony, 'harmony', score.harmony)
    place(song.bass, 'bass', score.bass)
    place(song.drums, 'drums', score.drums)
    song.sections.push({ name: score.name, bar: song.bars, bars: score.bars })
    song.bars += score.bars
  }

  return song
}

/**
 * Where a step is played once shuffled, still in sixteenths: the off-beat
 * eighth moves towards the last triplet and the sixteenth after it moves half
 * as far. Beats stay put, so bars and loop points do too.
 */
export function swung(step: number, swing: number): number {
  const inBeat = step % 4
  const late = inBeat === 2 ? (swing * 2) / 3 : inBeat === 3 ? swing / 3 : 0
  return step + late
}

/** Seconds per sixteenth. */
export const stepSeconds = (bpm: number): number => 60 / bpm / 4

/** How long one time round takes. */
export const songSeconds = (song: Song): number => song.bars * STEPS_PER_BAR * stepSeconds(song.bpm)
