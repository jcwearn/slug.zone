import { describe, expect, it } from 'vitest'
import { ENEMIES } from '../enemies/definitions.ts'
import { CALLS, TELLS } from './sfx.ts'

describe('call sounds', () => {
  it('gives every creature type a call of its own', () => {
    const sounds = Object.keys(ENEMIES).map((type) => JSON.stringify(CALLS[type]?.notes))
    expect(sounds).not.toContain(undefined)
    expect(new Set(sounds).size).toBe(sounds.length)
  })
})

// The approved personalities plan: each new move is heard as well as seen.
describe('tell sounds', () => {
  it('gives every move a sound of its own', () => {
    const sounds = Object.values(TELLS).map(({ wave, notes }) => JSON.stringify([wave, notes]))
    expect(sounds.length).toBeGreaterThan(0)
    expect(new Set(sounds).size).toBe(sounds.length)
  })
})
