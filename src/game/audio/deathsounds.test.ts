import { describe, expect, it } from 'vitest'
import { ENEMIES, NESTS } from '../enemies/definitions.ts'
import { CRIES } from './cries.ts'
import { Crowd, DeathSounds, type DeathVoices } from './deathsounds.ts'

// The approved plan for better creature deaths: every creature and the clutch
// cry in a voice of its own, each kind sounds once a tick and a crowd is
// thinned, so six deaths at once stay under what the game can play.

function recorded() {
  const heard: string[] = []
  const gains: number[] = []
  const voices: DeathVoices = {
    cry: (type, _variation, stifled, scale) => {
      heard.push(`cry ${type}${stifled ? ' stifled' : ''}`)
      gains.push(scale)
    },
    remains: (beat, big, scale) => {
      heard.push(`${beat}${big ? ' big' : ''}`)
      gains.push(scale)
    },
  }
  return { sounds: new DeathSounds(voices), heard, gains }
}

describe('the cries', () => {
  it('gives every creature and the clutch a voice of its own', () => {
    const types = [...Object.keys(ENEMIES), ...Object.keys(NESTS)]
    for (const type of types) expect(CRIES[type], type).toBeDefined()
    const voices = types.map((type) => JSON.stringify(CRIES[type]))
    expect(new Set(voices).size).toBe(voices.length)
  })

  it('lets the Matriarch cry for about two seconds, longer than anything else', () => {
    const length = (type: string) =>
      Math.max(
        ...CRIES[type].throats.map((t) => t.pitch[t.pitch.length - 1][0]),
        CRIES[type].tail[0],
      )
    expect(length('matriarch')).toBeGreaterThanOrEqual(2)
    for (const type of Object.keys(CRIES).filter((t) => t !== 'matriarch')) {
      expect(length(type), type).toBeLessThan(length('matriarch') / 1.5)
    }
  })

  it('gives the clutch no throat, only wet pops', () => {
    expect(CRIES.clutch.throats).toEqual([])
  })
})

describe('death sounds', () => {
  it('sounds each kind of cry once a tick however many die', () => {
    const { sounds, heard } = recorded()
    for (let i = 0; i < 6; i++) sounds.cry('grub', false)
    sounds.cry('brute', false)
    sounds.flush(1 / 60)
    expect(heard).toEqual(['cry grub', 'cry brute'])
  })

  it('sounds each kind of body sound once a tick, big if any is', () => {
    const { sounds, heard } = recorded()
    sounds.body('melt', false)
    sounds.body('melt', true)
    sounds.body('melt', false)
    sounds.body('pop', false)
    sounds.flush(1 / 60)
    expect(heard).toEqual(['melt big', 'pop'])
  })

  it('stifles a cry only when every death of that kind was in brine', () => {
    const { sounds, heard } = recorded()
    sounds.cry('grub', true)
    sounds.cry('spitter', true)
    sounds.cry('spitter', false)
    sounds.flush(1 / 60)
    expect(heard).toEqual(['cry grub stifled', 'cry spitter'])
  })

  it('says nothing on a tick with no death', () => {
    const { sounds, heard } = recorded()
    sounds.flush(1 / 60)
    expect(heard).toEqual([])
  })

  it('makes a run of cries quieter and lets them recover', () => {
    const { sounds, gains } = recorded()
    for (let i = 0; i < 4; i++) {
      sounds.cry('grub', false)
      sounds.flush(1 / 60)
    }
    expect(gains[0]).toBe(1)
    expect(gains[1]).toBeLessThan(gains[0])
    expect(gains[3]).toBeLessThan(gains[2])
    sounds.flush(5)
    sounds.cry('grub', false)
    sounds.flush(1 / 60)
    expect(gains[4]).toBe(1)
  })
})

describe('Crowd', () => {
  it('is 1 / (1 + weight x load): the second of a pair is 1/1.6 as loud at weight 0.6', () => {
    const crowd = new Crowd(0.6, 4, 0)
    expect(crowd.take('a')).toBe(1)
    expect(crowd.take('a')).toBeCloseTo(1 / 1.6, 12)
    expect(crowd.take('b')).toBe(1)
  })

  it('stops getting quieter at its cap', () => {
    const crowd = new Crowd(1, 2, 0)
    const gains = Array.from({ length: 6 }, () => crowd.take('a'))
    expect(gains[2]).toBeCloseTo(1 / 3, 12)
    expect(gains[5]).toBeCloseTo(1 / 3, 12)
  })
})
