import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { mulberry32 } from '../engine/math.ts'
import { Tracers } from '../weapons/tracers.ts'
import { parseLevel } from './level.ts'
import { LEVELS } from './levels/index.ts'
import { GLOW_TIME, Reveal } from './reveal.ts'

/**
 * SLZ-48, the approved plan: an opening secret throws dust and gold glints and
 * lights up briefly.
 */
const level = parseLevel(LEVELS[0])
const secret = level.cells.find((c) => c.secretWall)!
/** One cell west of the panel, where the hall side of E1M1's secret is. */
const player = { x: secret.x - 0.5, z: secret.z + 0.5 }

/** Where every grain now showing is. */
function grains(tracers: Tracers): THREE.Vector3[] {
  const shown: THREE.Vector3[] = []
  const matrix = new THREE.Matrix4()
  for (let i = 0; i < tracers.mesh.count; i++) {
    tracers.mesh.getMatrixAt(i, matrix)
    const scale = new THREE.Vector3().setFromMatrixScale(matrix)
    if (scale.x > 0) shown.push(new THREE.Vector3().setFromMatrixPosition(matrix))
  }
  return shown
}

describe('a secret giving way', () => {
  it('throws its dust on the side the player is standing', () => {
    const tracers = new Tracers()
    new Reveal().burst(level, secret, player, tracers, mulberry32(1))
    tracers.update(1 / 60)

    const thrown = grains(tracers)
    expect(thrown.length).toBeGreaterThan(50)
    for (const grain of thrown) expect(grain.x).toBeLessThan(secret.x * level.cellSize)
  })

  it('flashes a light that has died away a moment later', () => {
    const reveal = new Reveal()
    expect(reveal.light.intensity).toBe(0)

    reveal.burst(level, secret, player, new Tracers(), mulberry32(1))
    expect(reveal.light.intensity).toBeGreaterThan(10)

    reveal.update(GLOW_TIME)
    expect(reveal.light.intensity).toBe(0)
  })

  it('is put out by a restart', () => {
    const reveal = new Reveal()
    reveal.burst(level, secret, player, new Tracers(), mulberry32(1))
    reveal.clear()
    expect(reveal.light.intensity).toBe(0)
  })
})
