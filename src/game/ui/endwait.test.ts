import { describe, expect, it } from 'vitest'
import { createEndWait, tickEndWait } from './endwait.ts'
import { READ_TIME } from './tally.ts'

const DT = 1 / 60

// The captain's ask (SLZ-99/SLZ-103): holding fire through a death or win starts
// nothing, and a fresh click after READ_TIME does. The caller drops the held
// flag each tick, which is what `held` below models.
function play(clicks: (at: number) => boolean, seconds: number): number | null {
  const wait = createEndWait()
  let down = clicks(0)
  for (let t = 0; t < seconds; t += DT) {
    const press = down
    down = false
    if (tickEndWait(wait, DT, press)) return t
    down = clicks(t)
  }
  return null
}

describe('the death and win screens wait for a fresh click', () => {
  it('start nothing while fire is held from before they appeared', () => {
    let first = true
    const held = () => {
      const was = first
      first = false
      return was
    }
    expect(play(held, 10)).toBeNull()
  })

  it('ignore clicks 0.22 s apart inside the wait, and take the first after it', () => {
    const at = play((now) => Math.round(now / DT) % 13 === 0, 5)
    expect(at).not.toBeNull()
    expect(at!).toBeGreaterThan(READ_TIME)
    expect(at!).toBeLessThan(READ_TIME + 0.25)
  })

  it('take a single click made after the wait', () => {
    const wait = createEndWait()
    for (let i = 0; i < 60; i++) expect(tickEndWait(wait, DT, false)).toBe(false)
    expect(tickEndWait(wait, DT, true)).toBe(true)
  })

  it('refuse a click made inside the wait', () => {
    const wait = createEndWait()
    for (let i = 0; i < 20; i++) tickEndWait(wait, DT, false)
    expect(tickEndWait(wait, DT, true)).toBe(false)
  })
})
