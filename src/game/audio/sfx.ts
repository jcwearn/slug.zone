/**
 * Sound effects synthesised in the browser. No audio files to host, and every
 * shot can be varied slightly rather than replaying one identical sample.
 *
 * The AudioContext starts suspended until a user gesture -- the same gesture
 * that engages pointer lock -- so `unlock()` is called from the click-to-play
 * handler. Calling any of these before then is a no-op rather than an error,
 * because sound that fails should never take gameplay down with it.
 */

import type { Tell } from '../enemies/enemy.ts'
import { placedSink, type Placement } from './placement.ts'
import { DEFAULT_EFFECTS_VOLUME, EFFECTS_MAX_GAIN } from '../save/settings.ts'

let ctx: AudioContext | null = null
let master: GainNode | null = null
let noiseBuffer: AudioBuffer | null = null
/** Set before the first click, when the master does not exist yet. */
let masterGain = EFFECTS_MAX_GAIN * DEFAULT_EFFECTS_VOLUME

export function unlockAudio(): void {
  if (ctx) {
    if (ctx.state === 'suspended') void ctx.resume()
    return
  }

  const Ctor =
    window.AudioContext ??
    (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return

  ctx = new Ctor()
  master = ctx.createGain()
  master.gain.value = masterGain
  master.connect(ctx.destination)

  // One second of white noise, reused by every noise-based effect. Generating
  // it per shot allocates a buffer inside the audio thread's deadline.
  noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const data = noiseBuffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
}

/** 0..1 of the gain the effects have always had. */
export function setSfxVolume(value: number): void {
  masterGain = Math.max(0, Math.min(1, value)) * EFFECTS_MAX_GAIN
  if (master) master.gain.value = masterGain
}

/** Where a sound is scheduled: a context, the node it ends in and the time it starts. */
export interface Sink {
  ac: BaseAudioContext
  out: AudioNode
  now: number
}

/**
 * Hands back non-null references, or null when audio is not up yet.
 *
 * A `ctx is AudioContext` predicate cannot work here: a type predicate has to
 * name a parameter, and these are module-level. Returning the locals is what
 * actually narrows them.
 */
export function audio(at?: Placement | null): (Sink & { ac: AudioContext }) | null {
  if (!ctx || !master) return null
  const sink = { ac: ctx, out: master, now: ctx.currentTime }
  // A creature's sound is placed; the player's own go straight to the master.
  return at ? { ...placedSink(sink, at), ac: ctx } : sink
}

function noiseSource(ac: BaseAudioContext): AudioBufferSourceNode | null {
  if (!noiseBuffer) return null
  const src = ac.createBufferSource()
  src.buffer = noiseBuffer
  src.loop = true
  return src
}

/**
 * The salt shaker: a noise burst through a bandpass that sweeps downward, with
 * a fast decay. The sweep is what makes it read as a scatter of grains rather
 * than a gunshot -- a static filter sounds like a snare hit.
 */
export function playSaltBlast(variation = 0): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a
  const src = noiseSource(ac)
  if (!src) return

  const filter = ac.createBiquadFilter()
  filter.type = 'bandpass'
  filter.Q.value = 1.4
  const start = 2600 + variation * 500
  filter.frequency.setValueAtTime(start, now)
  filter.frequency.exponentialRampToValueAtTime(420, now + 0.13)

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(0.7, now + 0.005)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16)

  src.connect(filter).connect(gain).connect(out)
  src.start(now)
  src.stop(now + 0.18)
}

/** The Grinder: lower, longer, with a bit of body behind the noise. */
export function playGrinderBlast(variation = 0): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a
  const src = noiseSource(ac)
  if (!src) return

  const filter = ac.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(1800 + variation * 300, now)
  filter.frequency.exponentialRampToValueAtTime(220, now + 0.3)

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(0.9, now + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34)

  // A short sine thump under the noise, which is what gives a shotgun weight.
  const thump = ac.createOscillator()
  thump.type = 'sine'
  thump.frequency.setValueAtTime(120, now)
  thump.frequency.exponentialRampToValueAtTime(45, now + 0.16)
  const thumpGain = ac.createGain()
  thumpGain.gain.setValueAtTime(0.5, now)
  thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2)

  src.connect(filter).connect(gain).connect(out)
  thump.connect(thumpGain).connect(out)
  src.start(now)
  src.stop(now + 0.36)
  thump.start(now)
  thump.stop(now + 0.22)
}

/**
 * The Sprinkler: one grain's worth of a ticking hiss.
 *
 * Shorter than the gap between shots, so ten a second are heard as separate
 * ticks rather than one wash of noise.
 */
export function playSprinklerTick(variation = 0): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a
  const src = noiseSource(ac)
  if (!src) return

  const filter = ac.createBiquadFilter()
  filter.type = 'highpass'
  filter.frequency.value = 4200 + variation * 900

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(0.34, now + 0.003)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06)

  // The tick of the head's ratchet under the spray.
  const tick = ac.createOscillator()
  tick.type = 'square'
  tick.frequency.value = 1900 + variation * 200
  const tickGain = ac.createGain()
  tickGain.gain.setValueAtTime(0.07, now)
  tickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.012)

  src.connect(filter).connect(gain).connect(out)
  tick.connect(tickGain).connect(out)
  src.start(now)
  src.stop(now + 0.07)
  tick.start(now)
  tick.stop(now + 0.015)
}

/**
 * The Ice Melter: one droplet's worth of sizzle.
 *
 * Longer than the gap between droplets, so a held trigger is one continuous
 * hiss, with a crackle at a different moment each time so it does not loop.
 */
export function playBrineSpray(variation = 0): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a
  const src = noiseSource(ac)
  if (!src) return

  const filter = ac.createBiquadFilter()
  filter.type = 'bandpass'
  filter.Q.value = 0.9
  filter.frequency.value = 5600 + variation * 1800

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(0.2, now + 0.012)
  // The crackle: a spit above the hiss.
  const spit = now + 0.015 + variation * 0.04
  gain.gain.exponentialRampToValueAtTime(0.08, spit)
  gain.gain.exponentialRampToValueAtTime(0.42, spit + 0.004)
  gain.gain.exponentialRampToValueAtTime(0.06, spit + 0.014)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1)

  src.connect(filter).connect(gain).connect(out)
  src.start(now)
  src.stop(now + 0.11)
}

/** A brined creature going: a long falling fizz, and nothing wet. */
export function playShrivel(variation = 0, at?: Placement): void {
  const a = audio(at)
  if (!a) return
  const { ac, out, now } = a
  const src = noiseSource(ac)
  if (!src) return

  const filter = ac.createBiquadFilter()
  filter.type = 'bandpass'
  filter.Q.value = 2.2
  filter.frequency.setValueAtTime(5200 + variation * 800, now)
  filter.frequency.exponentialRampToValueAtTime(900, now + 0.45)

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(0.5, now + 0.02)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5)

  src.connect(filter).connect(gain).connect(out)
  src.start(now)
  src.stop(now + 0.52)
}

/** A grain hitting stone: very short, bright, quiet. */
export function playImpact(): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a
  const src = noiseSource(ac)
  if (!src) return

  const filter = ac.createBiquadFilter()
  filter.type = 'highpass'
  filter.frequency.value = 3200

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.22, now)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05)

  src.connect(filter).connect(gain).connect(out)
  src.start(now)
  src.stop(now + 0.06)
}

/**
 * Salt skidding off plate: a ringing tick that slides down in pitch.
 *
 * Distinct from `playImpact` on purpose. The two shared one sound, so a shot
 * that glanced off a Shellback's shell was audibly identical to a shot that
 * missed and hit the wall behind it -- which is the worst possible reading,
 * because it tells the player their aim was off when in fact their aim was
 * fine and their ANGLE was wrong. The armour is the one rule in the roster
 * that asks the player to move rather than to aim, and it cannot teach that
 * with the sound of a miss.
 */
export function playRicochet(at?: Placement): void {
  const a = audio(at)
  if (!a) return
  const { ac, out, now } = a

  // A tone rather than filtered noise: metal rings, stone ticks.
  const osc = ac.createOscillator()
  osc.type = 'square'
  osc.frequency.setValueAtTime(2400, now)
  osc.frequency.exponentialRampToValueAtTime(700, now + 0.16)

  const band = ac.createBiquadFilter()
  band.type = 'bandpass'
  band.frequency.value = 1800
  band.Q.value = 6

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.14, now)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18)

  osc.connect(band).connect(gain).connect(out)
  osc.start(now)
  osc.stop(now + 0.2)
}

/** Refused shot: a dry click, so an empty weapon is audibly empty. */
export function playDryFire(): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a
  const osc = ac.createOscillator()
  osc.type = 'square'
  osc.frequency.setValueAtTime(220, now)
  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.12, now)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04)
  osc.connect(gain).connect(out)
  osc.start(now)
  osc.stop(now + 0.05)
}

/** A crank seating: two dry ticks, so the Grinder is heard to be ready. */
export function playReadyClick(): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a
  for (const [at, pitch] of [
    [0, 1500],
    [0.045, 950],
  ]) {
    const osc = ac.createOscillator()
    osc.type = 'square'
    osc.frequency.setValueAtTime(pitch, now + at)
    const gain = ac.createGain()
    gain.gain.setValueAtTime(0.09, now + at)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.025)
    osc.connect(gain).connect(out)
    osc.start(now + at)
    osc.stop(now + at + 0.03)
  }
}

/** Weapon raise: a short upward chirp. */
export function playSwitch(): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a
  const osc = ac.createOscillator()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(300, now)
  osc.frequency.exponentialRampToValueAtTime(760, now + 0.09)
  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.14, now)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12)
  osc.connect(gain).connect(out)
  osc.start(now)
  osc.stop(now + 0.13)
}

/**
 * A slug taking a hit: an FM-ish squelch. A wobbling lowpass over a detuned
 * pair is what gives it the wet quality -- a plain tone reads as a beep, and a
 * plain noise burst reads as static.
 */
export function playSquelch(variation = 0, big = false, at?: Placement): void {
  const a = audio(at)
  if (!a) return
  const { ac, out, now } = a

  const carrier = ac.createOscillator()
  carrier.type = 'sawtooth'
  const base = (big ? 90 : 160) + variation * 60
  carrier.frequency.setValueAtTime(base, now)
  carrier.frequency.exponentialRampToValueAtTime(base * 0.45, now + 0.18)

  // Modulating the carrier's frequency is what makes it warble rather than
  // slide.
  const mod = ac.createOscillator()
  mod.type = 'sine'
  mod.frequency.value = 22 + variation * 18
  const modGain = ac.createGain()
  modGain.gain.value = base * 0.4
  mod.connect(modGain).connect(carrier.frequency)

  const filter = ac.createBiquadFilter()
  filter.type = 'lowpass'
  filter.Q.value = 6
  filter.frequency.setValueAtTime(1400, now)
  filter.frequency.exponentialRampToValueAtTime(260, now + 0.2)

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(big ? 0.5 : 0.32, now + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + (big ? 0.32 : 0.22))

  carrier.connect(filter).connect(gain).connect(out)
  carrier.start(now)
  mod.start(now)
  carrier.stop(now + 0.36)
  mod.stop(now + 0.36)
}

/**
 * An item given up at a crate: a dry crunch of salt falling apart, then a short
 * rising two-note chime for the health it bought. Neither sound is used elsewhere.
 */
export function playTrade(): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a
  const src = noiseSource(ac)
  if (src) {
    const filter = ac.createBiquadFilter()
    filter.type = 'highpass'
    filter.frequency.value = 2400
    const gain = ac.createGain()
    gain.gain.setValueAtTime(0.3, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22)
    src.connect(filter).connect(gain).connect(out)
    src.start(now)
    src.stop(now + 0.24)
  }
  ;[392, 587].forEach((hz, i) => {
    const at = now + 0.12 + i * 0.1
    const osc = ac.createOscillator()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(hz, at)
    const gain = ac.createGain()
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(0.12, at + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.2)
    osc.connect(gain).connect(out)
    osc.start(at)
    osc.stop(at + 0.22)
  })
}

/** Noticed you. A short rising growl, so an alert is audible off-screen. */
export function playAlert(variation = 0, at?: Placement): void {
  const a = audio(at)
  if (!a) return
  const { ac, out, now } = a

  const osc = ac.createOscillator()
  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(70 + variation * 30, now)
  osc.frequency.exponentialRampToValueAtTime(190 + variation * 40, now + 0.16)

  const filter = ac.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 900

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(0.28, now + 0.03)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26)

  osc.connect(filter).connect(gain).connect(out)
  osc.start(now)
  osc.stop(now + 0.28)
}

/** One swept note of a call: start, length and the pitch it slides between. */
type Note = readonly [at: number, length: number, from: number, to: number]

/**
 * What each creature shouts when it has found you. Told apart by shape as much
 * as by pitch, so the ear knows what is coming before the eye does.
 */
export const CALLS: Record<string, Voice> = {
  // Two quick rising chirps.
  grub: {
    wave: 'square',
    gain: 0.09,
    notes: [
      [0, 0.07, 620, 940],
      [0.1, 0.07, 700, 1060],
    ],
  },
  // A gargle that climbs.
  spitter: {
    wave: 'sawtooth',
    gain: 0.12,
    notes: [
      [0, 0.06, 300, 420],
      [0.07, 0.06, 340, 500],
      [0.14, 0.12, 400, 680],
    ],
  },
  // A slow wet bubble.
  slimebloat: {
    wave: 'sine',
    gain: 0.3,
    notes: [
      [0, 0.14, 110, 210],
      [0.18, 0.2, 90, 170],
    ],
  },
  // A short bark that drops.
  brute: { wave: 'sawtooth', gain: 0.2, notes: [[0, 0.28, 260, 130]] },
  // Two hollow knocks.
  shellback: {
    wave: 'triangle',
    gain: 0.26,
    notes: [
      [0, 0.08, 190, 150],
      [0.16, 0.08, 190, 150],
    ],
  },
  // One long roar that rises and falls away.
  matriarch: {
    wave: 'sawtooth',
    gain: 0.34,
    notes: [
      [0, 0.3, 60, 130],
      [0.3, 0.5, 130, 45],
    ],
  },
}

/** `noise` is filtered hiss swept between the pitches, for breath and scraping. */
interface Voice {
  wave: OscillatorType | 'noise'
  gain: number
  notes: Note[]
}

/**
 * What each move sounds like as it begins, so it can be answered without being
 * watched.
 */
export const TELLS: Record<Tell, Voice> = {
  // A Grub taking its side: a dry rattle.
  chitter: {
    wave: 'square',
    gain: 0.05,
    notes: [
      [0, 0.03, 1500, 1300],
      [0.05, 0.03, 1700, 1500],
      [0.1, 0.03, 1500, 1300],
      [0.15, 0.03, 1800, 1600],
    ],
  },
  // A Grub left alone: one high wail that falls.
  squeal: { wave: 'sawtooth', gain: 0.07, notes: [[0, 0.3, 1400, 700]] },
  // A Spitter in cover, about to step out.
  gurgle: {
    wave: 'sine',
    gain: 0.2,
    notes: [
      [0, 0.08, 260, 520],
      [0.1, 0.08, 220, 470],
      [0.2, 0.08, 300, 600],
      [0.3, 0.14, 240, 700],
    ],
  },
  // A Spitter jerking aside.
  slip: { wave: 'sine', gain: 0.18, notes: [[0, 0.16, 900, 250]] },
  // A Slimebloat's fuse, as long as the fuse is.
  hiss: { wave: 'noise', gain: 0.5, notes: [[0, 1, 700, 6000]] },
  // A Brute about to charge: two hard breaths.
  snort: {
    wave: 'noise',
    gain: 0.9,
    notes: [
      [0, 0.14, 500, 220],
      [0.25, 0.22, 600, 180],
    ],
  },
  // A Brute meeting a wall.
  daze: { wave: 'sine', gain: 0.45, notes: [[0, 0.35, 120, 45]] },
  // A Shellback's shell taking a shot.
  clack: {
    wave: 'triangle',
    gain: 0.3,
    notes: [
      [0, 0.04, 1100, 800],
      [0.05, 0.05, 700, 500],
    ],
  },
  // A Shellback dragging itself round.
  scrape: { wave: 'noise', gain: 0.35, notes: [[0, 0.4, 2400, 1700]] },
  // The Matriarch laying: two wet drops.
  lay: {
    wave: 'sine',
    gain: 0.3,
    notes: [
      [0, 0.12, 420, 90],
      [0.18, 0.14, 360, 70],
    ],
  },
  // Her shell splitting, as she calls the whole nest.
  roar: {
    wave: 'sawtooth',
    gain: 0.22,
    notes: [
      [0, 0.25, 110, 240],
      [0.2, 0.9, 240, 55],
    ],
  },
}

function voice({ wave, gain: peak, notes }: Voice, placement?: Placement): void {
  const a = audio(placement)
  if (!a) return
  const { ac, out, now } = a

  for (const [at, length, from, to] of notes) {
    let source: AudioScheduledSourceNode
    let tail: AudioNode
    let pitch: AudioParam
    if (wave === 'noise') {
      const noise = noiseSource(ac)
      if (!noise) return
      const filter = ac.createBiquadFilter()
      filter.type = 'bandpass'
      filter.Q.value = 3
      noise.connect(filter)
      source = noise
      tail = filter
      pitch = filter.frequency
    } else {
      const osc = ac.createOscillator()
      osc.type = wave
      source = osc
      tail = osc
      pitch = osc.frequency
    }
    pitch.setValueAtTime(from, now + at)
    pitch.exponentialRampToValueAtTime(to, now + at + length)

    const gain = ac.createGain()
    gain.gain.setValueAtTime(0.0001, now + at)
    gain.gain.exponentialRampToValueAtTime(peak, now + at + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + at + length)

    tail.connect(gain).connect(out)
    source.start(now + at)
    source.stop(now + at + length + 0.02)
  }
}

export function playCall(type: string, at?: Placement): void {
  const call = CALLS[type]
  if (call) voice(call, at)
}

export function playTell(tell: Tell, at?: Placement): void {
  voice(TELLS[tell], at)
}

/** Taking a hit: a short, dull thud with a grunt under it. */
export function playHurt(variation = 0): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a

  const osc = ac.createOscillator()
  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(180 + variation * 40, now)
  osc.frequency.exponentialRampToValueAtTime(80, now + 0.14)

  const filter = ac.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(1100, now)
  filter.frequency.exponentialRampToValueAtTime(300, now + 0.16)

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(0.42, now + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22)

  osc.connect(filter).connect(gain).connect(out)
  osc.start(now)
  osc.stop(now + 0.24)
}

/** Dying: a long descending groan. */
export function playDeath(): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a

  const osc = ac.createOscillator()
  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(160, now)
  osc.frequency.exponentialRampToValueAtTime(38, now + 1.1)

  const filter = ac.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(900, now)
  filter.frequency.exponentialRampToValueAtTime(160, now + 1.2)

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(0.5, now + 0.05)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.3)

  osc.connect(filter).connect(gain).connect(out)
  osc.start(now)
  osc.stop(now + 1.35)
}

/** A Spitter launching: a wet upward hock. */
export function playSpit(variation = 0, at?: Placement): void {
  const a = audio(at)
  if (!a) return
  const { ac, out, now } = a

  const src = noiseSource(ac)
  if (!src) return
  const filter = ac.createBiquadFilter()
  filter.type = 'bandpass'
  filter.Q.value = 3
  filter.frequency.setValueAtTime(400 + variation * 120, now)
  filter.frequency.exponentialRampToValueAtTime(1800, now + 0.14)

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(0.34, now + 0.02)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18)

  src.connect(filter).connect(gain).connect(out)
  src.start(now)
  src.stop(now + 0.2)
}

/** Acid landing on stone: a short hiss. */
export function playSplat(at?: Placement): void {
  const a = audio(at)
  if (!a) return
  const { ac, out, now } = a

  const src = noiseSource(ac)
  if (!src) return
  const filter = ac.createBiquadFilter()
  filter.type = 'highpass'
  filter.frequency.value = 2200

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.2, now)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22)

  src.connect(filter).connect(gain).connect(out)
  src.start(now)
  src.stop(now + 0.24)
}

/**
 * Picking something up: a two-note blip.
 *
 * Deliberately shorter and quieter than the weapon-switch chirp it sits next
 * to. A pickup happens while you are running and being shot at, so it has to
 * be legible without competing with the thing that is hurting you.
 */
export function playPickup(): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a
  const osc = ac.createOscillator()
  osc.type = 'square'
  osc.frequency.setValueAtTime(520, now)
  osc.frequency.setValueAtTime(780, now + 0.045)
  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.09, now)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11)
  osc.connect(gain).connect(out)
  osc.start(now)
  osc.stop(now + 0.12)
}

/**
 * The door's two levels, 10 dB over what they were (0.11 and 0.05). Stepping into
 * a room now puts a clang before the grind, and at the old level the grind that
 * followed was lost under the music and the clang.
 */
const DOOR_NOISE = 0.35
const DOOR_RUMBLE = 0.16

/**
 * A door grinding upward: noise through a lowpass sweeping up, over a slow
 * rumble.
 *
 * Long on purpose -- it has to cover the whole travel of the leaf, or the
 * sound finishes while the door is still visibly moving and the two stop
 * reading as the same event.
 */
export function playDoor(seconds = 1.1, delay = 0): void {
  const a = audio()
  if (!a) return
  const { ac, out } = a
  const now = a.now + delay

  const src = noiseSource(ac)
  if (!src) return
  const filter = ac.createBiquadFilter()
  filter.type = 'lowpass'
  filter.Q.value = 3
  filter.frequency.setValueAtTime(200, now)
  filter.frequency.exponentialRampToValueAtTime(900, now + seconds)

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(DOOR_NOISE, now + 0.08)
  gain.gain.setValueAtTime(DOOR_NOISE, now + seconds - 0.15)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds)

  // The rumble underneath is what gives it mass. Noise alone reads as a hiss.
  const rumble = ac.createOscillator()
  rumble.type = 'sawtooth'
  rumble.frequency.setValueAtTime(52, now)
  rumble.frequency.linearRampToValueAtTime(38, now + seconds)
  const rumbleGain = ac.createGain()
  rumbleGain.gain.setValueAtTime(DOOR_RUMBLE, now)
  rumbleGain.gain.exponentialRampToValueAtTime(0.0001, now + seconds)

  src.connect(filter).connect(gain).connect(out)
  rumble.connect(rumbleGain).connect(out)
  src.start(now)
  src.stop(now + seconds + 0.05)
  rumble.start(now)
  rumble.stop(now + seconds + 0.05)
}

/** A door that will not open: a dull thump and two descending blips. */
export function playLocked(): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a

  const thump = ac.createOscillator()
  thump.type = 'sine'
  thump.frequency.setValueAtTime(110, now)
  thump.frequency.exponentialRampToValueAtTime(70, now + 0.12)
  const thumpGain = ac.createGain()
  thumpGain.gain.setValueAtTime(0.2, now)
  thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14)
  thump.connect(thumpGain).connect(out)
  thump.start(now)
  thump.stop(now + 0.15)

  const blip = ac.createOscillator()
  blip.type = 'square'
  blip.frequency.setValueAtTime(330, now + 0.06)
  blip.frequency.setValueAtTime(220, now + 0.13)
  const blipGain = ac.createGain()
  blipGain.gain.setValueAtTime(0.0001, now)
  blipGain.gain.setValueAtTime(0.07, now + 0.06)
  blipGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22)
  blip.connect(blipGain).connect(out)
  blip.start(now)
  blip.stop(now + 0.23)
}

/**
 * Finding a secret: a rising arpeggio.
 *
 * Deliberately the most distinctive sound in the game. A secret you are not
 * told you found is a secret you did not find.
 */
export function playSecret(): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a

  const notes = [523, 659, 784, 1047]
  notes.forEach((hz, i) => {
    const at = now + i * 0.09
    const osc = ac.createOscillator()
    osc.type = 'square'
    osc.frequency.setValueAtTime(hz, at)
    const gain = ac.createGain()
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(0.1, at + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.24)
    osc.connect(gain).connect(out)
    osc.start(at)
    osc.stop(at + 0.26)
  })
}

/** Reaching the exit: a long two-note resolve. */
export function playExit(): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a

  for (const [hz, at, length] of [
    [392, 0, 0.3],
    [587, 0.22, 0.75],
  ]) {
    const osc = ac.createOscillator()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(hz, now + at)
    const gain = ac.createGain()
    gain.gain.setValueAtTime(0.0001, now + at)
    gain.gain.exponentialRampToValueAtTime(0.16, now + at + 0.03)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + at + length)
    osc.connect(gain).connect(out)
    osc.start(now + at)
    osc.stop(now + at + length + 0.02)
  }
}

/**
 * One digit of the intermission tally.
 *
 * Kept very short and very quiet: it fires several times a second while a row
 * climbs, and anything with a tail turns into a drone.
 */
export function playTallyTick(): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a
  const osc = ac.createOscillator()
  osc.type = 'square'
  osc.frequency.setValueAtTime(1400, now)
  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.035, now)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02)
  osc.connect(gain).connect(out)
  osc.start(now)
  osc.stop(now + 0.03)
}

/** The lobber letting go: a low wooden thunk, no bang, since that comes later. */
export function playLob(): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a

  const thunk = ac.createOscillator()
  thunk.type = 'triangle'
  thunk.frequency.setValueAtTime(190, now)
  thunk.frequency.exponentialRampToValueAtTime(70, now + 0.12)

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.7, now)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18)

  thunk.connect(gain).connect(out)
  thunk.start(now)
  thunk.stop(now + 0.2)
}

/** A salt lick going off: the longest and deepest thing in the arsenal. */
export function playBoom(variation = 0): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a
  const src = noiseSource(ac)
  if (!src) return

  const filter = ac.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(2600 + variation * 400, now)
  filter.frequency.exponentialRampToValueAtTime(90, now + 0.8)

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(1, now + 0.006)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9)

  const thump = ac.createOscillator()
  thump.type = 'sine'
  thump.frequency.setValueAtTime(95, now)
  thump.frequency.exponentialRampToValueAtTime(28, now + 0.45)
  const thumpGain = ac.createGain()
  thumpGain.gain.setValueAtTime(0.9, now)
  thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55)

  src.connect(filter).connect(gain).connect(out)
  thump.connect(thumpGain).connect(out)
  src.start(now)
  src.stop(now + 0.92)
  thump.start(now)
  thump.stop(now + 0.57)
}

/** The saw's engine, one voice that lives for as long as the saw is up. */
let motor: {
  oscs: OscillatorNode[]
  lfo: OscillatorNode
  depth: GainNode
  body: BiquadFilterNode
  rattle: GainNode
  rattleTone: BiquadFilterNode
  gain: GainNode
  mix: GainNode
} | null = null

/** Clips a wave into a harsh buzz; a clean sawtooth sounds like a synth, not a two-stroke. */
function grit(ac: AudioContext): WaveShaperNode {
  const shaper = ac.createWaveShaper()
  const curve = new Float32Array(257)
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1
    curve[i] = Math.tanh(x * 4)
  }
  shaper.curve = curve
  return shaper
}

/**
 * Scales the engine to sit with the other effects. Measured at full rev under
 * load the unscaled engine peaked near 1.9 at the output and clipped.
 */
const MOTOR_LEVEL = 0.25

/**
 * Run the saw's engine. `revs` is 0 at idle and 1 with the chain at full speed;
 * `load` is 1 while it is biting a creature. `null` puts it away.
 *
 * What says chainsaw is the firing pulse: a harsh buzz whose loudness is chopped
 * at the engine's rate, a lazy putter at idle that runs together into a snarl
 * as it revs, with the chain's rattle as noise on top. Biting bogs the engine
 * down, lower and rougher. A held voice rather than a sound per bite: ten a
 * second would stack ten engines. Parameters glide with a time constant so the
 * pitch swoops rather than steps, and the voice stays up at silence rather than
 * being stopped and rebuilt each time the saw is put away.
 */
export function setSawMotor(state: { revs: number; load: number } | null): void {
  const a = audio()
  if (!a) return
  const { ac, out, now } = a
  if (!motor) {
    if (!state) return
    const buzz = ac.createGain()
    const oscs = [
      ['sawtooth', 1],
      ['sawtooth', 1.012],
      ['square', 2],
    ].map(([type, ratio]) => {
      const osc = ac.createOscillator()
      osc.type = type as OscillatorType
      osc.detune.value = 0
      osc.frequency.value = 60 * (ratio as number)
      osc.connect(buzz)
      osc.start()
      return osc
    })
    // The cylinder: a squarer chop than a sine, which is what a firing pulse is.
    const lfo = ac.createOscillator()
    lfo.type = 'sawtooth'
    lfo.frequency.value = 14
    const depth = ac.createGain()
    const chopped = ac.createGain()
    chopped.gain.value = 0.55
    lfo.connect(depth).connect(chopped.gain)
    lfo.start()
    const body = ac.createBiquadFilter()
    body.type = 'bandpass'
    body.Q.value = 0.9
    const shaper = grit(ac)
    buzz.connect(shaper).connect(body).connect(chopped)
    const gain = ac.createGain()
    gain.gain.value = 0
    // What the voice fades through, so the rattle is not scaled by the engine's level.
    const mix = ac.createGain()
    mix.gain.value = 0
    chopped.connect(gain).connect(mix)

    const rattle = ac.createGain()
    rattle.gain.value = 0
    const rattleTone = ac.createBiquadFilter()
    rattleTone.type = 'bandpass'
    rattleTone.Q.value = 1.4
    const noise = noiseSource(ac)
    if (noise) {
      noise.connect(rattleTone).connect(rattle).connect(mix)
      noise.start()
    }
    mix.connect(out)
    motor = { oscs, lfo, depth, body, rattle, rattleTone, gain, mix }
  }
  const { oscs, lfo, depth, body, rattle, rattleTone, gain, mix } = motor
  if (!state) {
    mix.gain.setTargetAtTime(0, now, 0.04)
    return
  }
  mix.gain.setTargetAtTime(1, now, 0.04)
  const bog = 1 - state.load * 0.25
  const pitch = (48 + state.revs * 70) * bog
  oscs[0].frequency.setTargetAtTime(pitch, now, 0.06)
  oscs[1].frequency.setTargetAtTime(pitch * 1.012, now, 0.06)
  oscs[2].frequency.setTargetAtTime(pitch * 2, now, 0.06)
  // Putter at 11 pulses a second at idle, a snarl at 70 when revved.
  lfo.frequency.setTargetAtTime((11 + state.revs * 60) * bog, now, 0.06)
  depth.gain.setTargetAtTime(0.5 - state.revs * 0.15 + state.load * 0.1, now, 0.06)
  body.frequency.setTargetAtTime(500 + state.revs * 1100 - state.load * 250, now, 0.06)
  rattleTone.frequency.setTargetAtTime(2400 + state.revs * 1800, now, 0.06)
  rattle.gain.setTargetAtTime(0.03 + state.revs * 0.08 + state.load * 0.05, now, 0.06)
  gain.gain.setTargetAtTime((1.6 + state.revs * 1.4 + state.load * 0.5) * MOTOR_LEVEL, now, 0.05)
}

// ------------------------------------------------------- rooms and their gates

/** A struck metal partial: instant attack, exponential ring. */
function ring(
  { ac, out, now }: Sink,
  wave: OscillatorType,
  hertz: number,
  at: number,
  decay: number,
  peak: number,
): void {
  const osc = ac.createOscillator()
  osc.type = wave
  osc.frequency.setValueAtTime(hertz, now + at)
  const g = ac.createGain()
  g.gain.setValueAtTime(0.0001, now + at)
  g.gain.exponentialRampToValueAtTime(peak, now + at + 0.002)
  g.gain.exponentialRampToValueAtTime(0.0001, now + at + decay)
  osc.connect(g).connect(out)
  osc.start(now + at)
  osc.stop(now + at + decay + 0.02)
}

/** Filtered noise with a swept centre and its own envelope. */
function hiss(
  { ac, out, now }: Sink,
  type: BiquadFilterType,
  from: number,
  to: number,
  q: number,
  at: number,
  length: number,
  peak: number,
  rise = 0.004,
): void {
  const src = noiseSource(ac)
  if (!src) return
  const f = ac.createBiquadFilter()
  f.type = type
  f.Q.value = q
  f.frequency.setValueAtTime(from, now + at)
  f.frequency.exponentialRampToValueAtTime(to, now + at + length)
  const g = ac.createGain()
  g.gain.setValueAtTime(0.0001, now + at)
  g.gain.exponentialRampToValueAtTime(peak, now + at + rise)
  g.gain.exponentialRampToValueAtTime(0.0001, now + at + length)
  src.connect(f).connect(g).connect(out)
  src.start(now + at)
  src.stop(now + at + length + 0.02)
}

/** A falling pitch: the body of a thud. */
function thud(
  { ac, out, now }: Sink,
  from: number,
  to: number,
  at: number,
  length: number,
  peak: number,
): void {
  const osc = ac.createOscillator()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(from, now + at)
  osc.frequency.exponentialRampToValueAtTime(to, now + at + length)
  const g = ac.createGain()
  g.gain.setValueAtTime(peak, now + at)
  g.gain.exponentialRampToValueAtTime(0.0001, now + at + length)
  osc.connect(g).connect(out)
  osc.start(now + at)
  osc.stop(now + at + length + 0.02)
}

/** The sink through a fixed gain, so one number sets how loud a whole sound is. */
function scaled(sink: Sink, by: number): Sink {
  const g = sink.ac.createGain()
  g.gain.value = by
  g.connect(sink.out)
  return { ...sink, out: g }
}

/** Hertz of a note `semis` from A4. */
const semitones = (semis: number) => 440 * 2 ** (semis / 12)

/**
 * The room is clear: a fanfare, ta-ta-TAA, the fifth twice and up a fourth to
 * the home note, in A on every level. `delay` is seconds from now; the game
 * asks for 0.4 so it lands after the last creature's cry. It is played with the
 * music dipped (`dipMusic`), which is what keeps its held note from rubbing a
 * semitone against a chord of a level not in A.
 *
 * Target: -23 LUFS momentary maximum, mono, at the default volume.
 */
export function playRoomClear(delay = 0.4, at: Sink | null = audio()): void {
  if (!at) return
  const sink = scaled({ ...at, now: at.now + delay }, 1.26)
  const note = (
    wave: OscillatorType,
    semis: number,
    start: number,
    length: number,
    peak: number,
    vib = 0,
  ) => {
    const { ac, out, now } = sink
    const osc = ac.createOscillator()
    osc.type = wave
    osc.frequency.setValueAtTime(semitones(semis), now + start)
    if (vib > 0) {
      const lfo = ac.createOscillator()
      lfo.frequency.value = 5.5
      const depth = ac.createGain()
      depth.gain.setValueAtTime(0, now + start + 0.12)
      depth.gain.linearRampToValueAtTime(semitones(semis) * vib, now + start + 0.3)
      lfo.connect(depth).connect(osc.frequency)
      lfo.start(now + start)
      lfo.stop(now + start + length + 0.05)
    }
    const g = ac.createGain()
    g.gain.setValueAtTime(0.0001, now + start)
    g.gain.exponentialRampToValueAtTime(peak, now + start + 0.006)
    g.gain.setValueAtTime(peak, now + start + Math.max(0.007, length * 0.55))
    g.gain.exponentialRampToValueAtTime(0.0001, now + start + length)
    osc.connect(g).connect(out)
    osc.start(now + start)
    osc.stop(now + start + length + 0.02)
  }
  // Semitones from A4, so 12 is the home note an octave up.
  note('square', 7, 0, 0.085, 0.085)
  note('square', 7, 0.12, 0.085, 0.085)
  note('square', 12, 0.24, 0.6, 0.095, 0.012)
  note('triangle', 0, 0.24, 0.6, 0.16)
  note('triangle', -5, 0, 0.2, 0.12)
}

/**
 * The bars falling: a chain running out, faster as it goes, and a heavy grille
 * landing at `GATE_TIME` (0.25 s), when the door starts to move. Centred. Most
 * of its weight is low, so it merges with the door's grind if the two overlap:
 * the grind is started at the landing rather than with the press.
 *
 * Target: -28.5 LUFS momentary maximum, mono, at the default volume.
 */
export function playGateDrop(at: Sink | null = audio()): void {
  if (!at) return
  const land = 0.25
  const sink = scaled(at, 1.16)
  for (let i = 0; i < 6; i++) {
    const t = land * (1 - 0.8 ** (i + 1)) * 1.2
    ring(sink, 'square', 1300 - i * 60, t, 0.02, 0.05)
    hiss(sink, 'bandpass', 2600, 2400, 4, t, 0.03, 0.12, 0.001)
  }
  const f = 210
  ring(sink, 'triangle', f, land, 0.6, 0.16)
  ring(sink, 'sine', f * 2.76, land, 0.42, 0.1)
  ring(sink, 'sine', f * 5.4, land, 0.25, 0.06)
  hiss(sink, 'lowpass', 900, 200, 1, land, 0.16, 0.45, 0.002)
  thud(sink, 95, 38, land, 0.2, 0.6)
}

/**
 * The bars rising: a chain hauled up link by link, seated with a deep clunk at
 * `OPEN_TIME` (1.1 s). Centred.
 *
 * Target: -28 LUFS momentary maximum, mono, at the default volume.
 */
export function playGateLift(at: Sink | null = audio()): void {
  if (!at) return
  const top = 1.1
  const sink = scaled(at, 1.9)
  for (let i = 0; i < 7; i++) {
    const t = 0.03 + i * 0.15
    ring(sink, 'triangle', 380 + (i % 2) * 40, t, 0.09, 0.1)
    hiss(sink, 'bandpass', 1900, 1700, 5, t, 0.05, 0.12, 0.001)
  }
  hiss(sink, 'bandpass', 1500, 1900, 9, 0, top, 0.03, 0.25)
  ring(sink, 'triangle', 210 * 1.3, top, 0.35, 0.12)
  thud(sink, 110, 50, top, 0.14, 0.45)
}
