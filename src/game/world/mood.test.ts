import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { PALETTE } from '../data/palette.ts'
import { LOOKS } from './levels/looks.ts'
import { lightWorld } from './lighting.ts'
import { MOODS, moodOf, type Mood } from './mood.ts'

/**
 * SLZ-100, the light part: each level has its own lamp, bulb, fog and lantern colour and ceiling
 * strength in one table, every colour drawn from the palette the screen is quantised to.
 */

const COLOURS = ['lamp', 'bulb', 'fog', 'lantern'] as const

describe('the mood table', () => {
  it('names every level', () => {
    for (const look of LOOKS) expect(MOODS[look.id], look.id).toBeDefined()
  })

  it.each(LOOKS.map((l) => l.id))('draws %s only in palette colours', (id) => {
    for (const key of COLOURS) {
      const colour = moodOf(id)[key]
      expect(PALETTE, `${id} ${key} 0x${colour.toString(16)}`).toContain(colour)
    }
  })

  it.each(COLOURS)('gives no two levels the same %s colour', (key: keyof Mood) => {
    const seen = LOOKS.map((l) => moodOf(l.id)[key])
    expect(new Set(seen).size).toBe(seen.length)
  })

  it('has a ceiling lamp stronger than a wall lamp on every level', () => {
    for (const look of LOOKS) expect(moodOf(look.id).ceiling, look.id).toBeGreaterThan(1)
  })
})

describe('the lantern', () => {
  it('is held a pace off: no point light gets stronger than it is at that distance', () => {
    lightWorld(new THREE.Scene())
    const chunk = THREE.ShaderChunk.lights_pars_begin
    expect(chunk).toContain('max( pow( lightDistance, decayExponent ), 4.20 )')
    expect(chunk).not.toContain('decayExponent ), 0.01 )')
  })
})
