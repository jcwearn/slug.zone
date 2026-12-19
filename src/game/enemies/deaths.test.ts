import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { RAMPS } from '../data/palette.ts'
import { parseLevel } from '../world/level.ts'
import e1m1 from '../world/levels/e1m1.ts'
import { DeathStage } from './deaths.ts'
import { ENEMIES, NESTS } from './definitions.ts'
import type { DeathLook, Killer } from './deathlook.ts'
import { spawnEnemy } from './enemy.ts'
import { damage, douse, ignite } from './fsm.ts'
import { buildEnemyView } from './render.ts'
import { lowestHung } from '../world/ceiling.fixture.ts'

// The approved plan for better creature deaths. What it holds is picture: the
// body never goes through the floor, the eyes go white on the tick of death,
// pools are the creature's own colour, and loose pieces are gone in time.

const STEP = 1 / 30
const level = parseLevel(e1m1)
const DRAWN = { ...ENEMIES, ...NESTS }
const player = { x: 1.5, z: 1.5 }

/** A kill that the plan says ends in each look, for a creature that does not always burst. */
const KILLS: [DeathLook, Killer, boolean][] = [
  ['melt', 'gun', false],
  ['keel', 'sprinkler', false],
  ['salt', 'lick', false],
  ['burst', 'saw', false],
  ['wither', 'gun', true],
]

function dies(id: string, by: Killer, brined: boolean, stage: DeathStage) {
  const enemy = spawnEnemy(id, 3.5, 3.5)
  const view = buildEnemyView(enemy.def)
  if (brined) douse(enemy.mind, enemy.def, 0)
  damage(enemy.mind, enemy.def, enemy.mind.hp, () => 1)
  view.group.scale.setScalar(enemy.def.height * level.wallHeight)
  const look = stage.begin(view, enemy, { by, x: player.x, z: player.z }, player, level)
  return { enemy, view, look }
}

/** Whether a part is drawn: it and everything holding it are visible. */
function drawn(part: THREE.Object3D): boolean {
  return part.visible && (part.parent === null || drawn(part.parent))
}

/**
 * The lowest world y of any vertex of anything drawn under `object`. Measured
 * on the vertices: a box round a turned body reaches lower than the body does.
 */
function lowest(object: THREE.Object3D): number {
  object.updateMatrixWorld(true)
  const at = new THREE.Vector3()
  let low = Infinity
  object.traverse((part) => {
    if (!(part instanceof THREE.Mesh) || !drawn(part)) return
    const points = part.geometry.getAttribute('position')
    for (let i = 0; i < points.count; i++) {
      low = Math.min(low, at.fromBufferAttribute(points, i).applyMatrix4(part.matrixWorld).y)
    }
  })
  return low
}

/** The highest world y of any vertex of anything drawn under `object`, eyes included. */
function highest(object: THREE.Object3D): number {
  object.updateMatrixWorld(true)
  const at = new THREE.Vector3()
  let high = -Infinity
  object.traverse((part) => {
    if (!(part instanceof THREE.Mesh) || !drawn(part)) return
    const points = part.geometry.getAttribute('position')
    for (let i = 0; i < points.count; i++) {
      high = Math.max(high, at.fromBufferAttribute(points, i).applyMatrix4(part.matrixWorld).y)
    }
  })
  return high
}

/** The lowest world y of any vertex of any drawn piece the stage owns, and what it was. */
function lowestPiece(stage: DeathStage): { y: number; what: string } {
  const m = new THREE.Matrix4()
  const at = new THREE.Vector3()
  let low = { y: Infinity, what: 'nothing' }
  for (const mesh of stage.meshes) {
    const points = mesh.geometry.getAttribute('position')
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m)
      if (m.elements[0] === 0 && m.elements[5] === 0) continue
      for (let p = 0; p < points.count; p++) {
        const y = at.fromBufferAttribute(points, p).applyMatrix4(m).y
        if (y < low.y) low = { y, what: `${mesh.geometry.type} ${i}` }
      }
    }
  }
  return low
}

function run(stage: DeathStage, seconds: number, each?: (t: number) => void) {
  for (let t = 0; t < seconds; t += STEP) {
    stage.update(STEP)
    each?.(t)
  }
}

describe.each(Object.keys(DRAWN))('%s dying', (id) => {
  const kills = KILLS.filter(([look]) => look === 'wither' || !DRAWN[id].rooted || look === 'burst')

  it.each(kills)('never goes through the floor as it %s', (_look, by, brined) => {
    // The bug it keeps out: the old death rolled the body about its base, and a
    // body turned over on its back has its eyes lowest, not its skin.
    const stage = new DeathStage()
    const { view } = dies(id, by, brined, stage)
    run(stage, 6, (t) => {
      expect(lowest(view.group), `${id} ${by} at ${t.toFixed(2)}s`).toBeGreaterThanOrEqual(-1e-6)
      const piece = lowestPiece(stage)
      expect(piece.y, `${id} ${by} ${piece.what} at ${t.toFixed(2)}s`).toBeGreaterThanOrEqual(-1e-6)
    })
  })

  // The ask to keep the tallest poses under the ceiling: the Brute keeling over reared to 5.4 in a
  // room 4 tall, and the Matriarch's burst swelled her past it.
  it.each(kills)('stays under what hangs over it as it %s', (_look, by, brined) => {
    const stage = new DeathStage()
    const { view } = dies(id, by, brined, stage)
    const most = lowestHung(id, level.wallHeight, level.cellSize)
    run(stage, 6, (t) => {
      expect(highest(view.group), `${id} ${by} at ${t.toFixed(2)}s`).toBeLessThanOrEqual(
        most + 1e-9,
      )
    })
  })
})

describe('a creature dying', () => {
  it('gets the look the plan gives its killer', () => {
    for (const [look, by, brined] of KILLS) {
      const stage = new DeathStage()
      expect(dies('grub', by, brined, stage).look).toBe(look)
    }
  })

  it.each(Object.keys(DRAWN))('turns the eyes of a %s white on the tick it dies', (id) => {
    const stage = new DeathStage()
    const { view } = dies(id, 'gun', false, stage)
    const eyes = [view.calm, view.enraged]
      .flatMap((look) => look?.children ?? [])
      .filter((part): part is THREE.Mesh => part instanceof THREE.Mesh && part.name === '')
    // A clutch is an egg: it has no eyes to turn.
    if (id !== 'clutch') expect(eyes.length).toBeGreaterThan(0)
    const white = new THREE.Color(RAMPS.salt[6])
    for (const eye of eyes) {
      if (view.glints.includes(eye)) expect(eye.visible).toBe(false)
      else expect((eye.material as THREE.MeshPhongMaterial).color.getHex()).toBe(white.getHex())
    }
  })

  it('leaves the pool in its own colour with a rim of the trails, never red', () => {
    const pools = new Set<number>()
    for (const id of Object.keys(DRAWN)) {
      const stage = new DeathStage()
      const { view } = dies(id, 'gun', false, stage)
      const pool = (view.puddle.material as THREE.MeshPhongMaterial).color
      const { h, s } = pool.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace)
      const red = (h < 0.04 || h > 0.96) && s > 0.4
      expect(red, `${id} pool ${pool.getHexString()}`).toBe(false)
      pools.add(pool.getHex())
      const rim = view.puddle.getObjectByName('rim') as THREE.Mesh
      expect((rim.material as THREE.MeshPhongMaterial).color.getHex()).toBe(
        new THREE.Color(RAMPS.moss[4]).getHex(),
      )
    }
    expect(pools.size).toBe(Object.keys(DRAWN).length)
  })

  it('chars when it was burning', () => {
    const stage = new DeathStage()
    const enemy = spawnEnemy('grub', 3.5, 3.5)
    ignite(enemy.mind, 2)
    damage(enemy.mind, enemy.def, enemy.mind.hp, () => 1)
    const view = buildEnemyView(enemy.def)
    stage.begin(view, enemy, { by: 'gun', ...player }, player, level)
    stage.update(STEP)
    expect(view.skin.skinChar.value).toBeGreaterThan(0.5)
    const plain = dies('grub', 'gun', false, stage)
    stage.update(STEP)
    expect(plain.view.skin.skinChar.value).toBe(0)
  })

  it('changes nothing the game reads', () => {
    const stage = new DeathStage()
    const enemy = spawnEnemy('brute', 3.5, 3.5)
    damage(enemy.mind, enemy.def, enemy.mind.hp, () => 1)
    const before = JSON.stringify(enemy)
    stage.begin(buildEnemyView(enemy.def), enemy, { by: 'saw', ...player }, player, level)
    run(stage, 3)
    expect(JSON.stringify(enemy)).toBe(before)
  })

  // The brief: lumps go within 12 s, splats within 20 s, and the pool and the
  // body stay for the level.
  it.each(KILLS.map(([look, by, brined]) => [look, by, brined] as const))(
    'leaves nothing loose past its time, but keeps the pool: %s',
    (look, by, brined) => {
      const stage = new DeathStage()
      const { view } = dies('brute', by, brined, stage)
      // Each piece lives from when it is thrown, which is up to two seconds in.
      run(stage, 12 + 2)
      expect(stage.pieces.lumps + stage.pieces.salt + stage.pieces.foam).toBe(0)
      run(stage, 20 - 12 + 2)
      expect(stage.pieces.splats).toBe(0)
      run(stage, 30)
      if (look !== 'wither') expect(view.puddle.visible).toBe(true)
      // Only a body that dissolves or crumbles is gone; the rest stay lying there.
      const gone = look === 'melt' || look === 'salt' || look === 'burst'
      expect(view.body.visible).toBe(!gone)
    },
  )

  it('throws pieces when it bursts', () => {
    const stage = new DeathStage()
    dies('brute', 'saw', false, stage)
    run(stage, 0.5)
    expect(stage.pieces.lumps).toBeGreaterThan(10)
  })
})

describe('with reduced motion', () => {
  it.each(KILLS)('shakes and throws nothing as it %s, and is still gone', (_look, by, brined) => {
    const stage = new DeathStage()
    stage.still = true
    const { view } = dies('brute', by, brined, stage)
    let most = 0
    run(stage, 3, () => {
      const { x, y, z } = view.body.rotation
      most = Math.max(most, Math.abs(x), Math.abs(z), Math.abs(y))
      expect(Object.values(stage.pieces).reduce((a, b) => a + b, 0)).toBe(0)
    })
    // Withering turns the body a little, as a body draws in; nothing else moves it.
    expect(most).toBeLessThanOrEqual(brined ? 1 : 0)
  })

  it('shows a burst ring at its full reach straight away, then fades it', () => {
    const stage = new DeathStage()
    stage.still = true
    const { enemy } = dies('slimebloat', 'gun', false, stage)
    stage.update(STEP)
    const ring = stage.group.children.find(
      (c) => c instanceof THREE.Mesh && c.geometry instanceof THREE.RingGeometry && c.visible,
    ) as THREE.Mesh
    expect(ring.scale.x).toBeCloseTo(enemy.def.deathBurst!.radius * level.cellSize, 6)
    expect((ring.material as THREE.MeshBasicMaterial).opacity).toBeLessThan(0.9)
  })
})

describe('a burst ring', () => {
  it.each(['slimebloat', 'matriarch'])('grows to exactly how far a %s hurts', (id) => {
    const stage = new DeathStage()
    const { enemy } = dies(id, 'gun', false, stage)
    run(stage, 0.3)
    const ring = stage.group.children.find(
      (c) => c instanceof THREE.Mesh && c.geometry instanceof THREE.RingGeometry && c.visible,
    ) as THREE.Mesh
    const reach = enemy.def.deathBurst!.radius * level.cellSize
    expect(ring.scale.x).toBeGreaterThan(reach * 0.99)
    expect(ring.scale.x).toBeLessThanOrEqual(reach)
  })

  it('is not drawn for a creature whose burst does not hurt', () => {
    const stage = new DeathStage()
    dies('grub', 'saw', false, stage)
    run(stage, 0.3)
    const shown = stage.group.children.filter(
      (c) => c instanceof THREE.Mesh && c.geometry instanceof THREE.RingGeometry && c.visible,
    )
    expect(shown).toHaveLength(0)
  })
})
