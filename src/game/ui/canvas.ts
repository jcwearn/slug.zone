import * as THREE from 'three'

export interface CanvasQuad {
  ctx: CanvasRenderingContext2D
  texture: THREE.CanvasTexture
  /** A unit quad in the screen layer's 0..1 space; the caller sizes and places it. */
  mesh: THREE.Mesh
  dispose(): void
}

/**
 * A 2D canvas shown in the 320x200 picture, sampled nearest so its pixels stay
 * square. The canvas must keep its size: three.js allocates the texture once.
 */
export function canvasQuad(width: number, height: number): CanvasQuad {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d context unavailable')

  const texture = new THREE.CanvasTexture(canvas)
  texture.magFilter = THREE.NearestFilter
  texture.minFilter = THREE.NearestFilter
  texture.generateMipmaps = false
  texture.colorSpace = THREE.SRGBColorSpace

  const geometry = new THREE.PlaneGeometry(1, 1)
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  })

  return {
    ctx,
    texture,
    mesh: new THREE.Mesh(geometry, material),
    dispose() {
      geometry.dispose()
      material.dispose()
      texture.dispose()
    },
  }
}
