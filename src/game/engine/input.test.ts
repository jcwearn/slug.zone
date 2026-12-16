import { afterEach, describe, expect, it, vi } from 'vitest'
import { Input, moveVector, type Action } from './input.ts'

const holding =
  (...down: Action[]) =>
  (a: Action) =>
    down.includes(a)

describe('moveVector', () => {
  it('is zero with nothing held', () => {
    expect(moveVector(holding())).toEqual({ x: 0, z: 0 })
  })

  it('is unit length on a cardinal', () => {
    expect(moveVector(holding('forward'))).toEqual({ x: 0, z: 1 })
    expect(moveVector(holding('back'))).toEqual({ x: 0, z: -1 })
    expect(moveVector(holding('right'))).toEqual({ x: 1, z: 0 })
    expect(moveVector(holding('left'))).toEqual({ x: -1, z: 0 })
  })

  it('normalises diagonals so strafe-running is not faster', () => {
    // Unnormalised this is length 1.414 -- the original Quake strafe-run bug,
    // and a one-character regression away at any time.
    const v = moveVector(holding('forward', 'right'))
    expect(Math.hypot(v.x, v.z)).toBeCloseTo(1, 9)
  })

  it('cancels opposing keys', () => {
    expect(moveVector(holding('forward', 'back'))).toEqual({ x: 0, z: 0 })
    expect(moveVector(holding('left', 'right'))).toEqual({ x: 0, z: 0 })
  })

  it('is never longer than unit length for any combination', () => {
    const all: Action[] = ['forward', 'back', 'left', 'right']
    for (let mask = 0; mask < 16; mask++) {
      const held = all.filter((_, i) => mask & (1 << i))
      const v = moveVector(holding(...held))
      expect(Math.hypot(v.x, v.z)).toBeLessThanOrEqual(1 + 1e-9)
    }
  })
})

describe('the keys on a menu and the perk cards', () => {
  afterEach(() => vi.unstubAllGlobals())

  const keyboard = () => {
    const window = new EventTarget()
    vi.stubGlobal('window', window)
    vi.stubGlobal('document', new EventTarget())
    const input = new Input({} as HTMLCanvasElement)
    const send = (type: string, code: string, repeat = false) =>
      window.dispatchEvent(Object.assign(new Event(type), { code, repeat }))
    return {
      input,
      down: (code: string) => send('keydown', code),
      repeat: (code: string) => send('keydown', code, true),
      up: (code: string) => send('keyup', code),
    }
  }

  it.each([
    ['KeyW', 'ArrowUp', 0, -1],
    ['KeyS', 'ArrowDown', 0, 1],
    ['KeyA', 'ArrowLeft', -1, 0],
    ['KeyD', 'ArrowRight', 1, 0],
  ])('steps the same way for %s and %s', (letter, arrow, across, down) => {
    for (const code of [letter, arrow]) {
      const keys = keyboard()
      keys.down(code)
      expect(keys.input.consumeSteps(), code).toEqual({ across, down })
      expect(keys.input.consumeSteps(), 'once taken').toEqual({ across: 0, down: 0 })
    }
  })

  it('slides while a key is held', () => {
    const { input, down, repeat } = keyboard()
    down('KeyS')
    repeat('KeyS')
    repeat('KeyS')
    expect(input.consumeSteps().down).toBe(3)
  })

  it('ignores a key already held when the steps were cleared, until it is pressed again', () => {
    const { input, down, up, repeat } = keyboard()
    down('KeyS')
    input.clearSteps()
    repeat('KeyS')
    expect(input.consumeSteps().down).toBe(0)
    up('KeyS')
    down('KeyS')
    expect(input.consumeSteps().down).toBe(1)
  })

  it('leaves the left and right arrows doing nothing in play', () => {
    const { input, down } = keyboard()
    down('ArrowLeft')
    down('ArrowRight')
    expect(input.isDown('left')).toBe(false)
    expect(input.isDown('right')).toBe(false)
  })

  it('confirms once for each press of Enter, however long it is held', () => {
    const { input, down, repeat } = keyboard()
    down('Enter')
    repeat('Enter')
    expect(input.consumeConfirm()).toBe(true)
    repeat('Enter')
    expect(input.consumeConfirm()).toBe(false)
  })
})
