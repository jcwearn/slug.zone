import { beforeAll, describe, expect, it, vi } from 'vitest'
import { EFFECTS_MAX_GAIN, MUSIC_MAX_GAIN, PAUSED_MUSIC_SHARE } from '../save/settings.ts'

// Node has no Web Audio, so these hold what the modules set: a level, and whether the song is running.
const { music, gains } = vi.hoisted(() => ({
  music: { level: 0, playing: false },
  gains: [] as { gain: { value: number } }[],
}))
vi.mock('tone', () => ({
  start: () => Promise.resolve(),
  now: () => 0,
  getTransport: () => ({
    start: () => (music.playing = true),
    stop: () => (music.playing = false),
    cancel: () => {},
    scheduleRepeat: () => {},
  }),
}))
vi.mock('./chip.ts', () => ({
  createBand: (level: number) => {
    music.level = level
    return {
      setLevel: (next: number) => (music.level = next),
      ready: Promise.resolve(),
      schedule: () => [],
      silence: () => {},
      setDrums: () => {},
      setChords: () => {},
    }
  },
}))
vi.stubGlobal('window', {
  AudioContext: class {
    sampleRate = 1
    createGain() {
      const node = { gain: { value: 1 }, connect: () => {} }
      gains.push(node)
      return node
    }
    createBuffer = () => ({ getChannelData: () => new Float32Array(1) })
  },
})

const { duckMusic, hushMusic, isMusicOn, setMusicVolume, startMusic, toggleMusic } =
  await import('./music.ts')
const { hushEffects, setSfxVolume, unlockAudio } = await import('./sfx.ts')

const heard = () => (music.playing ? music.level : 0)

// Intent, from the ask: a hidden game is silent, whatever is set or started meanwhile, and shown again
// it sounds as the player left it, their own mute included.
describe('music while the game is hidden', () => {
  beforeAll(async () => {
    setMusicVolume(1)
    hushMusic(true)
    startMusic('cellar')
    await vi.waitFor(() => expect(music.playing).toBe(true))
  })

  it('stays silent when it starts, and when its volume or the pause changes', () => {
    expect(heard()).toBe(0)
    setMusicVolume(1)
    expect(heard()).toBe(0)
    duckMusic(true)
    expect(heard()).toBe(0)
  })

  it('comes back at the level the player left it, still playing', () => {
    duckMusic(true)
    hushMusic(true)
    hushMusic(false)
    expect(heard()).toBe(MUSIC_MAX_GAIN * PAUSED_MUSIC_SHARE)
    duckMusic(false)
    expect(heard()).toBe(MUSIC_MAX_GAIN)
  })

  it('stays muted afterwards for a player who muted it', () => {
    toggleMusic()
    hushMusic(true)
    hushMusic(false)
    expect(isMusicOn()).toBe(false)
    expect(heard()).toBe(0)
  })
})

describe('sound effects while the game is hidden', () => {
  it('are silent from the first one on, and come back at their own volume', () => {
    hushEffects(true)
    unlockAudio()
    const [master] = gains
    expect(master.gain.value).toBe(0)
    setSfxVolume(1)
    expect(master.gain.value).toBe(0)
    hushEffects(false)
    expect(master.gain.value).toBe(EFFECTS_MAX_GAIN)
    hushEffects(true)
    expect(master.gain.value).toBe(0)
  })
})
