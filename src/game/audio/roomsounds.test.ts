import { describe, expect, it } from 'vitest'
import { DIP, TUNE_AFTER, roomSounds } from './roomsounds.ts'
import { GATE_TIME } from '../world/doors.ts'
import type { RoomEvent } from '../rooms/rooms.ts'

// The ask: "There should be a sound effect to indicate when a room is cleared ... a sound for the
// gates opening and a little tune", and "a gate shut sound if it doesn't interfere with a door
// opening sound". So: the bars drop landing at GATE_TIME with the grind starting then; a clear is
// the bars lifting and the tune, never the grind.
const lock: RoomEvent = { kind: 'lock', room: 2 }
const clear: RoomEvent = { kind: 'clear', room: 2 }

describe('what a room asks to hear', () => {
  it('stepping in drops the bars and starts the grind when the door moves, not with the press', () => {
    expect(roomSounds([lock], { pressed: true })).toEqual([
      { kind: 'drop' },
      { kind: 'grind', after: GATE_TIME },
    ])
  })

  it('a door that locks nothing grinds at once', () => {
    expect(roomSounds([], { pressed: true })).toEqual([{ kind: 'grind', after: 0 }])
  })

  it('a clear lifts the bars and plays the tune after the last cry, and never grinds', () => {
    const sounds = roomSounds([clear])
    expect(sounds).toEqual([{ kind: 'lift' }, { kind: 'tune', after: TUNE_AFTER }])
    expect(sounds.some((s) => s.kind === 'grind')).toBe(false)
  })

  it('a clear that opens the way out plays the tune and the seal grind only', () => {
    expect(roomSounds([clear], { wayOut: true })).toEqual([
      { kind: 'tune', after: TUNE_AFTER },
      { kind: 'grind', after: 0 },
    ])
  })

  it('a way out opened without a clear keeps its arpeggio', () => {
    expect(roomSounds([], { wayOut: true })).toEqual([
      { kind: 'grind', after: 0 },
      { kind: 'secret' },
    ])
  })

  it('says nothing for events that make no sound here', () => {
    expect(roomSounds([{ kind: 'bubble', room: 1, x: 1, z: 1 }])).toEqual([])
  })

  it('dips the music to 30% from 0.35 s to 1.35 s, starting before the tune does', () => {
    expect(DIP.share).toBe(0.3)
    expect(DIP.after + DIP.hold).toBeCloseTo(1.35)
    expect(DIP.after).toBeLessThan(TUNE_AFTER)
  })
})
