import { mulberry32 } from '../engine/math.ts'
import { playCry, playRemains, type Remains } from './cries.ts'

/**
 * How loud a run of the same sound is. Each time a kind sounds its load goes
 * up and the next one is quieter by `1 / (1 + weight * load)`; the load drains
 * at `perSecond`. Six Grubs dying in a row are a crowd, not six solos.
 */
export class Crowd {
  private readonly load = new Map<string, number>()

  constructor(
    private readonly weight: number,
    private readonly cap: number,
    private readonly perSecond: number,
  ) {}

  /** Let the loads drain by `dt` seconds. */
  step(dt: number): void {
    for (const [key, load] of this.load) {
      this.load.set(key, Math.max(0, load - this.perSecond * dt))
    }
  }

  /** The gain for `key` sounding now; it makes the next one quieter. */
  take(key: string): number {
    const load = this.load.get(key) ?? 0
    this.load.set(key, Math.min(this.cap, load + 1))
    return 1 / (1 + this.weight * load)
  }
}

export interface DeathVoices {
  cry: (type: string, variation: number, stifled: boolean, scale: number) => void
  remains: (beat: Remains, big: boolean, scale: number) => void
}

const GAME_VOICES: DeathVoices = {
  cry: (type, variation, stifled, scale) => playCry(type, variation, stifled, scale),
  remains: (beat, big, scale) => playRemains(beat, big, scale),
}

/**
 * The sound of every death in a tick, played at the end of it.
 *
 * Each kind of cry sounds once a tick however many die, and each kind of
 * body sound likewise, because six copies of one sound stacked on the same
 * instant were three times as loud as the game can play. Its own random
 * stream varies the cries, so no gameplay draw moves.
 */
export class DeathSounds {
  private readonly rng = mulberry32(0x5eed)
  private readonly cries = new Map<string, boolean>()
  private readonly bodies = new Map<Remains, boolean>()
  private readonly cryCrowd = new Crowd(0.6, 4, 2.5)
  private readonly bodyCrowd = new Crowd(1, 4, 2.5)

  constructor(private readonly voices: DeathVoices = GAME_VOICES) {}

  /** A creature of `type` has died. It is stifled when it died in brine. */
  cry(type: string, stifled: boolean): void {
    this.cries.set(type, (this.cries.get(type) ?? true) && stifled)
  }

  /** A body does something: loud if any body doing it this tick is big. */
  body(beat: Remains, big: boolean): void {
    this.bodies.set(beat, big || (this.bodies.get(beat) ?? false))
  }

  /** Sound what was asked this tick, once of each kind. */
  flush(dt: number): void {
    this.cryCrowd.step(dt)
    this.bodyCrowd.step(dt)
    for (const [type, stifled] of this.cries) {
      this.voices.cry(type, this.rng(), stifled, this.cryCrowd.take('cry'))
    }
    for (const [beat, big] of this.bodies) {
      this.voices.remains(beat, big, this.bodyCrowd.take(beat))
    }
    this.cries.clear()
    this.bodies.clear()
  }
}
