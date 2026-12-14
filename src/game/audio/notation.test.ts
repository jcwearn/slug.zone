import { describe, expect, it } from 'vitest'
import { bassLine, chart, drums, melody, midi, midiToHz, offbeats } from './notation.ts'

describe('melody strings', () => {
  it('reads pitch, carried length, rest, slide and accent', () => {
    expect(melody('c4:2 d4 r:4 ~e4:8!', 0.8)).toEqual({
      bars: 1,
      events: [
        { step: 0, pitch: 60, length: 2, velocity: 0.8 },
        { step: 2, pitch: 62, length: 2, velocity: 0.8 },
        { step: 8, pitch: 64, length: 8, velocity: 0.8 * 1.15, slide: true },
      ],
    })
  })

  it('refuses a bar that does not add up to sixteen', () => {
    expect(() => melody('c4:16 | c4:8 d4:4', 0.8)).toThrow('bar 2 adds up to 12')
    expect(() => melody('c4:16 d4:2', 0.8)).toThrow('bar 1 adds up to 18')
  })

  it('refuses a token it cannot read', () => {
    expect(() => melody('h4:16', 0.8)).toThrow('bad token h4:16')
  })
})

describe('patterns', () => {
  it('refuses a drum or bass pattern that is not sixteen steps', () => {
    expect(() => drums([{ kick: 'X...X...X...X..' }])).toThrow('pattern is 15 steps')
    expect(() => bassLine(chart('Am'), 'R...R...R...R....', 40, 1)).toThrow('pattern is 17 steps')
  })

  it('stabs a chord on the off-beats, third then fifth', () => {
    const notes = offbeats(chart('Am'), midi('a3'), 1).events
    expect(notes.map((n) => [n.step, n.pitch])).toEqual([
      [2, midi('c4')],
      [6, midi('e4')],
      [10, midi('c4')],
      [14, midi('e4')],
    ])
  })

  it('walks into the next chord from a semitone below', () => {
    const notes = bassLine(chart('Am F'), 'R.............A.', 40, 1).events
    expect(notes[1].pitch).toBe(midi('e2'))
    expect(notes[2].pitch).toBe(midi('f2'))
  })
})

describe('midiToHz', () => {
  it('puts A440 where it belongs', () => {
    expect(midiToHz(69)).toBeCloseTo(440, 6)
  })

  it('doubles an octave up', () => {
    expect(midiToHz(81)).toBeCloseTo(880, 6)
    expect(midiToHz(57)).toBeCloseTo(220, 6)
  })
})
