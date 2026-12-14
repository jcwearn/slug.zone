/**
 * The two waveforms a sound chip has that Web Audio does not. Pure.
 */

/**
 * Harmonics of a pulse wave of the given duty cycle.
 *
 * Built from a finite series rather than by shaping a saw, so nothing above the
 * last harmonic exists to fold back down as the hiss a naive square has.
 */
export function pulsePartials(duty: number, harmonics: number): number[] {
  return Array.from({ length: harmonics }, (_, i) => {
    const k = i + 1
    return (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty)
  })
}

/**
 * The NES noise channel: a 15-bit linear-feedback shift register, clocked at
 * `rate` and held between clocks. It repeats every 32767 clocks.
 */
export function lfsrNoise(rate: number, length: number, sampleRate: number): Float32Array {
  const out = new Float32Array(length)
  let register = 1
  let phase = 0
  for (let i = 0; i < length; i++) {
    phase += rate / sampleRate
    while (phase >= 1) {
      const feedback = (register & 1) ^ ((register >> 1) & 1)
      register = (register >> 1) | (feedback << 14)
      phase -= 1
    }
    out[i] = register & 1 ? -1 : 1
  }
  return out
}

/** Noise clock for one of the chip's period settings. */
export const noiseRate = (period: number): number => 1789773 / period
