import { describe, expect, it } from 'vitest'
import { NEEDS_MOUSE, NEEDS_WEBGL, unsupported } from './support.ts'

/** SLZ-103 fault 7: no WebGL, or a phone, got a black page and no message. */
describe('what the game needs', () => {
  it('plays on a desktop with WebGL', () => {
    expect(unsupported({ webgl: () => true, touchOnly: false })).toBeNull()
  })

  it('says so on a phone, even with WebGL', () => {
    expect(unsupported({ webgl: () => true, touchOnly: true })).toBe(NEEDS_MOUSE)
  })

  it('says so when no WebGL context can be made', () => {
    expect(unsupported({ webgl: () => false, touchOnly: false })).toBe(NEEDS_WEBGL)
  })

  it('says so when asking for WebGL throws', () => {
    const webgl = () => {
      throw new Error('blocked')
    }
    expect(unsupported({ webgl, touchOnly: false })).toBe(NEEDS_WEBGL)
  })
})
