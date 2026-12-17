import { describe, expect, it } from 'vitest'
import { createPlayer, updatePlayer, WALK_SPEED, type PlayerState } from './controller.ts'
import {
  REFILL_SECONDS,
  REST_SECONDS,
  RESUME_FRACTION,
  RUN_MULTIPLIER,
  SPRINT_SECONDS,
  SPRINT_ROLL,
  sprintLift,
  sprintRoll,
  WALK_BOB_RISE,
} from './sprint.ts'
import type { Action } from '../engine/input.ts'
import { parseLevel } from '../world/level.ts'
import type { LevelSource } from '../world/types.ts'

/**
 * The sprint meter, from the captain's asks: "Sprinting looks a bit goofy as it
 * has the same amount of head bob as regular movement" and "limit sprinting
 * maybe with a sprint meter so players can't sprint indefinitely". The numbers
 * are the approved plan's: 6 seconds full, 4 to refill after a half second's
 * rest, walking until half full once dry.
 */

const STEP = 1 / 60
const LENGTH = 80
const hall: LevelSource = {
  id: 'sprint-fixture',
  name: 'Fixture',
  music: 'none',
  cellSize: 4,
  wallHeight: 4,
  floorTex: 'damp',
  ceilingTex: 'concrete',
  fog: 0,
  legend: { '#': { wall: 'brick' }, '.': { floor: true } },
  grid: ['#'.repeat(LENGTH), '#' + '.'.repeat(LENGTH - 2) + '#', '#'.repeat(LENGTH)],
  entities: [{ type: 'player', x: 1.5, z: 1.5 }],
  par: 0,
}
const level = parseLevel(hall)

/** A player facing along the hall, which runs in x. */
function startPlayer(): PlayerState {
  const player = createPlayer(level)
  player.yaw = -Math.PI / 2
  return player
}

/** Advance `seconds` holding `held`; returns the x walked in each tick. */
function play(player: PlayerState, held: Action[], seconds: number): number[] {
  const down = new Set<Action>(held)
  const input = { isDown: (a: Action) => down.has(a), consumeLook: () => ({ yaw: 0, pitch: 0 }) }
  const steps: number[] = []
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    const x = player.x
    updatePlayer(player, level, input, STEP)
    steps.push(player.x - x)
  }
  return steps
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

describe('the sprint meter', () => {
  it('lets a full meter cover six seconds at the sprint speed, then walks', () => {
    const player = startPlayer()
    const sprinting = sum(play(player, ['forward', 'run'], SPRINT_SECONDS))
    expect(sprinting).toBeCloseTo(WALK_SPEED * RUN_MULTIPLIER * SPRINT_SECONDS, 1)
    // The two seconds after are walked, not sprinted, with the meter still short of half.
    const after = sum(play(player, ['forward', 'run'], 2))
    expect(after).toBeCloseTo(WALK_SPEED * 2, 1)
  })

  it('walks from dry until the meter is half full, a rest and two seconds later', () => {
    const player = startPlayer()
    play(player, ['forward', 'run'], SPRINT_SECONDS + 0.1)
    expect(player.sprint.dry).toBe(true)
    const steps = play(player, ['forward', 'run'], 4)
    const resumed = steps.findIndex((d) => d > WALK_SPEED * STEP * 1.5)
    const expected =
      REST_SECONDS + (SPRINT_SECONDS * RESUME_FRACTION * REFILL_SECONDS) / SPRINT_SECONDS
    expect(resumed * STEP).toBeGreaterThan(expected - 0.1)
    expect(resumed * STEP).toBeLessThan(expected + 0.1)
  })

  it('costs nothing while standing still, even with Shift held', () => {
    const player = startPlayer()
    play(player, ['run'], 5)
    expect(player.sprint.charge).toBe(SPRINT_SECONDS)
  })

  it('refills in four seconds after a rest, from empty', () => {
    const player = startPlayer()
    play(player, ['forward', 'run'], SPRINT_SECONDS + 0.1)
    play(player, [], REST_SECONDS + REFILL_SECONDS - 0.2)
    expect(player.sprint.charge).toBeLessThan(SPRINT_SECONDS)
    play(player, [], 0.4)
    expect(player.sprint.charge).toBe(SPRINT_SECONDS)
  })

  it('starts a new level, which builds a new player, with the meter full', () => {
    const player = startPlayer()
    play(player, ['forward', 'run'], SPRINT_SECONDS + 0.1)
    expect(player.sprint.dry).toBe(true)
    // main.ts's beginLevel does exactly this on a new level and a new run.
    Object.assign(player, createPlayer(level))
    expect(player.sprint).toMatchObject({ charge: SPRINT_SECONDS, dry: false, stride: 0 })
  })
})

describe('the sprint stride', () => {
  /** Bounces a second: the eye's bob phase turns once per bounce. */
  function beat(held: Action[]): number {
    const player = startPlayer()
    // Let the stride finish easing, then count over a second.
    play(player, held, 0.5)
    const from = player.bobPhase
    play(player, held, 1)
    return (player.bobPhase - from) / (2 * Math.PI)
  }

  it('bounces as often sprinting as walking, where it once bounced 1.75 times as fast', () => {
    const walking = beat(['forward'])
    const sprinting = beat(['forward', 'run'])
    expect(sprinting).toBeCloseTo(walking, 1)
    expect(walking).toBeCloseTo(3.7, 1)
  })

  it('leaves the rise a shot reads at the walk height while sprinting', () => {
    const player = startPlayer()
    let peak = 0
    const down = new Set<Action>(['forward', 'run'])
    const input = { isDown: (a: Action) => down.has(a), consumeLook: () => ({ yaw: 0, pitch: 0 }) }
    for (let i = 0; i < 120; i++) {
      updatePlayer(player, level, input, STEP)
      peak = Math.max(peak, Math.abs(player.eyeOffset))
    }
    expect(peak).toBeLessThanOrEqual(WALK_BOB_RISE + 1e-9)
  })

  it('adds the sprint rise and a roll to the picture only once the stride has eased in', () => {
    expect(sprintLift(Math.PI / 2, 0)).toBe(0)
    expect(sprintRoll(Math.PI, 0)).toBe(0)
    // Total camera rise at the top of a bounce is 0.058.
    expect(WALK_BOB_RISE + sprintLift(Math.PI / 2, 1)).toBeCloseTo(0.058, 6)
    expect(sprintRoll(Math.PI, 1)).toBeCloseTo(SPRINT_ROLL, 6)
  })

  it('eases in over a fifth of a second, not at once', () => {
    const player = startPlayer()
    play(player, ['forward', 'run'], 0.1)
    expect(player.sprint.stride).toBeGreaterThan(0.3)
    expect(player.sprint.stride).toBeLessThan(0.7)
    play(player, ['forward', 'run'], 0.15)
    expect(player.sprint.stride).toBe(1)
  })
})
