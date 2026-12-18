import { describe, expect, it } from 'vitest'
import {
  BASE_SENSITIVITY,
  DEFAULT_EFFECTS_VOLUME,
  DEFAULT_MOUSE_STEP,
  DEFAULT_MUSIC_VOLUME,
  MOUSE_FACTORS,
  mouseFactor,
  musicGain,
  sensitivityFor,
  stepMouse,
  type Settings,
  loadSettings,
  MUSIC_MAX_GAIN,
  saveSettings,
  SETTINGS_KEY,
  stepVolume,
  VOLUME_STEP,
  volumePercent,
} from './settings.ts'
import type { StorageAdapter } from './storage.ts'

const fake = (initial?: string): StorageAdapter & { raw: () => string | null } => {
  const map = new Map<string, string>()
  if (initial !== undefined) map.set(SETTINGS_KEY, initial)
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value)
    },
    // What actually landed in storage. Reading it back through loadSettings
    // cannot tell a write-side clamp from a read-side one, because that clamps
    // too -- so the test that tried to went green either way.
    raw: () => map.get(SETTINGS_KEY) ?? null,
  }
}

const base: Settings = {
  version: 1,
  musicVolume: DEFAULT_MUSIC_VOLUME,
  developer: false,
  effectsVolume: DEFAULT_EFFECTS_VOLUME,
  mouseStep: DEFAULT_MOUSE_STEP,
  invertLook: false,
  screenShake: true,
}

const hostile = (): StorageAdapter => ({
  getItem: () => {
    throw new Error('site data blocked')
  },
  setItem: () => {
    throw new Error('quota exceeded')
  },
})

describe('stepVolume', () => {
  it('moves one notch at a time, and lands on a round number', () => {
    // Exact equality, not closeness. A tenth is not exact in binary, so
    // without rounding this comes back 0.6000000000000001 -- which works
    // perfectly as a gain and looks like a bug in the saved settings.
    expect(stepVolume(0.5, 1)).toBe(0.6)
    expect(stepVolume(0.5, -1)).toBe(0.4)
    expect(stepVolume(0.2, 1)).toBe(0.3)
    expect(stepVolume(0.7, 1)).toBe(0.8)
  })

  it('reaches silence exactly, and stops there', () => {
    // Repeated subtraction of a tenth in binary lands on 0.04 rather than 0,
    // and a music control that will not quite turn off is worse than one that
    // is simply missing.
    let volume = 1
    for (let i = 0; i < 20; i++) volume = stepVolume(volume, -1)
    expect(volume).toBe(0)
  })

  it('reaches full exactly, and stops there', () => {
    let volume = 0
    for (let i = 0; i < 20; i++) volume = stepVolume(volume, 1)
    expect(volume).toBe(1)
  })

  it('snaps a value that arrived off the grid back onto it', () => {
    // A number out of storage need not be a multiple of the step. Adding to it
    // would keep every later press off the grid for good.
    expect(stepVolume(0.37, 1)).toBeCloseTo(0.5, 6)
    expect(stepVolume(0.37, -1)).toBeCloseTo(0.3, 6)
  })

  it('survives nonsense rather than propagating it', () => {
    expect(stepVolume(Number.NaN, 1)).toBeCloseTo(DEFAULT_MUSIC_VOLUME + VOLUME_STEP, 6)
    expect(stepVolume(Number.POSITIVE_INFINITY, -1)).toBeLessThanOrEqual(1)
  })

  it('starts on the grid, so the first press steps rather than snapping', () => {
    // A default between two notches makes the control feel broken at the one
    // moment everybody tries it: press up, and it moves by half a step.
    expect(DEFAULT_MUSIC_VOLUME / VOLUME_STEP).toBeCloseTo(
      Math.round(DEFAULT_MUSIC_VOLUME / VOLUME_STEP),
      6,
    )
    expect(stepVolume(DEFAULT_MUSIC_VOLUME, 1)).toBeCloseTo(DEFAULT_MUSIC_VOLUME + VOLUME_STEP, 6)
    expect(stepVolume(DEFAULT_MUSIC_VOLUME, -1)).toBeCloseTo(DEFAULT_MUSIC_VOLUME - VOLUME_STEP, 6)
  })

  it('walks the whole range in a sane number of presses', () => {
    // Ten notches: enough to be fine, few enough to cross quickly.
    let volume = 0
    let presses = 0
    while (volume < 1 && presses < 100) {
      volume = stepVolume(volume, 1)
      presses++
    }
    expect(presses).toBe(10)
  })
})

describe('volumePercent', () => {
  it('reads as whole percent', () => {
    expect(volumePercent(0)).toBe(0)
    expect(volumePercent(0.35)).toBe(35)
    expect(volumePercent(1)).toBe(100)
  })

  it('never shows something outside 0 to 100', () => {
    expect(volumePercent(-3)).toBe(0)
    expect(volumePercent(9)).toBe(100)
  })
})

describe('the default', () => {
  it('leaves the music under the sound effects', () => {
    // The complaint that produced this: a soundtrack louder than the shooting.
    // Both halves matter -- audible, but not the loudest thing in the game.
    expect(DEFAULT_MUSIC_VOLUME).toBeGreaterThan(0)
    expect(DEFAULT_MUSIC_VOLUME).toBeLessThan(0.5)
  })

  it('scales the setting down, so 100% of it is not a gain of 1', () => {
    // Only the scale on the setting. Peaks at full volume are the band's
    // limiter's job, in the audio graph.
    expect(MUSIC_MAX_GAIN).toBeLessThan(1)
    expect(DEFAULT_MUSIC_VOLUME * MUSIC_MAX_GAIN).toBeLessThan(0.25)
  })
})

describe('loadSettings', () => {
  it('starts at the default when nothing is stored', () => {
    expect(loadSettings(fake()).musicVolume).toBe(DEFAULT_MUSIC_VOLUME)
  })

  it('reads back what was written', () => {
    const store = fake()
    saveSettings(store, { ...base, musicVolume: 0.7 })
    expect(loadSettings(store).musicVolume).toBeCloseTo(0.7, 6)
  })

  it('remembers silence rather than treating it as unset', () => {
    // Zero is falsy, and someone who turned the music off must not find it on
    // again next time.
    const store = fake()
    saveSettings(store, { ...base, musicVolume: 0 })
    expect(loadSettings(store).musicVolume).toBe(0)
  })

  it('has developer mode off until it is switched on, then remembers it', () => {
    const store = fake()
    expect(loadSettings(store).developer).toBe(false)
    saveSettings(store, { ...base, musicVolume: 0.7, developer: true })
    expect(loadSettings(store).developer).toBe(true)
  })

  it('keeps the volume of a save from before developer mode, and leaves the mode off', () => {
    const settings = loadSettings(fake('{"version":1,"musicVolume":0.7}'))
    expect(settings).toEqual({ ...base, musicVolume: 0.7, developer: false })
  })

  it('does not switch developer mode on for anything but true', () => {
    for (const value of ['1', '"true"', 'null', '{}']) {
      const raw = `{"version":1,"musicVolume":0.7,"developer":${value}}`
      expect(loadSettings(fake(raw)).developer, value).toBe(false)
    }
  })

  it('survives malformed JSON and the wrong shape', () => {
    for (const raw of ['{not json', 'null', '[]', '"x"', '42', '{"version":2,"musicVolume":0.9}']) {
      expect(loadSettings(fake(raw)).musicVolume, raw).toBe(DEFAULT_MUSIC_VOLUME)
    }
  })

  it('clamps a volume that was edited by hand', () => {
    expect(loadSettings(fake('{"version":1,"musicVolume":40}')).musicVolume).toBe(1)
    expect(loadSettings(fake('{"version":1,"musicVolume":-2}')).musicVolume).toBe(0)
  })

  it('falls back for a volume that is not a number at all', () => {
    expect(loadSettings(fake('{"version":1,"musicVolume":"loud"}')).musicVolume).toBe(
      DEFAULT_MUSIC_VOLUME,
    )
  })

  it('loads without error beside best times an earlier version stored', () => {
    // The best-time records were removed; their key stays in browsers that
    // held them, and the volume beside it must still load.
    const map = new Map<string, string>([
      ['slugzone.records.v1', JSON.stringify({ version: 1, best: { e1m1: 61.5 } })],
      [SETTINGS_KEY, JSON.stringify({ version: 1, musicVolume: 0.7 })],
    ])
    const store: StorageAdapter = {
      getItem: (key) => map.get(key) ?? null,
      setItem: (key, value) => void map.set(key, value),
    }
    expect(loadSettings(store).musicVolume).toBe(0.7)
  })

  it('degrades when the store itself throws', () => {
    expect(loadSettings(hostile()).musicVolume).toBe(DEFAULT_MUSIC_VOLUME)
  })
})

describe('saveSettings', () => {
  it('swallows a store that refuses to write', () => {
    expect(() => saveSettings(hostile(), { ...base, musicVolume: 0.5 })).not.toThrow()
  })

  it('clamps on the way out too, so bad data never reaches storage', () => {
    const store = fake()
    saveSettings(store, { ...base, musicVolume: 12 })
    expect(JSON.parse(store.raw()!).musicVolume, 'what was actually written').toBe(1)
  })
})

describe('the pause screen settings', () => {
  // The captain's answer on the plan: this browser keeps them, and an old
  // record of the volume and developer mode alone still loads.
  const changed: Settings = {
    version: 1,
    musicVolume: 0.6,
    developer: true,
    effectsVolume: 0.3,
    mouseStep: 7,
    invertLook: true,
    screenShake: false,
  }

  it('keeps every setting through a save and a load', () => {
    const store = fake()
    saveSettings(store, changed)
    expect(loadSettings(store)).toEqual(changed)
  })

  it('writes them to storage in the same record the volume was in', () => {
    const store = fake()
    saveSettings(store, changed)
    expect(JSON.parse(store.raw()!)).toMatchObject({
      version: 1,
      mouseStep: 7,
      invertLook: true,
      screenShake: false,
      effectsVolume: 0.3,
    })
  })

  it('loads an old record, with every new setting at what the game has always done', () => {
    expect(loadSettings(fake('{"version":1,"musicVolume":0.5,"developer":true}'))).toEqual({
      ...base,
      musicVolume: 0.5,
      developer: true,
    })
  })

  it('turns shake off only for a stored false', () => {
    for (const value of ['0', '"no"', 'null', '{}']) {
      const raw = `{"version":1,"musicVolume":0.3,"screenShake":${value}}`
      expect(loadSettings(fake(raw)).screenShake, value).toBe(true)
    }
    expect(loadSettings(fake('{"version":1,"screenShake":false}')).screenShake).toBe(false)
  })

  it('clamps and defaults what was edited by hand', () => {
    const load = (rest: string) => loadSettings(fake(`{"version":1,${rest}}`))
    expect(load('"mouseStep":99').mouseStep).toBe(MOUSE_FACTORS.length - 1)
    expect(load('"mouseStep":-4').mouseStep).toBe(0)
    expect(load('"mouseStep":2.5').mouseStep).toBe(DEFAULT_MOUSE_STEP)
    expect(load('"mouseStep":"fast"').mouseStep).toBe(DEFAULT_MOUSE_STEP)
    expect(load('"effectsVolume":7').effectsVolume).toBe(1)
    expect(load('"effectsVolume":"loud"').effectsVolume).toBe(DEFAULT_EFFECTS_VOLUME)
    expect(load('"invertLook":"yes"').invertLook).toBe(false)
  })

  it('does not throw when the browser will not store them', () => {
    expect(() => saveSettings(hostile(), changed)).not.toThrow()
    expect(loadSettings(hostile())).toEqual(base)
  })
})

describe('mouse speed', () => {
  it('has today as its middle step, exactly', () => {
    expect(MOUSE_FACTORS.length % 2).toBe(1)
    expect(mouseFactor(DEFAULT_MOUSE_STEP)).toBe(1)
    expect(DEFAULT_MOUSE_STEP).toBe((MOUSE_FACTORS.length - 1) / 2)
    expect(sensitivityFor(DEFAULT_MOUSE_STEP)).toBe(0.0022)
    expect(BASE_SENSITIVITY).toBe(0.0022)
  })

  it('runs from about 0.4 to 2.5 times, each step faster than the last', () => {
    expect(mouseFactor(0)).toBe(0.4)
    expect(mouseFactor(MOUSE_FACTORS.length - 1)).toBe(2.5)
    for (let i = 1; i < MOUSE_FACTORS.length; i++) {
      expect(MOUSE_FACTORS[i]).toBeGreaterThan(MOUSE_FACTORS[i - 1])
    }
  })

  it('steps by one and stops at the ends', () => {
    expect(stepMouse(4, 1)).toBe(5)
    expect(stepMouse(4, -1)).toBe(3)
    expect(stepMouse(0, -1)).toBe(0)
    expect(stepMouse(MOUSE_FACTORS.length - 1, 1)).toBe(MOUSE_FACTORS.length - 1)
  })
})

describe('the music while paused', () => {
  it('is a quarter of the level it plays at, and back to it on resume', () => {
    for (const volume of [0.1, 0.3, 1]) {
      expect(musicGain(volume, true)).toBeCloseTo(musicGain(volume, false) / 4, 12)
    }
    expect(musicGain(0.3, false)).toBeCloseTo(0.3 * MUSIC_MAX_GAIN, 12)
  })
})
