/**
 * The four voices, modelled on a console sound chip: two pulse channels, a
 * triangle and noise. Tone.js owns the graph and the timing.
 *
 * Nothing here knows whether the context is live or offline, so a render of a
 * song goes through exactly what the game plays. Nothing here is unit-tested:
 * it is a synth graph, and this repo verifies those by listening.
 */

import * as Tone from 'tone'
import { midiToHz, STEPS_PER_BAR, type DrumVoice, type Hit, type Note } from './notation.ts'
import { stepSeconds, swung, type Song } from './song.ts'
import { lfsrNoise, noiseRate, pulsePartials } from './waves.ts'

/**
 * Sets the band's loudness against the volume control. Chosen so an offline
 * render of The Damp Cellar at the default setting measures what the track it
 * replaced did, about -25 LUFS integrated, which sits under the sound effects.
 */
const MAKEUP_DB = 6.6

const HARMONICS = 40
const VIBRATO = { cents: 18, delay: 0.2, rise: 0.15, rate: 5.5 }
const SLIDE_SECONDS = 0.07
/** In beats, so the repeats stay in time at any tempo. */
const ECHO_BEATS = 0.75

const NOISE: Record<DrumVoice, { period: number; decay: number; level: number }> = {
  hat: { period: 8, decay: 0.045, level: 0.35 },
  open: { period: 8, decay: 0.22, level: 0.3 },
  snare: { period: 96, decay: 0.16, level: 0.75 },
  kick: { period: 508, decay: 0.03, level: 0.5 },
  crash: { period: 32, decay: 1.1, level: 0.35 },
}

/**
 * How late a note may arrive and still be played. A stalled main thread delivers
 * several at once; Tone moves each past time up to now, and two on one voice at
 * the same instant make it throw. This has to stay under one sixteenth, so two
 * notes of a voice cannot both pass, and above the few milliseconds by which an
 * offline render calls every note late.
 */
const LATE_SECONDS = 0.05

/** How long each noise loop runs before it repeats. */
const NOISE_SECONDS = 1.5

export interface Band {
  /** The volume, as a linear gain. */
  setLevel(gain: number): void
  /** The gain the mixer is at right now. */
  level(): number
  /**
   * Lower the level to `share` of itself from `after` seconds on, hold it for `hold`
   * seconds and bring it back over `back`.
   */
  dip(share: number, after: number, hold: number, back: number): void
  /** Resolves once the room reverb has been generated. */
  ready: Promise<unknown>
  /** Put a song on the transport. The caller starts the transport. */
  schedule(song: Song): Tone.Part[]
  /** Cut any drum hit still sounding or queued. */
  silence(): void
  /**
   * Bring the drums or the chord voice in or out. A join takes 10 ms and ends
   * at `time`, whatever `fade` says; a departure starts at `time` and takes
   * `fade` seconds. Until called they play.
   */
  setDrums(on: boolean, time: number, fade: number): void
  setChords(on: boolean, time: number, fade: number): void
}

/** Short enough that the downbeat lands whole, long enough not to click. */
const JOIN_SECONDS = 0.01

/** Sixteenths, possibly fractional, to Tone's bars:beats:sixteenths. */
const at = (step: number): string =>
  `${Math.floor(step / 16)}:${Math.floor((step % 16) / 4)}:${step % 4}`

export function createBand(startLevel: number): Band {
  // Held, not looked up when a note fires: `Tone.Offline` puts the live context
  // back before its render clock runs.
  const context = Tone.getContext()

  // Last in the chain, so it only works when the volume is turned far enough up
  // for a downbeat to clip. Not `Tone.Limiter`: that keeps the compressor's
  // 30 dB soft knee, which lets peaks straight through.
  const limiter = new Tone.Compressor({
    threshold: -3,
    knee: 0,
    ratio: 20,
    attack: 0.001,
    release: 0.1,
  }).toDestination()
  const volume = new Tone.Gain(startLevel)
  volume.connect(limiter)
  const makeup = new Tone.Gain(Tone.dbToGain(MAKEUP_DB))
  makeup.connect(volume)
  const rumble = new Tone.Filter({ type: 'highpass', frequency: 40, rolloff: -12 })
  rumble.connect(makeup)
  const room = new Tone.Reverb({ decay: 1.6, wet: 0.14, preDelay: 0.01 })
  room.connect(rumble)

  // The top of a pulse wave is what tires the ear over a long level.
  const soften = new Tone.Filter({ type: 'lowpass', frequency: 7500, rolloff: -12 })
  soften.connect(room)

  const pulse = (duty: number, envelope: Partial<Tone.EnvelopeOptions>, db: number) => {
    const synth = new Tone.Synth({
      oscillator: { type: 'custom', partials: pulsePartials(duty, HARMONICS) },
      envelope,
    })
    synth.volume.value = db
    return synth
  }

  const lead = pulse(0.25, { attack: 0.008, decay: 0.3, sustain: 0.62, release: 0.12 }, -4)
  const echo = new Tone.FeedbackDelay({ delayTime: 0.34, feedback: 0.28, wet: 0.22 })
  // Panned dead centre, which is not a no-op: a mono voice comes out of a
  // panner 3 dB down on each side, and the voice levels are set against that.
  lead.chain(new Tone.Panner(0), echo, soften)
  const vibrato = new Tone.LFO({
    frequency: VIBRATO.rate,
    min: -VIBRATO.cents,
    max: VIBRATO.cents,
  }).start()
  const vibratoDepth = new Tone.Gain(0)
  vibrato.connect(vibratoDepth)
  vibratoDepth.connect(lead.detune)

  const harmony = pulse(0.125, { attack: 0.004, decay: 0.16, sustain: 0.28, release: 0.08 }, 0)
  // The fight layer's two voices each pass through one of these, to be switched.
  const chords = new Tone.Gain(1)
  chords.connect(soften)
  const percussion = new Tone.Gain(1)
  percussion.connect(room)
  harmony.chain(new Tone.Panner(-0.35), chords)
  // Chrome stops computing a gain that nothing is feeding, which leaves a fade
  // where it stood: the chords then leak or go missing when notes next arrive,
  // as in a break with none written. Silence that never stops keeps both fed.
  for (const bus of [chords, percussion]) {
    const feed = context.createConstantSource()
    feed.offset.value = 0
    Tone.connect(feed, bus)
    feed.start()
  }

  const bass = new Tone.Synth({
    oscillator: { type: 'triangle' },
    envelope: { attack: 0.004, decay: 0.05, sustain: 0.95, release: 0.05 },
  })
  bass.volume.value = -18
  bass.connect(room)

  const kit = new Tone.Gain(Tone.dbToGain(-9))
  const kitTone = new Tone.Filter({ type: 'lowpass', frequency: 9750 })
  kit.chain(kitTone, percussion)
  const hats = new Tone.Panner(0.25)
  hats.connect(kit)

  // Each noise voice is one looping source behind a gate, the way the chip has
  // it: a hit opens the gate, and nothing is allocated while a level plays.
  const sampleRate = context.sampleRate
  const gate = (voice: DrumVoice): Tone.Gain => {
    const samples = lfsrNoise(
      noiseRate(NOISE[voice].period),
      Math.floor(NOISE_SECONDS * sampleRate),
      sampleRate,
    )
    const gain = new Tone.Gain(0)
    gain.connect(voice === 'hat' || voice === 'open' ? hats : kit)
    const source = new Tone.ToneBufferSource({
      url: Tone.ToneAudioBuffer.fromArray(samples),
      loop: true,
    })
    source.connect(gain)
    source.start()
    return gain
  }
  const gates: Record<DrumVoice, Tone.Gain> = {
    hat: gate('hat'),
    open: gate('open'),
    snare: gate('snare'),
    kick: gate('kick'),
    crash: gate('crash'),
  }

  // The body under the kick and snare: the triangle pitch-drop.
  const thump = new Tone.MembraneSynth({
    oscillator: { type: 'triangle' },
    pitchDecay: 0.05,
    octaves: 3,
    envelope: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.02 },
  })
  thump.volume.value = -8
  thump.connect(kit)

  const strike = (hit: Hit, time: number) => {
    const { level, decay } = NOISE[hit.voice]
    const gain = gates[hit.voice].gain
    gain.cancelScheduledValues(time)
    gain.setValueAtTime(level * hit.velocity, time)
    // Six and a half time constants is where the hit has died away.
    gain.setTargetAtTime(0, time, decay / 6.5)
  }

  const schedule = (song: Song): Tone.Part[] => {
    const transport = Tone.getTransport()
    transport.bpm.value = song.bpm
    echo.delayTime.value = (60 / song.bpm) * ECHO_BEATS
    const seconds = stepSeconds(song.bpm)

    const part = <T extends { step: number }>(
      items: T[],
      play: (time: number, item: T) => void,
    ): Tone.Part => {
      const scheduled = new Tone.Part(
        (time, item) => {
          if (time >= context.currentTime - LATE_SECONDS) play(time, item as T)
        },
        items.map((item) => [at(swung(item.step, song.swing)), item] as [string, T]),
      )
      scheduled.loop = song.loop
      scheduled.loopEnd = at(song.bars * STEPS_PER_BAR)
      scheduled.start(0)
      return scheduled
    }

    const sound = (synth: Tone.Synth, note: Note, time: number, legato: number) => {
      // Measured between the shuffled ends, so a delayed note does not run into
      // the next one on the same voice.
      const end = swung(note.step + note.length, song.swing)
      const duration = (end - swung(note.step, song.swing)) * seconds * legato
      synth.portamento = note.slide ? SLIDE_SECONDS : 0
      synth.triggerAttackRelease(midiToHz(note.pitch), duration, time, note.velocity)
      return duration
    }

    // A kick and a snare on the same step share one thump, and it is the kick's.
    const kicks = new Set(song.drums.filter((h) => h.voice === 'kick').map((h) => h.step))

    return [
      part(song.lead, (time, note) => {
        const duration = sound(lead, note, time, 0.94)
        // Vibrato arrives late and only on held notes; on every note it just
        // sounds out of tune.
        const depth = vibratoDepth.gain
        depth.cancelScheduledValues(time)
        depth.setValueAtTime(0, time)
        if (duration > VIBRATO.delay + 0.12) {
          depth.setValueAtTime(0, time + VIBRATO.delay)
          depth.linearRampToValueAtTime(1, time + VIBRATO.delay + VIBRATO.rise)
        }
      }),
      part(song.harmony, (time, note) => {
        sound(harmony, note, time, 0.9)
      }),
      part(song.bass, (time, note) => {
        sound(bass, note, time, 0.92)
      }),
      part(song.drums, (time, hit) => {
        strike(hit, time)
        if (hit.voice === 'kick') thump.triggerAttackRelease(110, 0.1, time, hit.velocity)
        else if (hit.voice === 'snare' && !kicks.has(hit.step)) {
          thump.triggerAttackRelease(220, 0.05, time, hit.velocity * 0.5)
        }
      }),
    ]
  }

  const silence = () => {
    const now = Tone.now()
    for (const { gain } of Object.values(gates)) {
      gain.cancelScheduledValues(now)
      gain.setValueAtTime(0, now)
    }
  }

  /** Where the level is meant to rest, which a dip returns to. */
  let resting = startLevel
  const setLevel = (next: number) => {
    resting = next
    // A short ramp: a step in gain on a playing signal clicks.
    volume.gain.rampTo(next, 0.05)
  }

  const dip = (share: number, after: number, hold: number, back: number) => {
    const g = volume.gain
    const from = Tone.now() + after
    // Anchored at the resting level, or the ramp down would start from wherever
    // the last scheduled value left it.
    g.cancelAndHoldAtTime(from)
    g.setValueAtTime(resting, from)
    g.linearRampToValueAtTime(resting * share, from + 0.05)
    g.setValueAtTime(resting * share, from + hold)
    g.linearRampToValueAtTime(resting, from + hold + back)
  }

  const switchFor = ({ gain }: Tone.Gain) => {
    let playing = true
    return (on: boolean, time: number, fade: number) => {
      // Asked on every bar line, so an unchanged answer must not restart a fade.
      if (on === playing) return
      playing = on
      const length = on ? JOIN_SECONDS : fade
      // A join ends on the bar line and a departure starts from it.
      const from = on ? time - length : time
      gain.cancelScheduledValues(from)
      gain.setValueAtTime(on ? 0 : 1, from)
      gain.linearRampToValueAtTime(on ? 1 : 0, from + length)
    }
  }

  return {
    setLevel,
    dip,
    level: () => volume.gain.value,
    ready: room.ready,
    schedule,
    silence,
    setDrums: switchFor(percussion),
    setChords: switchFor(chords),
  }
}
