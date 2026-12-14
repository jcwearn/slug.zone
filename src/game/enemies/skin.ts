import * as THREE from 'three'
import { RAMPS } from '../data/palette.ts'
import { lightMaterial } from '../world/lighting.ts'

/**
 * The one hook everything done to a creature's skin goes through: a tint over
 * it, the pallor of brine, a salt crust, and the glow that warns of an attack.
 *
 * Each creature on a level has its own uniforms, so one can flash white while
 * its neighbours of the same type do not.
 */

export interface SkinUniforms {
  skinTint: { value: THREE.Color }
  skinTintAmount: { value: number }
  skinPale: { value: number }
  skinCrust: { value: number }
  skinGlow: { value: number }
}

export function createSkinUniforms(): SkinUniforms {
  return {
    skinTint: { value: new THREE.Color(0xffffff) },
    skinTintAmount: { value: 0 },
    skinPale: { value: 0 },
    skinCrust: { value: 0 },
    skinGlow: { value: 0 },
  }
}

const SALT = new THREE.Color(RAMPS.salt[5])
const BRINE = new THREE.Color(0xe4fbf6)
const TELL = new THREE.Color(RAMPS.lime[5])

/**
 * Teach a material the hook. A lit material also takes the level's lamp light
 * and a rim of `rim` round its edge; an unlit one is already at full strength.
 */
export function skinned<M extends THREE.MeshPhongMaterial | THREE.MeshBasicMaterial>(
  material: M,
  uniforms: SkinUniforms,
  rim = 0,
): M {
  const lit = material instanceof THREE.MeshPhongMaterial
  if (lit) lightMaterial(material, 'body')
  const light = material.onBeforeCompile.bind(material)

  material.customProgramCacheKey = () => (lit ? 'creature-lit' : 'creature-unlit')
  material.onBeforeCompile = (shader, renderer) => {
    if (lit) light(shader, renderer)
    Object.assign(shader.uniforms, uniforms, {
      skinRim: { value: new THREE.Color(rim) },
      skinSalt: { value: SALT },
      skinBrine: { value: BRINE },
      skinTell: { value: TELL },
    })
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vSkinAt;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkinAt = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `varying vec3 vSkinAt;
        uniform vec3 skinTint;
        uniform float skinTintAmount;
        uniform float skinPale;
        uniform vec3 skinBrine;
        uniform float skinCrust;
        uniform float skinGlow;
        uniform vec3 skinRim;
        uniform vec3 skinSalt;
        uniform vec3 skinTell;
        void main() {`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Bleached before lighting, so a wet creature still takes the lamps.
        diffuseColor.rgb = mix(diffuseColor.rgb, skinBrine, skinPale);
        // Salt sticks in grains that stay put on the body as it collapses.
        float grain = fract(sin(dot(floor(vSkinAt * 26.0), vec3(12.98, 78.23, 37.72))) * 43758.55);
        diffuseColor.rgb = mix(diffuseColor.rgb, skinSalt, step(grain, skinCrust * 0.75));`,
      )
      .replace(
        '#include <opaque_fragment>',
        lit
          ? `float edge = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.2);
             outgoingLight += (skinRim + skinTell * skinGlow) * edge;
             outgoingLight += totalEmissiveRadiance * skinGlow * 2.0;
             #include <opaque_fragment>`
          : `outgoingLight = mix(outgoingLight, vec3(1.0), skinGlow * 0.6);
             #include <opaque_fragment>`,
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, skinTint, skinTintAmount);`,
      )
  }
  return material
}
