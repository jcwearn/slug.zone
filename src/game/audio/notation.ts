/**
 * The notation songs are written in.
 *
 * Pure -- it turns text and chord charts into notes and knows nothing about
 * Tone.js, which is what lets a song be asserted as well as listened to. Every
 * helper returns whole bars counted from zero; `song.ts` places them.
 *
 * There is no randomness here or in any song: one id is one fixed piece.
 */

export const STEPS_PER_BAR = 16

export interface Note {
  /** Sixteenths from the start of the part or song. */
  step: number
  /** MIDI note number. */
  pitch: number
  /** Length in sixteenths. */
  length: number
  /** 0..1. */
  velocity: number
  /** Glide into this note from the one before. */
  slide?: boolean
}

export type DrumVoice = 'kick' | 'snare' | 'hat' | 'open' | 'crash'

export interface Hit {
  step: number
  voice: DrumVoice
  velocity: number
}

export interface Part<T> {
  bars: number
  events: T[]
}

const SEMITONES: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
const bend = (accidental: string | undefined) =>
  accidental === '#' ? 1 : accidental === 'b' ? -1 : 0

/** `c4` is middle C, MIDI 60. */
export function midi(name: string): number {
  const match = /^([a-g])(#|b)?(\d)$/.exec(name)
  if (!match) throw new Error(`bad note ${name}`)
  return SEMITONES[match[1]] + bend(match[2]) + (Number(match[3]) + 1) * 12
}

/** Equal temperament, A440. */
export const midiToHz = (pitch: number): number => 440 * Math.pow(2, (pitch - 69) / 12)

/**
 * A tune as text: `e5:3 d5:1 r:4 ~c6:8! | ...`.
 *
 * Each token is pitch:length in sixteenths, and a length carries over to the
 * tokens after it. `r` rests, `~` slides into the note, `!` accents it. Every
 * bar has to add up to sixteen, so a mistyped length fails at the bar it is in
 * instead of shifting the rest of the song.
 */
export function melody(source: string, velocity: number): Part<Note> {
  const bars = source
    .split('|')
    .map((bar) => bar.trim())
    .filter(Boolean)
  const events: Note[] = []
  let length = 4

  bars.forEach((bar, index) => {
    const start = index * STEPS_PER_BAR
    let at = start
    for (const token of bar.split(/\s+/)) {
      const match = /^(~)?(r|[a-g][#b]?\d)(?::(\d+))?(!)?$/.exec(token)
      if (!match) throw new Error(`bad token ${token}`)
      const [, slide, name, written, accent] = match
      if (written) length = Number(written)
      if (name !== 'r') {
        const note: Note = {
          step: at,
          pitch: midi(name),
          length,
          velocity: accent ? Math.min(1, velocity * 1.15) : velocity,
        }
        if (slide) note.slide = true
        events.push(note)
      }
      at += length
    }
    if (at - start !== STEPS_PER_BAR) {
      throw new Error(`bar ${index + 1} adds up to ${at - start}: ${bar}`)
    }
  })

  return { bars: bars.length, events }
}

export interface Chord {
  /** Pitch class, 0 is C. */
  root: number
  /** Semitones above the root. */
  tones: number[]
}

const QUALITIES: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '7': [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  madd9: [0, 3, 7, 14],
  maj7: [0, 4, 7, 11],
  sus4: [0, 5, 7],
  dim: [0, 3, 6],
}

export function chord(name: string): Chord {
  const match = /^([A-G])(#|b)?(.*)$/.exec(name)
  if (!match || !(match[3] in QUALITIES)) throw new Error(`bad chord ${name}`)
  const root = (SEMITONES[match[1].toLowerCase()] + bend(match[2]) + 12) % 12
  return { root, tones: QUALITIES[match[3]] }
}

/** One entry per bar; `Dm,E` splits a bar into two halves. */
export const chart = (source: string): Chord[][] =>
  source
    .split(/\s+/)
    .filter(Boolean)
    .map((bar) => bar.split(',').map(chord))

const chordAt = (bar: Chord[], step: number): Chord =>
  bar.length > 1 && step >= STEPS_PER_BAR / 2 ? bar[1] : bar[0]

/** The chord's root, at or just above `floor`. */
const rootAbove = (c: Chord, floor: number): number => floor + ((c.root - floor + 120) % 12)

const checkPattern = (pattern: string): void => {
  if (pattern.length !== STEPS_PER_BAR) {
    throw new Error(`pattern is ${pattern.length} steps, not ${STEPS_PER_BAR}: ${pattern}`)
  }
}

/**
 * A bass line from a chord chart and a sixteen-step pattern per bar.
 *
 * `R` root, `O` octave, `F` fifth, `T` third, `A` a semitone below the next
 * bar's root (the walk into it), `.` holds the note before, `-` rests. An array
 * of patterns is used bar by bar and repeats. `then` is the chord after the
 * last bar, which the final `A` walks towards.
 */
export function bassLine(
  chords: Chord[][],
  pattern: string | string[],
  floor: number,
  velocity: number,
  then: Chord = chords[0][0],
): Part<Note> {
  const events: Note[] = []

  chords.forEach((bar, index) => {
    const steps = Array.isArray(pattern) ? pattern[index % pattern.length] : pattern
    checkPattern(steps)
    const next = chords[index + 1]?.[0] ?? then
    let held: Note | null = null

    for (let step = 0; step < STEPS_PER_BAR; step++) {
      const symbol = steps[step]
      if (symbol === '.') {
        if (held) held.length++
        continue
      }
      held = null
      if (symbol === '-') continue

      const current = chordAt(bar, step)
      const root = rootAbove(current, floor)
      let pitch: number
      if (symbol === 'R') pitch = root
      else if (symbol === 'O') pitch = root + 12
      else if (symbol === 'F') pitch = root + 7
      else if (symbol === 'T') pitch = root + current.tones[1]
      else if (symbol === 'A') pitch = rootAbove(next, floor) - 1
      else throw new Error(`bad bass symbol ${symbol}`)

      held = {
        step: index * STEPS_PER_BAR + step,
        pitch,
        length: 1,
        velocity: step % 4 === 0 ? velocity : velocity * 0.85,
      }
      events.push(held)
    }
  })

  return { bars: chords.length, events }
}

/**
 * A broken chord, cycling `order` every `every` steps.
 *
 * `order` indexes into the chord's tones; 8 and up mean an octave higher.
 * `gate` is how much of each slot sounds.
 */
export function arpLine(
  chords: Chord[][],
  order: number[],
  every: number,
  floor: number,
  velocity: number,
  gate = 0.55,
): Part<Note> {
  const events: Note[] = []

  chords.forEach((bar, index) => {
    for (let step = 0, k = 0; step < STEPS_PER_BAR; step += every, k++) {
      const current = chordAt(bar, step)
      const tone = order[k % order.length]
      const interval =
        tone >= 8 ? 12 + current.tones[tone - 8] : current.tones[tone % current.tones.length]
      events.push({
        step: index * STEPS_PER_BAR + step,
        pitch: rootAbove(current, floor) + interval,
        length: every * gate,
        velocity,
      })
    }
  })

  return { bars: chords.length, events }
}

/** Short stabs on the off-beats, alternating the chord's third and fifth. */
export function offbeats(chords: Chord[][], floor: number, velocity: number): Part<Note> {
  const events: Note[] = []

  chords.forEach((bar, index) => {
    for (const [k, step] of [2, 6, 10, 14].entries()) {
      const current = chordAt(bar, step)
      events.push({
        step: index * STEPS_PER_BAR + step,
        pitch: rootAbove(current, floor) + current.tones[k % 2 === 0 ? 1 : 2],
        length: 1,
        velocity,
      })
    }
  })

  return { bars: chords.length, events }
}

/** One bar of drums: sixteen characters a voice. `X` accent, `x` hit, `o` soft. */
export type DrumPattern = Partial<Record<DrumVoice, string>>

const STRENGTH: Record<string, number> = { X: 1, x: 0.8, o: 0.45 }

export function drums(bars: DrumPattern[]): Part<Hit> {
  const events: Hit[] = []

  bars.forEach((pattern, bar) => {
    for (const [voice, steps] of Object.entries(pattern) as [DrumVoice, string][]) {
      checkPattern(steps)
      for (let step = 0; step < STEPS_PER_BAR; step++) {
        const symbol = steps[step]
        if (symbol === '.') continue
        if (!(symbol in STRENGTH)) throw new Error(`bad drum symbol ${symbol}`)
        events.push({ step: bar * STEPS_PER_BAR + step, voice, velocity: STRENGTH[symbol] })
      }
    }
  })

  events.sort((a, b) => a.step - b.step)
  return { bars: bars.length, events }
}
