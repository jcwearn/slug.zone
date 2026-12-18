import * as THREE from 'three'

/**
 * A classic four-tick crosshair with a centre gap.
 *
 * Drawn into the 320x200 render target rather than as a DOM element over the
 * canvas. A DOM crosshair renders at the display's real resolution -- a
 * hairline-sharp cross over a chunky pixelated world, which breaks the look
 * immediately. Going through the render target gives it the same
 * nearest-neighbour upscale as everything else.
 *
 * The centre gap matters: a solid cross hides what you are aiming at, which at
 * this resolution can be most of a Grub.
 */

/** Pixels across, in the 320x200 picture. Odd, so the centre is a pixel of its own. */
export const CROSSHAIR_SIZE = 13
const MID = (CROSSHAIR_SIZE - 1) / 2
/** Pixels between the centre and the first of each tick; the outline of both fills them. */
const GAP = 2
const TICK = 3

const LIME = [0x54, 0xe5, 0x08, 255]
const CENTRE = [0xea, 0xff, 0xd6, 255]
const DARK = [5, 8, 4, 230]

/**
 * The crosshair as RGBA, row by row. Exported so a test can read the pixels.
 *
 * Ticks are one pixel thick with a one-pixel dark outline inside the same
 * 13 pixels: without it the lime disappears against a pale wall. Written as
 * pixels rather than canvas strokes so no edge is antialiased and a tick can
 * never come out fatter than its twin.
 */
export function crosshairPixels(): Uint8Array {
  const data = new Uint8Array(CROSSHAIR_SIZE * CROSSHAIR_SIZE * 4)
  const put = (x: number, y: number, colour: number[]) =>
    data.set(colour, (y * CROSSHAIR_SIZE + x) * 4)
  const rim = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) put(x + dx, y + dy, DARK)
  }
  const inner = GAP + 1
  const outer = GAP + TICK
  for (let i = inner; i <= outer; i++) {
    rim(MID + i, MID)
    rim(MID - i, MID)
    rim(MID, MID + i)
    rim(MID, MID - i)
  }
  rim(MID, MID)
  for (let i = inner; i <= outer; i++) {
    put(MID + i, MID, LIME)
    put(MID - i, MID, LIME)
    put(MID, MID + i, LIME)
    put(MID, MID - i, LIME)
  }
  put(MID, MID, CENTRE)
  return data
}

function crosshairTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(crosshairPixels(), CROSSHAIR_SIZE, CROSSHAIR_SIZE)
  tex.magFilter = THREE.NearestFilter
  tex.minFilter = THREE.NearestFilter
  tex.generateMipmaps = false
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

export class Crosshair {
  readonly mesh: THREE.Mesh
  private readonly texture: THREE.Texture

  constructor() {
    this.texture = crosshairTexture()
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: this.texture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        fog: false,
      }),
    )
    // Dead centre of the overlay camera, in front of the weapon. renderOrder
    // keeps it above the viewmodel regardless of depth.
    // One texel to one pixel of the 320x200 picture (60 degrees vertical, plane at 0.05).
    // The picture is an even number of pixels across and the crosshair an odd number,
    // so it sits half a pixel right and down to put its centre on a pixel, not an edge.
    const pixel = (2 * 0.05 * Math.tan(Math.PI / 6)) / 200
    this.mesh.position.set(pixel / 2, -pixel / 2, -0.05)
    this.mesh.scale.setScalar(CROSSHAIR_SIZE * pixel)
    this.mesh.renderOrder = 999
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.texture.dispose()
  }
}
