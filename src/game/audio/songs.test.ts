import { describe, expect, it } from 'vitest'
import { midi, STEPS_PER_BAR, type Note } from './notation.ts'
import { arrange, songSeconds, swung, type Song } from './song.ts'
import { songFor, SONGS } from './songs/index.ts'
import { cellar } from './songs/cellar.ts'
import { LEVELS } from '../world/levels/index.ts'

/** The Damp Cellar's opening, which the episode's other songs take up. */
const cellarOpening = inSection(cellar(), cellar().lead, 'a').slice(0, 6)
const degrees = (notes: Note[], tonic: number) => notes.map((n) => (n.pitch - tonic + 120) % 12)
const rhythm = (notes: Note[]) => notes.map((n) => n.length).join()
const motif = degrees(cellarOpening, midi('a4'))

/** Every place a tune states that opening, in the key on `tonic`. */
const statements = (song: Song, tonic: number) =>
  song.lead
    .map((_, i) => song.lead.slice(i, i + cellarOpening.length))
    .filter((run) => degrees(run, tonic).join() === motif.join())

/**
 * The songs, asserted: that they are put together soundly; for each level's song
 * its tempo, length, contrast and the episode's shared motif; for the boss theme,
 * jingle and ending what the plan asked of them; and for The Damp
 * Cellar its sections, where the drums arrive and thin out, and how the tune
 * states itself and comes back.
 *
 * Whether any of it is good is not something a test can tell you.
 */

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const name = (pitch: number) => NAMES[pitch % 12] + (Math.floor(pitch / 12) - 1)

/** Long enough for the ear to hear a rub as wrong, not as passing: a quarter. */
const HELD = 4

/**
 * Pairs of notes on different channels that sound together a semitone apart
 * (at any octave) while at least one of them is held. A mistyped sharp or flat
 * shows up here.
 */
function clashes(song: Song): string[] {
  const channels = [
    ['lead', song.lead],
    ['harmony', song.harmony],
    ['bass', song.bass],
  ] as const
  const found: string[] = []
  channels.forEach(([aName, a], i) => {
    for (const [bName, b] of channels.slice(i + 1)) {
      for (const x of a) {
        for (const y of b) {
          const from = Math.max(x.step, y.step)
          if (from >= Math.min(x.step + x.length, y.step + y.length)) continue
          if (Math.max(x.length, y.length) < HELD) continue
          const apart = (((x.pitch - y.pitch) % 12) + 12) % 12
          if (apart !== 1 && apart !== 11) continue
          const bar = Math.floor(from / STEPS_PER_BAR) + 1
          const beat = (from % STEPS_PER_BAR) / 4 + 1
          found.push(
            `bar ${bar} beat ${beat}: ${aName} ${name(x.pitch)} / ${bName} ${name(y.pitch)}`,
          )
        }
      }
    }
  })
  return found
}

/** Notes or hits falling inside a named section. */
function inSection<T extends { step: number }>(song: Song, events: T[], section: string): T[] {
  const found = song.sections.find((s) => s.name === section)
  if (!found) throw new Error(`no section ${section}`)
  const from = found.bar * STEPS_PER_BAR
  const to = from + found.bars * STEPS_PER_BAR
  return events.filter((e) => e.step >= from && e.step < to)
}

describe.each(Object.entries(SONGS))('the song %s', (id, make) => {
  const song = make()

  it('is filed under its own id', () => {
    expect(song.id).toBe(id)
  })

  it('is the same piece every time', () => {
    expect(make()).toEqual(make())
  })

  it.runIf(song.loop)('runs over a minute before it comes round', () => {
    expect(songSeconds(song)).toBeGreaterThan(60)
  })

  it('covers every bar with a section, back to back and in order', () => {
    let bar = 0
    for (const section of song.sections) {
      expect(section.bar, `${section.name} does not follow the last`).toBe(bar)
      bar += section.bars
    }
    expect(bar, 'sections do not add up to the whole song').toBe(song.bars)
  })

  it('never asks a channel for two notes at once', () => {
    // Each channel is a single voice: an overlap cuts a note off or drops it.
    for (const channel of ['lead', 'harmony', 'bass'] as const) {
      const notes = [...song[channel]].sort((a, b) => a.step - b.step)
      for (let i = 1; i < notes.length; i++) {
        const before = notes[i - 1]
        expect(notes[i].step, `two ${channel} notes on one step`).toBeGreaterThan(before.step)
        expect(
          before.step + before.length,
          `${channel} note at step ${before.step} overruns the next`,
        ).toBeLessThanOrEqual(notes[i].step)
      }
    }
  })

  it('stays inside its own length', () => {
    const end = song.bars * STEPS_PER_BAR
    for (const note of [...song.lead, ...song.harmony, ...song.bass]) {
      expect(note.step + note.length, 'note runs past the end').toBeLessThanOrEqual(end)
    }
    for (const hit of song.drums) expect(hit.step).toBeLessThan(end)
  })

  it('has no held semitone clash it does not mean', () => {
    const found = clashes(song)
    expect(found.filter((c) => !song.allowedClashes.includes(c))).toEqual([])
    // An allowance that no longer matches anything would hide the next one.
    expect(song.allowedClashes.filter((c) => !found.includes(c))).toEqual([])
  })
})

describe('the clash check', () => {
  const rubbing = (allowedClashes?: string[]) =>
    arrange({ id: 'x', title: 'x', bpm: 120, allowedClashes }, [
      {
        name: 'only',
        bars: 1,
        lead: { bars: 1, events: [{ step: 4, pitch: midi('f5'), length: 4, velocity: 1 }] },
        bass: { bars: 1, events: [{ step: 6, pitch: midi('e2'), length: 2, velocity: 1 }] },
      },
    ])

  it('finds a held note a semitone from the bass, octaves apart', () => {
    expect(clashes(rubbing())).toEqual(['bar 1 beat 2.5: lead F5 / bass E2'])
  })
})

describe('every level', () => {
  it.each(LEVELS.map((level) => [level.name, level.music]))('%s has its song', (_, music) => {
    expect(songFor(music)).toBeDefined()
  })
})

describe('arranging', () => {
  it('refuses a part that is not the length of its section', () => {
    expect(() =>
      arrange({ id: 'x', title: 'x', bpm: 120 }, [
        { name: 'short', bars: 8, lead: { bars: 7, events: [] } },
      ]),
    ).toThrow('short lead is 7 bars, not 8')
  })
})

describe('The Damp Cellar', () => {
  const song = cellar()
  const lead = (section: string) => inSection(song, song.lead, section)
  const pitches = (notes: Note[]) => notes.map((n) => n.pitch)
  const startOf = (section: string) =>
    song.sections.find((s) => s.name === section)!.bar * STEPS_PER_BAR
  const snaresInBar = (bar: number) =>
    song.drums
      .filter((h) => h.voice === 'snare' && Math.floor(h.step / STEPS_PER_BAR) === bar)
      .map((h) => h.step % STEPS_PER_BAR)

  it('is 48 to 56 bars at 132 and loops after 85 to 100 seconds', () => {
    expect(song.bpm).toBe(132)
    expect(song.bars).toBeGreaterThanOrEqual(48)
    expect(song.bars).toBeLessThanOrEqual(56)
    expect(songSeconds(song)).toBeGreaterThanOrEqual(85)
    expect(songSeconds(song)).toBeLessThanOrEqual(100)
  })

  it('goes intro, A, A climbing, B, breakdown, return, coda', () => {
    expect(song.sections.map((s) => s.name)).toEqual([
      'intro',
      'a',
      'a-climb',
      'b',
      'breakdown',
      'return',
      'coda',
    ])
  })

  it('holds the drums out of the first bar', () => {
    expect(song.drums.filter((h) => h.step < STEPS_PER_BAR)).toEqual([])
  })

  it('crashes on the downbeat of the sections that arrive', () => {
    const crashes = new Set(song.drums.filter((h) => h.voice === 'crash').map((h) => h.step))
    for (const section of ['a', 'a-climb', 'b', 'return', 'coda']) {
      expect(crashes.has(startOf(section)), `${section} arrives without one`).toBe(true)
    }
  })

  it('puts the backbeat on two and four through A, up to its fill', () => {
    const a = song.sections.find((s) => s.name === 'a')!
    for (let bar = a.bar; bar < a.bar + a.bars - 1; bar++) {
      expect(snaresInBar(bar), `bar ${bar + 1}`).toEqual([4, 12])
    }
  })

  it('builds into the return', () => {
    const before = startOf('return') / STEPS_PER_BAR - 1
    expect(snaresInBar(before).length).toBeGreaterThan(snaresInBar(startOf('a') / 16).length)
  })

  it('thins out for the intro and the breakdown', () => {
    const perBar = (section: string) =>
      inSection(song, song.drums, section).length /
      song.sections.find((s) => s.name === section)!.bars
    expect(perBar('intro')).toBeLessThan(perBar('a'))
    expect(perBar('breakdown')).toBeLessThan(perBar('a'))
  })

  it('opens the bass out into longer notes for B', () => {
    const mean = (section: string) => {
      const notes = inSection(song, song.bass, section)
      return notes.reduce((sum, n) => sum + n.length, 0) / notes.length
    }
    expect(mean('b')).toBeGreaterThan(mean('a'))
  })

  it('keeps the tune above the bass', () => {
    expect(Math.min(...pitches(song.lead))).toBeGreaterThan(Math.max(...pitches(song.bass)))
  })

  it('states its opening twice within A', () => {
    // Rhythm as well as pitch: the same three notes falling by at another
    // speed are a scale run, not the motif coming back.
    const phrase = lead('a').map((n) => `${n.pitch}:${n.length}`)
    const opening = phrase.slice(0, 3)
    const rest = phrase.slice(3)
    expect(rest.some((_, i) => opening.every((note, j) => rest[i + j] === note))).toBe(true)
  })

  it('climbs higher the second time round', () => {
    expect(Math.max(...pitches(lead('a-climb')))).toBeGreaterThan(Math.max(...pitches(lead('a'))))
  })

  it('peaks somewhere in the middle of the climb', () => {
    const phrase = pitches(lead('a-climb'))
    const peak = phrase.indexOf(Math.max(...phrase))
    expect(peak).toBeGreaterThan(0)
    expect(peak).toBeLessThan(phrase.length - 1)
  })

  it('brings A back changed, on the same opening note', () => {
    expect(pitches(lead('return'))).not.toEqual(pitches(lead('a')))
    expect(lead('return')[0].pitch).toBe(lead('a')[0].pitch)
  })

  it('ends at home, on A', () => {
    expect(song.lead[song.lead.length - 1].pitch % 12).toBe(midi('a4') % 12)
  })
})

/**
 * The episode was asked to sound like one soundtrack: every level's song takes
 * up the six notes The Damp Cellar opens on, in its own key and rhythm.
 */
describe('the episode', () => {
  // Tempo and key as the approved plan set them for each level.
  const PLAN = [
    { id: 'sorting', bpm: 144, tonic: 'e4' },
    { id: 'brine', bpm: 108, tonic: 'd4' },
    { id: 'cold', bpm: 92, tonic: 'f#4' },
    { id: 'nest', bpm: 150, tonic: 'c4' },
  ]

  it('gives each level its own song, The Damp Cellar first', () => {
    expect(LEVELS.map((level) => level.music)).toEqual(['cellar', ...PLAN.map((p) => p.id)])
  })

  describe.each(PLAN)('$id', ({ id, bpm, tonic }) => {
    const song = songFor(id)!
    const lead = (section: string) => inSection(song, song.lead, section)
    /** Each bar of a section's tune as pitches and rhythm, rests included. */
    const bars = (section: string) => {
      const byBar = new Map<number, string>()
      for (const n of lead(section)) {
        const bar = Math.floor(n.step / STEPS_PER_BAR)
        byBar.set(bar, `${byBar.get(bar) ?? ''} ${n.step % STEPS_PER_BAR}:${n.pitch}:${n.length}`)
      }
      return [...byBar.values()]
    }

    it('keeps its tempo and runs 60 to 100 seconds', () => {
      expect(song.bpm).toBe(bpm)
      expect(songSeconds(song)).toBeGreaterThanOrEqual(60)
      expect(songSeconds(song)).toBeLessThanOrEqual(100)
    })

    it('takes up the opening of The Damp Cellar in its own key and rhythm', () => {
      const found = statements(song, midi(tonic))
      expect(found.length).toBeGreaterThan(0)
      expect(rhythm(found[0])).not.toBe(rhythm(cellarOpening))
    })

    it('has a B section that borrows no bar from A', () => {
      const a = bars('a')
      expect(bars('b').length).toBeGreaterThan(0)
      expect(bars('b').filter((bar) => a.includes(bar))).toEqual([])
    })

    it('brings A back changed, on the same opening note', () => {
      expect(bars('return')).not.toEqual(bars('a'))
      expect(lead('return')[0].pitch).toBe(lead('a')[0].pitch)
    })
  })

  it('runs a machine groove on The Sorting Floor, chords only off the beat', () => {
    const song = songFor('sorting')!
    for (const note of inSection(song, song.harmony, 'a')) expect(note.step % 4).toBe(2)
  })

  it('shuffles The Brine Vats and no other level', () => {
    expect(LEVELS.filter((l) => songFor(l.music)!.swing > 0).map((l) => l.music)).toEqual(['brine'])
  })

  it('walks the bass under The Brine Vats, a new note on every beat', () => {
    const song = songFor('brine')!
    const notes = inSection(song, song.bass, 'a')
    const beats = notes.filter((n) => n.step % 4 === 0)
    expect(beats).toHaveLength(8 * 4)
    for (let i = 1; i < beats.length; i++) expect(beats[i].pitch).not.toBe(beats[i - 1].pitch)
  })

  it('brings the drums into The Cold Store late', () => {
    const song = songFor('cold')!
    expect(inSection(song, song.drums, 'intro')).toEqual([])
    expect(inSection(song, song.drums, 'a')).toEqual([])
    expect(inSection(song, song.drums, 'b').length).toBeGreaterThan(0)
  })

  it('saves its fastest song for The Nest, the last push', () => {
    const tempos = LEVELS.map((level) => songFor(level.music)!.bpm)
    expect(Math.max(...tempos.slice(0, -1))).toBeLessThan(tempos[tempos.length - 1])
  })
})

// The approved music plan's extras: a boss theme at 168, a jingle of about three
// seconds and an ending that recalls E1M1.
describe('the extras', () => {
  it('drives the boss theme at 168', () => {
    expect(songFor('matriarch')!.bpm).toBe(168)
  })

  it('plays only the level-clear jingle once, for about three seconds', () => {
    const once = Object.keys(SONGS).filter((id) => !songFor(id)!.loop)
    expect(once).toEqual(['clear'])
    expect(songSeconds(songFor('clear')!)).toBeGreaterThanOrEqual(2.5)
    expect(songSeconds(songFor('clear')!)).toBeLessThanOrEqual(3.5)
  })

  it('recalls The Damp Cellar in the ending theme, at its own pace', () => {
    const found = statements(songFor('ending')!, midi('a4'))
    expect(found.length).toBeGreaterThan(0)
    expect(rhythm(found[0])).not.toBe(rhythm(cellarOpening))
  })
})

describe('the shuffle', () => {
  it('leaves the beat alone and delays the off-beats toward the triplet', () => {
    // At full shuffle the off-beat eighth lands two thirds into the beat.
    expect([0, 1, 2, 3, 4].map((step) => swung(step, 1))).toEqual([0, 1, 2 + 2 / 3, 3 + 1 / 3, 4])
  })

  it('does nothing to a straight song', () => {
    expect([0, 1, 2, 3].map((step) => swung(step, 0))).toEqual([0, 1, 2, 3])
  })
})
