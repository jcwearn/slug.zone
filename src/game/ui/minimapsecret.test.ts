import { beforeAll, describe, expect, it, vi } from 'vitest'
import { generateLevel } from '../rooms/generate.ts'
import { createExplored, revealFrom } from '../world/explored.ts'
import { parseLevel } from '../world/level.ts'

/**
 * SLZ-93: the map draws a hidden wall as plain wall until it has opened, so the only clue on it is
 * the blank ground beside a room.
 */

const painted: { colour: string; x: number; y: number }[] = []

/** A drawing surface that remembers only which colour each rectangle was filled with. */
const ctx2d: Record<string, unknown> = new Proxy(
  { fillStyle: '' },
  {
    get: (state: Record<string, unknown>, name: string) =>
      name === 'fillStyle'
        ? state.fillStyle
        : name === 'fillRect'
          ? (x: number, y: number) => painted.push({ colour: String(state.fillStyle), x, y })
          : () => {},
    set: (state: Record<string, unknown>, name: string, value: unknown) => {
      state[name] = value
      return true
    },
  },
)

beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }),
  })
})

const level = parseLevel(
  Array.from({ length: 30 }, (_, i) => generateLevel(0, i + 1))
    .map((f) => f.source)
    .find((source) => parseLevel(source).plan?.secret)!,
)
const secret = level.plan!.secret!

/** The colours the map paints the hidden wall's cell and the wall cell beside it with. */
async function colours(): Promise<{ hidden: string; plain: string }> {
  const { Minimap, minimapLayout } = await import('./minimap.ts')
  const map = new Minimap(level)
  const explored = createExplored(level)
  const x = secret.x - secret.dx + 0.5
  const z = secret.z - secret.dz + 0.5
  revealFrom(level, explored, x, z)
  painted.length = 0
  map.update(level, explored, x, z, 0, 1)
  const { scale } = minimapLayout(level)
  const colourAt = (cx: number, cz: number) =>
    painted.find((p) => p.x === cx * scale && p.y === cz * scale)!.colour
  // Along the wall, where the generator keeps a flat stretch of plain wall.
  const beside = level.cells[(secret.z + secret.dx) * level.width + secret.x + secret.dz]
  expect(beside.wall).toBeTruthy()
  return { hidden: colourAt(secret.x, secret.z), plain: colourAt(beside.x, beside.z) }
}

describe('the automap beside a hidden wall', () => {
  it('draws it as the wall beside it until it opens, and as a door after', async () => {
    const shut = await colours()
    expect(shut.hidden).toBe(shut.plain)

    const cell = level.cells[secret.z * level.width + secret.x]
    cell.open = true
    const open = await colours()
    cell.open = false
    expect(open.hidden).not.toBe(open.plain)
  })
})
