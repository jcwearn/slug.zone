import type { StorageAdapter } from './storage.ts'

/**
 * Player settings that outlive a session.
 *
 * Uses the injected storage adapter from `storage.ts`, so this is testable
 * under `environment: 'node'` and cannot throw: a browser
 * that refuses to store anything is a reason to lose a preference, not a
 * reason for the game not to start.
 */

export const SETTINGS_KEY = 'slugzone.settings.v1'

/**
 * How loud the music sits when nobody has said otherwise.
 *
 * Well down. The first number here was chosen against the sound effects in
 * isolation and turned out to be loud enough that the soundtrack was the
 * loudest thing in the game -- which is the wrong way round for a shooter,
 * where a shot you cannot hear land is information you have lost.
 *
 * On the step grid on purpose. A default sitting between two notches makes the
 * very first press snap instead of step, so the control feels broken at the
 * one moment everybody tries it.
 */
export const DEFAULT_MUSIC_VOLUME = 0.3

/**
 * What a setting of 1 actually means at the mixer.
 *
 * It scales the setting down before it reaches the music. The band adds gain of
 * its own on top (`audio/chip.ts`), so this alone does not keep full volume
 * from clipping; the band's limiter holds the peaks there.
 */
export const MUSIC_MAX_GAIN = 0.5

/** Volume moves in tenths, so a held key lands exactly on 0 and on 1. */
export const VOLUME_STEP = 0.1

/** Where the music sits while the game is paused, as a share of what it is playing at. */
export const PAUSED_MUSIC_SHARE = 0.25

/** The music's gain at the mixer for a setting, ducked or not. */
export const musicGain = (volume: number, paused: boolean): number =>
  clampVolume(volume) * MUSIC_MAX_GAIN * (paused ? PAUSED_MUSIC_SHARE : 1)

/**
 * What an effects setting of 1 means at the sound effects' master gain: the
 * gain they have always had, so a fresh browser hears no change.
 */
export const EFFECTS_MAX_GAIN = 0.5
export const DEFAULT_EFFECTS_VOLUME = 1

/** Radians of look per pixel of mouse movement at the middle step. */
export const BASE_SENSITIVITY = 0.0022

/**
 * How many times faster than today each mouse speed step turns. The middle one
 * is today's speed exactly, and the ends are a bit under 0.4 and exactly 2.5
 * times it, each step about a quarter faster than the last.
 */
export const MOUSE_FACTORS = [0.4, 0.5, 0.65, 0.8, 1, 1.25, 1.6, 2, 2.5] as const
export const DEFAULT_MOUSE_STEP = 4

const clampStep = (step: number): number =>
  Number.isInteger(step)
    ? Math.min(MOUSE_FACTORS.length - 1, Math.max(0, step))
    : DEFAULT_MOUSE_STEP

export const mouseFactor = (step: number): number => MOUSE_FACTORS[clampStep(step)]

/** Radians of look per pixel at a mouse speed step. */
export const sensitivityFor = (step: number): number => BASE_SENSITIVITY * mouseFactor(step)

/** Move a mouse speed step by one, stopping at the ends. */
export const stepMouse = (step: number, direction: -1 | 1): number =>
  clampStep(clampStep(step) + direction)

/** For the readout: 1 reads 1X and 0.65 reads 0.65X. */
export const mouseLabel = (step: number): string => `${mouseFactor(step)}X`

export interface Settings {
  version: 1
  /** 0..1, before `MUSIC_MAX_GAIN` is applied. */
  musicVolume: number
  /** Developer mode: the menu and screenshot keys work, and the title lists them. */
  developer: boolean
  /** 0..1, before `EFFECTS_MAX_GAIN` is applied. */
  effectsVolume: number
  /** An index into `MOUSE_FACTORS`. */
  mouseStep: number
  /** Mouse up looks down. */
  invertLook: boolean
  /** Recoil, shake and the hit kick together. */
  screenShake: boolean
}

const clampVolume = (value: number): number => {
  if (!Number.isFinite(value)) return DEFAULT_MUSIC_VOLUME
  return Math.min(1, Math.max(0, value))
}

const effects = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : DEFAULT_EFFECTS_VOLUME

const defaults = (): Settings => ({
  version: 1,
  musicVolume: DEFAULT_MUSIC_VOLUME,
  developer: false,
  effectsVolume: DEFAULT_EFFECTS_VOLUME,
  mouseStep: DEFAULT_MOUSE_STEP,
  invertLook: false,
  screenShake: true,
})

/**
 * Move the volume one notch.
 *
 * Snapped to the step grid rather than added to, so a value that arrived from
 * storage half way between notches does not keep every later press off the
 * grid -- and so holding the key reaches silence exactly rather than stopping
 * at 0.04 of it.
 */
export function stepVolume(current: number, direction: -1 | 1): number {
  const notch = Math.round(clampVolume(current) / VOLUME_STEP)
  const moved = (notch + direction) * VOLUME_STEP
  // Rounded because a tenth is not exact in binary and the errors accumulate
  // over a dozen presses into a percentage that reads as 39 rather than 40.
  return clampVolume(Math.round(moved * 100) / 100)
}

/** For the on-screen readout. */
export const volumePercent = (value: number): number => Math.round(clampVolume(value) * 100)

export function loadSettings(store: StorageAdapter): Settings {
  let raw: string | null
  try {
    raw = store.getItem(SETTINGS_KEY)
  } catch {
    return defaults()
  }
  if (!raw) return defaults()

  try {
    const parsed = JSON.parse(raw) as Partial<Settings>
    if (parsed?.version !== 1) return defaults()
    return {
      version: 1,
      musicVolume:
        typeof parsed.musicVolume === 'number'
          ? clampVolume(parsed.musicVolume)
          : DEFAULT_MUSIC_VOLUME,
      developer: parsed.developer === true,
      effectsVolume: effects(parsed.effectsVolume),
      mouseStep:
        typeof parsed.mouseStep === 'number' ? clampStep(parsed.mouseStep) : DEFAULT_MOUSE_STEP,
      invertLook: parsed.invertLook === true,
      // Only a stored false turns it off: shake is the way the game has always played.
      screenShake: parsed.screenShake !== false,
    }
  } catch {
    return defaults()
  }
}

export function saveSettings(store: StorageAdapter, settings: Settings): void {
  try {
    store.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        ...settings,
        musicVolume: clampVolume(settings.musicVolume),
        effectsVolume: effects(settings.effectsVolume),
        mouseStep: clampStep(settings.mouseStep),
      }),
    )
  } catch {
    // Quota, or a privacy mode that refuses writes.
  }
}
