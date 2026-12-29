/**
 * The materials of HD 3D's models. Vehicles, stalls, sandbags and Weapons carry their paint in vertex
 * colours, the alpha giving the shine; alpha 1 marks paint that each instance tints. Trees add the foliage
 * atlas: leaves on cards that sway in the wind, bark tiled up their trunks.
 */
import {
  DoubleSide,
  MeshDepthMaterial,
  MeshStandardMaterial,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';

/** How metallic the shiniest paint is. */
export function surfaceMaterial(metal = 0.4): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <color_vertex>',
      `vColor = color;
#ifdef USE_INSTANCING_COLOR
  if (color.a > 0.999) vColor.rgb *= instanceColor.rgb;
#endif`,
    );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vColor.rgb;')
      .replace(
        '#include <roughnessmap_fragment>',
        `float kglGloss = vColor.a > 0.999 ? 0.9 : vColor.a;
float roughnessFactor = mix(0.86, 0.22, kglGloss);`,
      )
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = ${metal.toFixed(2)} * kglGloss * kglGloss;`);
  };
  material.customProgramCacheKey = () => `kgl-hd-surface-${metal}`;
  return material;
}

/** Leaves bend a little in the wind, each tree at its own time. */
const SWAY = /* glsl */ `
#ifdef USE_INSTANCING
if (uv.x < 1.5) {
  vec2 place = instanceMatrix[3].xz;
  float sway = sin(kglTime * 1.7 + place.x * 0.6 + place.y * 0.4 + position.y * 1.3 + position.x) * 0.035
    * clamp(position.y / 3.0, 0.0, 1.5);
  transformed.x += sway;
  transformed.z += sway * 0.6;
}
#endif
`;

/** The atlas: leaves in its left half, bark in the right tiled from u = 10, plain paint from u = 20. */
const TEXEL = /* glsl */ `
#ifdef USE_MAP
{
  vec2 dx = dFdx(vMapUv);
  vec2 dy = dFdy(vMapUv);
  if (vMapUv.x < 15.0) {
    bool bark = vMapUv.x > 5.0;
    vec2 at = bark ? vec2(0.5 + 0.5 * fract(vMapUv.x - 10.0), fract(vMapUv.y)) : vec2(vMapUv.x * 0.5, vMapUv.y);
    diffuseColor *= textureGrad(map, at, dx * vec2(0.5, 1.0), dy * vec2(0.5, 1.0));
  }
}
#endif
`;

function patchFoliage(shader: WebGLProgramParametersWithUniforms, time: { value: number }) {
  shader.uniforms.kglTime = time;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform float kglTime;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAY}`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', TEXEL);
}

/** The trees' material and the depth material their shadows are cast with. */
export function foliageMaterials(atlas: Texture, time: { value: number }) {
  const material = new MeshStandardMaterial({
    map: atlas,
    vertexColors: true,
    roughness: 0.75,
    side: DoubleSide,
    alphaTest: 0.4,
    alphaToCoverage: true,
  });
  material.onBeforeCompile = (shader) => {
    patchFoliage(shader, time);
    shader.fragmentShader = shader.fragmentShader
      // Cards face up and out whichever side is seen, so crowns are lit softly from above.
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
      // Light through the leaves, so the shaded side never turns black.
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
#ifdef USE_MAP
if (vMapUv.x < 1.5) totalEmissiveRadiance += diffuseColor.rgb * 0.12;
#endif`,
      );
  };
  material.customProgramCacheKey = () => 'kgl-hd-foliage';
  const depth = new MeshDepthMaterial({ map: atlas, alphaTest: 0.5, side: DoubleSide });
  depth.onBeforeCompile = (shader) => patchFoliage(shader, time);
  depth.customProgramCacheKey = () => 'kgl-hd-foliage-depth';
  return { material, depth };
}
