import * as Tone from 'tone'
import { createBand, type Band } from './chip.ts'
import { barLine, createFight, layerVoices, restingBars, rewind, sense } from './fight.ts'
import type { Song } from './song.ts'
import { songFor } from './songs/index.ts'
import { DEFAULT_MUSIC_VOLUME, musicGain } from '../save/settings.ts'

/**
 * The player: which song is on, whether it is on, and how loud.
 *
 * Tone owns the timing. Its Transport does the lookahead scheduling a
 * hand-rolled `setInterval` had to fake, and it does it against the audio
 * clock -- so the rhythm section does not lurch when a Grinder blast spawns
 * eight pellets on the same frame.
 *
 * Tone keeps its own AudioContext, separate from the one the sound effects
 * run on, and is started through `Tone.start()` -- the path its documentation
 * describes. Handing it somebody else's context instead is one line shorter
 * and put the whole game behind whether that worked: it runs inside the
 * click-to-play handler, so anything that threw there took pointer lock with
 * it and the button appeared to stop working.
 *
 * The voices are in `chip.ts`, the songs under `songs/`, and `fight.ts` says
 * when the drums and chords are in.
 */

let band: Band | null = null
let parts: Tone.Part[] = []
/** The id asked for, kept while muted so unmuting brings back the right one. */
let wanted: string | null = null
let enabled = true
/** Set once the synth graph has failed, so it is not retried every level. */
let broken = false
/** Bumped by every start, so a slow one cannot schedule over a newer one. */
let generation = 0
/**
 * 0..1, before `MUSIC_MAX_GAIN`.
 *
 * Kept here rather than only on the mixer, because it can be set before the
 * synths exist -- the saved setting is loaded at boot and the graph is not
 * built until the first click.
 */
let volume = DEFAULT_MUSIC_VOLUME
/** The game is paused: the music sits at a quarter of its level and comes back on resume. */
let ducked = false
let fight = createFight()
/** Whether the song asked for follows the fight, or plays whole. */
let layered = false

/** Build the instruments, once. */
function build(): Band | null {
  if (band) return band
  if (broken) return null

  band = createBand(musicGain(volume, ducked))
  // The notes play dry until the reverb exists, so nothing waits on it.
  void band.ready.catch(fail)
  return band
}

/** Give up on music, loudly enough to be reported and quietly enough to play on. */
function fail(error: unknown): void {
  // Logged rather than swallowed: silence with no explanation is the hardest
  // kind of bug to report.
  console.error('music failed; continuing without it', error)
  broken = true
  stopMusic()
}

/**
 * Start a track, or switch to another one.
 *
 * Asking for the track already asked for does nothing, even while it is still
 * starting: main.ts asks every tick.
 *
 * It plays whole unless `fights` asks for the drums and chords to come and go
 * with `setThreat`.
 *
 * Nothing here may throw. It runs inside the click-to-play handler, and a
 * soundtrack that cannot start is not a reason for the game not to.
 */
export function startMusic(id: string, { fights = false } = {}): void {
  if (broken || (id === wanted && fights === layered)) return
  try {
    halt()
    wanted = id
    layered = fights
    play()
  } catch (error) {
    fail(error)
  }
}

/**
 * Call from a user gesture: a browser may refuse to start audio anywhere else,
 * and `startMusic` will not try again for a track it was already asked for.
 */
export function wakeMusic(): void {
  if (broken) return
  try {
    void Tone.start().catch(fail)
  } catch (error) {
    fail(error)
  }
}

/** Play the wanted track from the top, unless muted. */
function play(): void {
  const song = wanted === null ? undefined : songFor(wanted)
  if (!song || !enabled) return

  const mine = ++generation
  // Resuming is asynchronous, so the rest hangs off it. `Tone.start()` has to
  // be called from a user gesture the first time, which the click that took
  // pointer lock is -- the same gesture the sound effects are unlocked by.
  void Tone.start()
    .then(() => {
      if (mine !== generation) return
      begin(song)
    })
    .catch(fail)
}

function begin(song: Song): void {
  try {
    const playing = build()
    if (!playing) return
    const transport = Tone.getTransport()
    transport.position = 0
    parts = playing.schedule(song)
    // Set either way: the band is shared, and the last song may have left the
    // layer out.
    playing.setDrums(!layered, Tone.now(), 0)
    playing.setChords(!layered, Tone.now(), 0)
    if (layered) followFight(playing, song)
    transport.start('+0.1')
  } catch (error) {
    fail(error)
  }
}

/** Bring the drums and chords in and out on the bar lines, leaving over a beat. */
function followFight(playing: Band, song: Song): void {
  rewind(fight)
  const resting = restingBars(song)
  const beat = 60 / song.bpm
  // The transport calls once for every bar line, in order, from the top.
  let bar = 0
  Tone.getTransport().scheduleRepeat(
    (time) => {
      try {
        barLine(fight)
        const { drums, chords } = layerVoices(fight, resting.has(bar++ % song.bars))
        playing.setDrums(drums, time, beat)
        playing.setChords(chords, time, beat)
      } catch (error) {
        fail(error)
      }
    },
    '1m',
    0,
  )
}

/** Stop, and forget which track was asked for. Also never throws. */
export function stopMusic(): void {
  wanted = null
  halt()
}

/** Silence the band and throw away the scheduled parts. */
function halt(): void {
  generation++
  try {
    const transport = Tone.getTransport()
    transport.stop()
    transport.cancel()
  } catch {
    // The transport belongs to a context that may never have come up.
  }
  for (const part of parts) {
    try {
      part.dispose()
    } catch {
      // Already gone.
    }
  }
  parts = []
  try {
    band?.silence()
  } catch {
    // Same: a context that is gone has nothing left to silence.
  }
}

/**
 * Say whether something is after the player right now. A song started with
 * `fights` follows at the next bar line.
 */
export function setThreat(threatened: boolean): void {
  sense(fight, threatened)
}

/** Forget the fight, for a level starting over. */
export function calmMusic(): void {
  fight = createFight()
}

export const isMusicOn = (): boolean => enabled

/** Toggle, and return whether it is now on. */
export function toggleMusic(): boolean {
  if (broken) return false
  enabled = !enabled
  try {
    if (enabled) play()
    else halt()
  } catch (error) {
    fail(error)
  }
  return enabled
}

/**
 * 0..1, applied through `MUSIC_MAX_GAIN`.
 *
 * Safe to call before the music exists: the value is remembered and used when
 * the graph is eventually built.
 */
export function setMusicVolume(value: number): void {
  volume = Math.max(0, Math.min(1, value))
  band?.setLevel(musicGain(volume, ducked))
}

/** Pause or resume the quieter level. Safe before the music exists. */
export function duckMusic(paused: boolean): void {
  if (paused === ducked) return
  ducked = paused
  band?.setLevel(musicGain(volume, ducked))
}

/**
 * Make room for a short sound over the music: quieter from `after` seconds on,
 * back to its level over `back` more. Never throws: a clear that cannot dip the
 * music is still a clear.
 */
export function dipMusic(share: number, after: number, hold: number, back: number): void {
  try {
    if (ducked) return
    band?.dip(share, after, hold, back)
  } catch (error) {
    console.error('music dip failed; continuing', error)
  }
}

/** The gain the mixer is actually at, or null while the synths do not exist. */
export const musicLevelNow = (): number | null => band?.level() ?? null

export const musicVolume = (): number => volume
