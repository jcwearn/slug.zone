import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  Input,
  lockReady,
  lookDelta,
  LOCK_REFUSED_MS,
  moveVector,
  TURN_RATE,
  WHEEL_GAP_MS,
  type Action,
} from './input.ts'
import { BASE_SENSITIVITY, sensitivityFor } from '../save/settings.ts'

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

  it('confirms once for each press of Enter, however long it is held', () => {
    const { input, down, repeat } = keyboard()
    down('Enter')
    repeat('Enter')
    expect(input.consumeConfirm()).toBe(true)
    repeat('Enter')
    expect(input.consumeConfirm()).toBe(false)
  })
})

/**
 * SLZ-103's faults 1 to 5, found in the real game: a flick changed weapon
 * several times, releasing one of two keys for an action stopped it, the left
 * and right arrows did nothing, Cmd and Ctrl chords were cancelled and the
 * right button opened the browser's menu.
 */
describe('the browser input faults', () => {
  afterEach(() => vi.unstubAllGlobals())

  const canvas = {} as HTMLCanvasElement
  const engaged = () => {
    const window = new EventTarget()
    const document = Object.assign(new EventTarget(), { pointerLockElement: canvas as unknown })
    vi.stubGlobal('window', window)
    vi.stubGlobal('document', document)
    const input = new Input(canvas)
    document.dispatchEvent(new Event('pointerlockchange'))
    const key = (type: string, code: string, extra: object = {}) => {
      const e = Object.assign(new Event(type, { cancelable: true }), {
        code,
        repeat: false,
        ...extra,
      })
      window.dispatchEvent(e)
      return e
    }
    const wheel = (deltaY: number, timeStamp: number, deltaX = 0, deltaMode = 0) =>
      window.dispatchEvent(
        Object.defineProperty(
          Object.assign(new Event('wheel'), { deltaX, deltaY, deltaMode }),
          'timeStamp',
          { value: timeStamp },
        ),
      )
    return { input, window, key, wheel }
  }

  it('takes one weapon step for a whole trackpad flick', () => {
    const { input, wheel } = engaged()
    // A flick: 60 events 16 ms apart, easing off from 30 to 1 pixel.
    for (let i = 0; i < 60; i++) wheel(Math.max(1, 30 - i), 1000 + i * 16)
    expect(input.consumeWheel()).toBe(1)
  })

  it('takes a step for the next flick, in whichever direction it goes', () => {
    const { input, wheel } = engaged()
    for (let i = 0; i < 10; i++) wheel(20, 1000 + i * 16)
    expect(input.consumeWheel()).toBe(1)
    const later = 1000 + 10 * 16 + WHEEL_GAP_MS + 20
    for (let i = 0; i < 10; i++) wheel(-20, later + i * 16)
    expect(input.consumeWheel()).toBe(-1)
  })

  it('takes one step for each click of a notched wheel', () => {
    const { input, wheel } = engaged()
    wheel(100, 1000)
    wheel(100, 1300)
    wheel(-100, 1600)
    expect(input.consumeWheel()).toBe(1)
  })

  it('reads a line-mode wheel in lines', () => {
    const { input, wheel } = engaged()
    wheel(3, 1000, 0, 1)
    expect(input.consumeWheel()).toBe(1)
  })

  it('changes nothing for sideways scrolling', () => {
    const { input, wheel } = engaged()
    for (let i = 0; i < 20; i++) wheel(3, 1000 + i * 16, 60)
    expect(input.consumeWheel()).toBe(0)
  })

  it('keeps moving when one of W and Up is let go while the other is held', () => {
    const { input, key } = engaged()
    key('keydown', 'KeyW')
    key('keydown', 'ArrowUp')
    key('keyup', 'KeyW')
    expect(input.isDown('forward')).toBe(true)
    key('keyup', 'ArrowUp')
    expect(input.isDown('forward')).toBe(false)
  })

  it('stops when the only key is let go', () => {
    const { input, key } = engaged()
    key('keydown', 'KeyW')
    key('keyup', 'KeyW')
    expect(input.isDown('forward')).toBe(false)
  })

  it('turns left with the left arrow and right with the right', () => {
    const { input, key } = engaged()
    key('keydown', 'ArrowLeft')
    input.applyTurn(0.5)
    expect(input.consumeLook().yaw).toBeCloseTo(TURN_RATE * 0.5, 9)
    key('keyup', 'ArrowLeft')
    key('keydown', 'ArrowRight')
    input.applyTurn(0.5)
    expect(input.consumeLook().yaw).toBeCloseTo(-TURN_RATE * 0.5, 9)
    key('keyup', 'ArrowRight')
    input.applyTurn(0.5)
    expect(input.consumeLook().yaw).toBe(0)
  })

  it.each([
    ['KeyF', 'metaKey'],
    ['KeyP', 'ctrlKey'],
    ['Equal', 'metaKey'],
    ['Minus', 'ctrlKey'],
    ['Digit1', 'metaKey'],
  ])('leaves %s with %s to the browser', (code, modifier) => {
    const { input, key } = engaged()
    const e = key('keydown', code, { [modifier]: true })
    expect(e.defaultPrevented).toBe(false)
    expect(input.consumeMelee()).toBe(false)
    expect(input.consumeVolume()).toBe(0)
    expect(input.consumeSlots()).toEqual([])
    expect(input.consumeScreenshot()).toBe(false)
  })

  it('still takes the key without a modifier', () => {
    const { key, input } = engaged()
    expect(key('keydown', 'KeyF').defaultPrevented).toBe(true)
    expect(input.consumeMelee()).toBe(true)
  })

  it('does not open the browser menu on a right click in play', () => {
    const { window } = engaged()
    const e = Object.assign(new Event('contextmenu', { cancelable: true }))
    window.dispatchEvent(e)
    expect(e.defaultPrevented).toBe(true)
  })

  it('leaves the right click alone before play begins', () => {
    const window = new EventTarget()
    vi.stubGlobal('window', window)
    vi.stubGlobal('document', Object.assign(new EventTarget(), { pointerLockElement: null }))
    const input = new Input(canvas)
    expect(input.isEngaged).toBe(false)
    const e = new Event('contextmenu', { cancelable: true })
    window.dispatchEvent(e)
    expect(e.defaultPrevented).toBe(false)
  })
})

describe('lookDelta', () => {
  // The player's own words: a mouse speed step scales the turn, and invert
  // turns mouse up into looking down. Pitch is positive up, yaw positive left.
  it('turns by pixels times the sensitivity, left for a mouse moved left', () => {
    const look = lookDelta(-100, 0, BASE_SENSITIVITY, false)
    expect(look.yaw).toBeCloseTo(100 * 0.0022, 9)
    expect(look.pitch).toBeCloseTo(0, 12)
  })

  it('looks up for a mouse pushed away, and down for one pulled back', () => {
    expect(lookDelta(0, -10, 0.0022, false).pitch).toBeGreaterThan(0)
    expect(lookDelta(0, 10, 0.0022, false).pitch).toBeLessThan(0)
  })

  it('flips only the vertical when inverted', () => {
    const plain = lookDelta(37, -21, 0.0022, false)
    const flipped = lookDelta(37, -21, 0.0022, true)
    expect(flipped.yaw).toBe(plain.yaw)
    expect(flipped.pitch).toBe(-plain.pitch)
  })

  it('turns two and a half times as far at the top step as at the middle one', () => {
    const middle = lookDelta(80, 0, sensitivityFor(4), false).yaw
    const top = lookDelta(80, 0, sensitivityFor(8), false).yaw
    expect(top / middle).toBeCloseTo(2.5, 9)
    expect(middle).toBeCloseTo(-80 * 0.0022, 9)
  })
})

describe('when a lock can work', () => {
  it('refuses for 1.25 s after Escape and a hair more, then allows', () => {
    expect(lockReady(1000 + 1249, 1000)).toBe(false)
    expect(lockReady(1000 + LOCK_REFUSED_MS, 1000)).toBe(true)
    expect(LOCK_REFUSED_MS).toBeGreaterThan(1250)
    expect(lockReady(5, Number.NEGATIVE_INFINITY)).toBe(true)
  })
})

describe('asking for the mouse after Escape', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const world = (refuse: 'throws' | 'rejects' | 'no') => {
    vi.useFakeTimers()
    const doc = Object.assign(new EventTarget(), { pointerLockElement: null as unknown })
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('document', doc)
    const asks = vi.fn((): unknown => {
      if (refuse === 'throws') throw new Error('refused')
      return refuse === 'rejects' ? Promise.reject(new Error('refused')) : undefined
    })
    const canvas = { requestPointerLock: asks } as unknown as HTMLCanvasElement
    const input = new Input(canvas)
    const lock = (on: boolean) => {
      doc.pointerLockElement = on ? canvas : null
      doc.dispatchEvent(new Event('pointerlockchange'))
    }
    return { input, asks, lock }
  }

  it('holds an early click until the browser will take it, then asks once', () => {
    const { input, asks, lock } = world('no')
    lock(true)
    lock(false)
    input.requestLock()
    expect(asks).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    input.tick()
    expect(asks).not.toHaveBeenCalled()
    vi.advanceTimersByTime(400)
    input.tick()
    input.tick()
    expect(asks).toHaveBeenCalledTimes(1)
  })

  it('asks at once on a first visit, when no lock has been given up', () => {
    const { input, asks } = world('no')
    input.requestLock()
    expect(asks).toHaveBeenCalledTimes(1)
  })

  it('does not throw when the browser refuses, by exception or by rejected promise', async () => {
    for (const how of ['throws', 'rejects'] as const) {
      const { input, asks } = world(how)
      expect(() => input.requestLock()).not.toThrow()
      expect(asks).toHaveBeenCalledTimes(1)
      await Promise.resolve()
      // Forgotten rather than retried in a loop: the next click asks again.
      input.tick()
      expect(asks).toHaveBeenCalledTimes(1)
      vi.unstubAllGlobals()
    }
  })

  it('asks for the lock inside the click itself when the click means play', () => {
    // WebKit gives a lock only to a request made within the gesture, never to a
    // frame callback that follows it.
    const { input, asks } = world('no')
    const box = { left: 0, top: 0, width: 640, height: 400 }
    const canvas = (input as unknown as { canvas: { getBoundingClientRect: () => unknown } }).canvas
    canvas.getBoundingClientRect = () => box
    input.meansPlay = (click) => click !== null && click.x < 160
    const click = (clientX: number) =>
      window.dispatchEvent(Object.assign(new Event('mousedown'), { clientX, clientY: 100 }))
    click(500)
    expect(asks).not.toHaveBeenCalled()
    click(100)
    expect(asks).toHaveBeenCalledTimes(1)
    expect(input.consumeClick()).toEqual({ x: 50, y: 50 })
  })

  it('asks for the lock inside the Enter press when Enter means play', () => {
    const { input, asks } = world('no')
    input.meansPlay = (click) => click === null
    window.dispatchEvent(Object.assign(new Event('keydown'), { code: 'Enter', repeat: false }))
    expect(asks).toHaveBeenCalledTimes(1)
  })
})
