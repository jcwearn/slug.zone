import { audio, type Sink } from './sfx.ts'

/**
 * What a creature sounds like as it dies: a cry of its own, ending in the wet
 * bubbling every death shares, and then what its body does (a fizz, a pop, a
 * thud, crackling salt).
 *
 * Both take the `Sink` they sound into, defaulting to the game's own, so the
 * same code renders offline for measuring how loud a crowd of deaths gets.
 */

/** One swept throat: pitch as [seconds, hertz] points, and how the mouth shapes it. */
interface Throat {
  wave: OscillatorType
  gain: number
  pitch: [number, number][]
  /** A fast wobble of the pitch: [hertz, share of the pitch]. */
  rasp: [number, number]
  /** Where the mouth resonates at the start and the end, and how sharply. */
  mouth: [number, number, number]
  /** A slow wobble of the level, as of something gargling: [hertz, depth]. */
  gargle?: [number, number]
}

interface Cry {
  throats: Throat[]
  /** The wet end: [seconds in, bubbles, highest pitch, gain]. */
  tail: [number, number, number, number]
}

export const CRIES: Record<string, Cry> = {
  // A thin shriek that jumps up, cracks and falls.
  grub: {
    throats: [
      {
        wave: 'sawtooth',
        gain: 0.224,
        pitch: [
          [0, 1150],
          [0.05, 2300],
          [0.12, 1900],
          [0.34, 520],
        ],
        rasp: [62, 0.16],
        mouth: [2600, 1100, 2.2],
      },
    ],
    tail: [0.24, 3, 760, 0.112],
  },
  // A retch, gargled and choking on its own acid.
  spitter: {
    throats: [
      {
        wave: 'sawtooth',
        gain: 0.595,
        pitch: [
          [0, 420],
          [0.09, 880],
          [0.2, 620],
          [0.52, 150],
        ],
        rasp: [38, 0.22],
        mouth: [1500, 480, 3],
        gargle: [21, 0.7],
      },
    ],
    tail: [0.34, 5, 560, 0.263],
  },
  // A balloon let go.
  slimebloat: {
    throats: [
      {
        wave: 'triangle',
        gain: 0.348,
        pitch: [
          [0, 240],
          [0.07, 640],
          [0.36, 70],
        ],
        rasp: [26, 0.1],
        mouth: [900, 260, 1.2],
      },
    ],
    tail: [0.2, 6, 340, 0.209],
  },
  // A bellow that gives out.
  brute: {
    throats: [
      {
        wave: 'sawtooth',
        gain: 0.4,
        pitch: [
          [0, 190],
          [0.1, 330],
          [0.3, 270],
          [0.78, 58],
        ],
        rasp: [31, 0.2],
        mouth: [820, 300, 2.4],
      },
      {
        wave: 'square',
        gain: 0.12,
        pitch: [
          [0, 385],
          [0.1, 660],
          [0.3, 530],
          [0.7, 130],
        ],
        rasp: [47, 0.25],
        mouth: [1500, 600, 3],
      },
    ],
    tail: [0.5, 4, 260, 0.2],
  },
  // A hollow moan from inside the shell.
  shellback: {
    throats: [
      {
        wave: 'triangle',
        gain: 0.384,
        pitch: [
          [0, 300],
          [0.08, 520],
          [0.26, 430],
          [0.62, 120],
        ],
        rasp: [17, 0.07],
        mouth: [620, 420, 6],
      },
      {
        wave: 'sawtooth',
        gain: 0.0992,
        pitch: [
          [0, 600],
          [0.08, 1040],
          [0.26, 850],
          [0.55, 240],
        ],
        rasp: [52, 0.1],
        mouth: [1240, 800, 8],
      },
    ],
    tail: [0.44, 3, 420, 0.0868],
  },
  // Two throats, one high over one low, going down together for two seconds.
  matriarch: {
    throats: [
      {
        wave: 'sawtooth',
        gain: 0.46,
        pitch: [
          [0, 130],
          [0.16, 520],
          [0.6, 400],
          [1.1, 260],
          [2, 38],
        ],
        rasp: [29, 0.2],
        mouth: [1100, 260, 2],
      },
      {
        wave: 'sawtooth',
        gain: 0.196,
        pitch: [
          [0, 700],
          [0.14, 1750],
          [0.5, 1400],
          [0.62, 1650],
          [1.5, 240],
        ],
        rasp: [71, 0.2],
        mouth: [2300, 700, 2.4],
      },
    ],
    tail: [1.1, 9, 420, 0.276],
  },
  // No throat: eggs going, one after another.
  clutch: { throats: [], tail: [0, 4, 900, 0.442] },
}

/**
 * A cry as a creature of `type` gives it. `variation` (0 to 1) bends the pitch
 * a little so a pack is not one voice; `stifled` is a death in brine, shorter,
 * duller and quieter; `scale` thins a crowd.
 */
export function playCry(
  type: string,
  variation = 0.5,
  stifled = false,
  scale = 1,
  sink: Sink | null = audio(),
): void {
  const cry = CRIES[type]
  if (!sink || !cry) return
  const { ac, out, now } = sink
  const bend = 0.92 + variation * 0.16
  const squeeze = stifled ? 0.7 : 1
  const bus = ac.createGain()
  bus.gain.value = scale * (stifled ? 0.6 : 1)
  if (stifled) {
    const dull = ac.createBiquadFilter()
    dull.type = 'lowpass'
    dull.frequency.value = 900
    bus.connect(dull).connect(out)
  } else bus.connect(out)

  for (const throat of cry.throats) {
    const end = now + throat.pitch[throat.pitch.length - 1][0] * squeeze
    const osc = ac.createOscillator()
    osc.type = throat.wave
    osc.frequency.setValueAtTime(throat.pitch[0][1] * bend, now)
    const rasp = ac.createOscillator()
    rasp.type = 'triangle'
    rasp.frequency.value = throat.rasp[0] * bend
    const depth = ac.createGain()
    depth.gain.setValueAtTime(throat.pitch[0][1] * throat.rasp[1], now)
    for (const [at, hz] of throat.pitch.slice(1)) {
      osc.frequency.exponentialRampToValueAtTime(hz * bend, now + at * squeeze)
      depth.gain.linearRampToValueAtTime(hz * throat.rasp[1], now + at * squeeze)
    }
    rasp.connect(depth).connect(osc.frequency)

    const mouth = ac.createBiquadFilter()
    mouth.type = 'bandpass'
    mouth.Q.value = throat.mouth[2]
    mouth.frequency.setValueAtTime(throat.mouth[0], now)
    mouth.frequency.exponentialRampToValueAtTime(throat.mouth[1], end)
    // Some of the throat goes round the mouth, or a sharp one is only a whistle.
    const chest = ac.createGain()
    chest.gain.value = 0.25

    const level = ac.createGain()
    level.gain.setValueAtTime(0.0001, now)
    level.gain.exponentialRampToValueAtTime(throat.gain, now + 0.014)
    level.gain.setValueAtTime(throat.gain, now + (end - now) * 0.45)
    level.gain.exponentialRampToValueAtTime(0.0001, end)
    osc.connect(mouth).connect(level)
    osc.connect(chest).connect(level)

    let last: AudioNode = level
    if (throat.gargle) {
      const [rate, share] = throat.gargle
      const wet = ac.createGain()
      wet.gain.value = 1 - share / 2
      const lfo = ac.createOscillator()
      lfo.frequency.value = rate
      const amount = ac.createGain()
      amount.gain.value = share / 2
      lfo.connect(amount).connect(wet.gain)
      lfo.start(now)
      lfo.stop(end)
      level.connect(wet)
      last = wet
    }
    last.connect(bus)
    osc.start(now)
    rasp.start(now)
    osc.stop(end + 0.02)
    rasp.stop(end + 0.02)
  }

  // Bubbles: each a drop in pitch that ends on a little rise, every one lower.
  const [start, count, top, gain] = cry.tail
  for (let i = 0; i < count; i++) {
    const at = now + start * squeeze + i * (0.055 + ((i * 7 + variation * 5) % 3) * 0.014)
    const hz = top * bend * 0.82 ** i * (i % 2 ? 1.2 : 1)
    const osc = ac.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(hz, at)
    osc.frequency.exponentialRampToValueAtTime(hz * 0.45, at + 0.035)
    osc.frequency.exponentialRampToValueAtTime(hz * 0.8, at + 0.06)
    const level = ac.createGain()
    level.gain.setValueAtTime(0.0001, at)
    level.gain.exponentialRampToValueAtTime(gain, at + 0.006)
    level.gain.exponentialRampToValueAtTime(0.0001, at + 0.07)
    osc.connect(level).connect(bus)
    osc.start(at)
    osc.stop(at + 0.08)
  }
}

/** What a body does as it goes, by moment. */
export type Remains = 'melt' | 'pop' | 'thud' | 'set' | 'crumble' | 'wither'

/**
 * One second of white noise per context, from a fixed sequence: an offline
 * render of the same deaths must come out the same each time.
 */
const noises = new WeakMap<BaseAudioContext, AudioBuffer>()
function noiseFor(ac: BaseAudioContext): AudioBuffer {
  let buffer = noises.get(ac)
  if (!buffer) {
    buffer = ac.createBuffer(1, ac.sampleRate, ac.sampleRate)
    const data = buffer.getChannelData(0)
    let seed = 1
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      data[i] = (seed / 4294967296) * 2 - 1
    }
    noises.set(ac, buffer)
  }
  return buffer
}

/** A burst of filtered noise `at` seconds from now. */
function wash(
  sink: Sink,
  scale: number,
  type: BiquadFilterType,
  from: number,
  to: number,
  length: number,
  peak: number,
  q = 1,
  at = 0,
): void {
  const { ac, out, now } = sink
  const src = ac.createBufferSource()
  src.buffer = noiseFor(ac)
  src.loop = true
  const filter = ac.createBiquadFilter()
  filter.type = type
  filter.Q.value = q
  filter.frequency.setValueAtTime(from, now + at)
  filter.frequency.exponentialRampToValueAtTime(to, now + at + length)
  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, now + at)
  gain.gain.exponentialRampToValueAtTime(peak * scale, now + at + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + at + length)
  src.connect(filter).connect(gain).connect(out)
  // Each burst reads from its own place in the noise, or a run of them is one sound.
  src.start(now + at, (at * 7.3 + from / 9000) % 1)
  src.stop(now + at + length + 0.02)
}

/** A falling sine: the knock of something heavy. */
function knock(
  sink: Sink,
  scale: number,
  from: number,
  to: number,
  length: number,
  peak: number,
  at = 0,
): void {
  const { ac, out, now } = sink
  const osc = ac.createOscillator()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(from, now + at)
  osc.frequency.exponentialRampToValueAtTime(to, now + at + length)
  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, now + at)
  gain.gain.exponentialRampToValueAtTime(peak * scale, now + at + 0.006)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + at + length)
  osc.connect(gain).connect(out)
  osc.start(now + at)
  osc.stop(now + at + length + 0.02)
}

/** What the body itself does under the cry. `big` is a boss or a one-blow kill; `scale` thins a crowd. */
export function playRemains(
  beat: Remains,
  big: boolean,
  scale = 1,
  sink: Sink | null = audio(),
): void {
  if (!sink) return
  const more = big ? 1.35 : 1
  if (beat === 'melt') {
    // Salt on a slug: a fizz that thins out, with spits in it.
    wash(sink, scale, 'bandpass', 5200, 1500, big ? 2 : 0.95, 0.38 * more, 0.8)
    for (let i = 0; i < (big ? 12 : 6); i++) {
      wash(sink, scale, 'highpass', 4200, 3000, 0.03, 0.09, 1, 0.1 + i * 0.11 + (i % 3) * 0.03)
    }
  } else if (beat === 'pop') {
    knock(sink, scale, big ? 150 : 230, big ? 34 : 60, big ? 0.4 : 0.18, 0.6 * more)
    wash(sink, scale, 'bandpass', 1500, 260, big ? 0.5 : 0.28, 0.6 * more, 0.8)
    // The lumps coming down.
    for (let i = 0; i < 4; i++) knock(sink, scale, 260 - i * 30, 90, 0.06, 0.16, 0.42 + i * 0.07)
  } else if (beat === 'thud') {
    knock(sink, scale, big ? 90 : 140, big ? 32 : 52, big ? 0.34 : 0.2, 0.75 * more)
    wash(sink, scale, 'lowpass', 900, 200, 0.16, 0.35 * more)
  } else if (beat === 'set') {
    // Crackling as it sets: dry ticks, closer and closer.
    for (let i = 0; i < 7; i++) {
      wash(sink, scale, 'highpass', 5200, 4200, 0.02, 0.3, 1, 0.15 * (1 - 0.72 ** i))
    }
  } else if (beat === 'crumble') {
    wash(sink, scale, 'highpass', 2600, 1400, big ? 1 : 0.5, 0.3 * more)
    for (let i = 0; i < (big ? 16 : 8); i++) {
      wash(
        sink,
        scale,
        'bandpass',
        2400 - i * 110,
        900,
        0.04,
        0.26,
        3,
        0.03 + i * 0.045 + (i % 3) * 0.02,
      )
    }
  } else {
    // Wither: a short dry hiss.
    wash(sink, scale, 'bandpass', 5200, 900, 0.5, 0.4, 2.2)
  }
}
