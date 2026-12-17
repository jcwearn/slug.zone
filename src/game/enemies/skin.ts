import * as THREE from 'three'
import { RAMPS } from '../data/palette.ts'
import { lightMaterial } from '../world/lighting.ts'

/**
 * The one hook everything done to a creature's skin goes through: a tint over
 * it, the pallor of brine, a salt crust, the glow that warns of an attack, and
 * what a death does to it: holes eaten through it, salt set over it, char.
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
  /** 0..1: holes eaten through the skin, rimmed in salt, until nothing is left. */
  skinMelt: { value: number }
  /** 0..1: salt set from the feet up. */
  skinStone: { value: number }
  /** 0..1: scorched dark and no longer lit from inside. */
  skinChar: { value: number }
}

export function createSkinUniforms(): SkinUniforms {
  return {
    skinTint: { value: new THREE.Color(0xffffff) },
    skinTintAmount: { value: 0 },
    skinPale: { value: 0 },
    skinCrust: { value: 0 },
    skinGlow: { value: 0 },
    skinMelt: { value: 0 },
    skinStone: { value: 0 },
    skinChar: { value: 0 },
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
        uniform float skinMelt;
        uniform float skinStone;
        uniform float skinChar;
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
        diffuseColor.rgb = mix(diffuseColor.rgb, skinSalt, step(grain, skinCrust * 0.75));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.12, skinChar);
        // Salt climbs from the feet, ragged by the same grain.
        float stoned = step(vSkinAt.y + (grain - 0.5) * 0.12, skinStone);
        diffuseColor.rgb = mix(diffuseColor.rgb, skinSalt * (0.72 + 0.28 * grain), stoned);
        if (skinMelt > 0.0) {
          // Holes widen until they join; the skin round each one is salt-white.
          vec3 q = vSkinAt * 7.0;
          float hole = 0.5 + 0.25 * (sin(q.x * 1.7 + sin(q.z * 1.3) * 2.0) + sin(q.y * 2.1 + q.z * 1.1));
          hole = mix(hole, grain, 0.25) * 0.8 + 0.2 * vSkinAt.y;
          if (hole < skinMelt) discard;
          diffuseColor.rgb = mix(diffuseColor.rgb, skinSalt, step(hole, skinMelt + 0.12));
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        lit
          ? `float edge = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.2);
             outgoingLight += (skinRim + skinTell * skinGlow) * edge;
             outgoingLight += totalEmissiveRadiance * skinGlow * 2.0;
             // Scorched or salted skin does not glow from inside.
             outgoingLight -= totalEmissiveRadiance * max(stoned, skinChar);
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
