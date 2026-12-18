import * as THREE from 'three'
import { FOG } from '../data/palette.ts'
import type { LightGrid } from './lightgrid.ts'
import type { Level } from './level.ts'
import { SLIME_GLSL, SLIME_HEAD, slimeUniforms } from './slimefilm.ts'

/**
 * The GPU side of the level's light: the scene's lamps-off lighting, the baked
 * grid every world material samples by world position, and banded fog.
 */

/**
 * One set of uniforms for every world material. Creature materials are cached
 * for the life of the page while the grid changes with each level, so they all
 * point here and a level change swaps the value once.
 */
const uniforms = {
  lightGrid: { value: null as THREE.Texture | null },
  /** The level's size in world units. */
  lightExtent: { value: new THREE.Vector2(1, 1) },
  lightCell: { value: 1 },
  lightHeight: { value: 1 },
}

/** Upload a level's grid and point the materials at it. Dispose with the level. */
export function useLightGrid(level: Level, grid: LightGrid): THREE.DataTexture {
  const tex = new THREE.DataTexture(grid.data, grid.width, grid.height, THREE.RGBAFormat)
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  uniforms.lightGrid.value = tex
  uniforms.lightExtent.value.set(level.width * level.cellSize, level.height * level.cellSize)
  uniforms.lightCell.value = level.cellSize
  uniforms.lightHeight.value = level.wallHeight
  return tex
}

/**
 * `surface` is the level itself, told apart into floor, ceiling and wall by
 * which way each face points. `body` is anything standing in the room, which
 * takes the light at its own spot and only a little of the corner shading.
 */
export type LitRole = 'surface' | 'body'

const SAMPLE: Record<LitRole, string> = {
  surface: /* glsl */ `
    float wallness = 1.0 - step(0.5, abs(vLightNormal.y));
    // A wall reads the grid half a cell out into the room it faces: at the face
    // itself it would be sampling the inside of its own block.
    vec2 at = vLightPosition.xz + vLightNormal.xz * wallness * lightCell * 0.5;
    vec4 baked = texture2D(lightGrid, at / lightExtent);
    float ao = baked.a;
    vec3 lamps = baked.rgb * 2.0;
    float up = clamp(vLightPosition.y / lightHeight, 0.0, 1.0);
    if (wallness > 0.5) {
      ao *= mix(0.45, 1.0, smoothstep(0.0, 0.5, up));
      lamps *= mix(0.4, 1.0, smoothstep(0.0, 0.8, up));
    } else if (vLightNormal.y < 0.0) {
      ao *= 0.8;
      lamps *= 0.7;
    }`,
  body: /* glsl */ `
    vec4 baked = texture2D(lightGrid, vLightPosition.xz / lightExtent);
    float ao = mix(1.0, baked.a, 0.35);
    vec3 lamps = baked.rgb * 2.0;`,
}

export function lightMaterial<M extends THREE.Material>(material: M, role: LitRole): M {
  material.customProgramCacheKey = () => `lit-${role}`
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, role === 'surface' ? slimeUniforms : {})
    shader.vertexShader = shader.vertexShader
      .replace(
        'void main() {',
        'varying vec3 vLightPosition;\nvarying vec3 vLightNormal;\nvoid main() {',
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 lightAt = vec4(transformed, 1.0);
        vec3 lightFacing = objectNormal;
        // The props are instanced: without this every copy reads the light
        // at the level's corner instead of where it stands.
        #ifdef USE_INSTANCING
          lightAt = instanceMatrix * lightAt;
          lightFacing = mat3(instanceMatrix) * lightFacing;
        #endif
        vLightPosition = (modelMatrix * lightAt).xyz;
        vLightNormal = normalize(mat3(modelMatrix) * lightFacing);`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `varying vec3 vLightPosition;
        varying vec3 vLightNormal;
        uniform sampler2D lightGrid;
        uniform vec2 lightExtent;
        uniform float lightCell;
        uniform float lightHeight;
        ${role === 'surface' ? SLIME_HEAD : ''}
        void main() {`,
      )
      // Before the lamps, so the film is lit as the floor it lies on.
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        ${role === 'surface' ? SLIME_GLSL : ''}`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          ${SAMPLE[role]}
          reflectedLight.directDiffuse *= mix(1.0, ao, 0.6);
          reflectedLight.indirectDiffuse *= ao;
          reflectedLight.indirectDiffuse += diffuseColor.rgb * lamps * ao;
          ${role === 'surface' ? SOFT_CEILING : ''}
        }`,
      )
  }
  return material
}

/**
 * Where the light a surface receives starts to ease off, and the most it can reach, as a multiple
 * of the surface's own colour. A near wall under the lantern and a shot's flash would otherwise
 * clip to a flat block and lose its texture; this bends the sum towards `LIGHT_TOP` instead.
 */
const LIGHT_KNEE = 0.7
const LIGHT_TOP = 1.35

const SOFT_CEILING = /* glsl */ `
  // The light as a multiple of the colour it falls on, bent so a bright sum keeps its differences.
  vec3 lightSum = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(diffuseColor.rgb, vec3(0.004));
  float lightMost = max(lightSum.r, max(lightSum.g, lightSum.b));
  float lightRoom = ${(LIGHT_TOP - LIGHT_KNEE).toFixed(2)};
  if (lightMost > ${LIGHT_KNEE.toFixed(2)}) {
    float held = (${LIGHT_KNEE.toFixed(2)} + lightRoom * (1.0 - exp(-(lightMost - ${LIGHT_KNEE.toFixed(2)}) / lightRoom))) / lightMost;
    reflectedLight.directDiffuse *= held;
    reflectedLight.indirectDiffuse *= held;
  }`

/**
 * A point light's strength is `1 / max(distance ^ decay, LANTERN_PACE)`: flat inside the distance
 * where the two meet, so the lantern lights what is at arm's length as it lights what is a pace
 * off, rather than burning it out. 4.2 is 2.4 world units at the lantern's decay of 1.6.
 */
const LANTERN_PACE = 4.2

/** Fog in six steps, dithered at the seams, in place of three.js's smooth fade. */
const BANDED_FOG = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  vec2 fogDither = mod(floor(gl_FragCoord.xy), 2.0);
  float fogThreshold = (fogDither.x * 2.0 + abs(fogDither.y - fogDither.x) + 0.5) / 4.0;
  fogFactor = clamp(floor(fogFactor * 6.0 + fogThreshold) / 6.0, 0.0, 1.0);
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif
`

/**
 * Set the world scene's fog and lights, and hand back the player's lantern.
 *
 * Besides the fog chunk it replaces the point-light attenuation chunk, so EVERY point light in
 * the scene (the lantern, the exit drain's, the reveal's) is flat inside `LANTERN_PACE`.
 *
 * The fog chunk is replaced for every material, which reaches only this scene:
 * the weapon and HUD scenes have no fog. It must happen before the first
 * frame compiles anything.
 */
export function lightWorld(scene: THREE.Scene): THREE.PointLight {
  THREE.ShaderChunk.fog_fragment = BANDED_FOG
  THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin.replace(
    '1.0 / max( pow( lightDistance, decayExponent ), 0.01 )',
    `1.0 / max( pow( lightDistance, decayExponent ), ${LANTERN_PACE.toFixed(2)} )`,
  )
  scene.fog = new THREE.FogExp2(FOG, 0)
  scene.background = new THREE.Color(FOG)
  // Low, so the lamps and corners are what shape a room.
  scene.add(new THREE.AmbientLight(0xc8d4ff, 0.22))
  scene.add(new THREE.HemisphereLight(0x8090a0, 0x302010, 0.2))
  const lantern = new THREE.PointLight(0xbfe08a, 30, 16, 1.6)
  scene.add(lantern)
  return lantern
}
