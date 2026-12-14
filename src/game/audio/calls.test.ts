import { describe, expect, it } from 'vitest'
import { ENEMIES } from '../enemies/definitions.ts'
import { CALLS } from './sfx.ts'

describe('call sounds', () => {
  it('gives every creature type a call of its own', () => {
    const sounds = Object.keys(ENEMIES).map((type) => JSON.stringify(CALLS[type]?.notes))
    expect(sounds).not.toContain(undefined)
    expect(new Set(sounds).size).toBe(sounds.length)
  })
})
