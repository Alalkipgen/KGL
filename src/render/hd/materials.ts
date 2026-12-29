/**
 * HD 3D's chunk material: the Classic surface shader without its baked light, lit for real, with PBR
 * albedo, normal and roughness from the texture arrays picked by the Surface Code. Walls darken where they
 * meet the ground, glass and zinc mirror the sky, and props that a 3D model replaces are folded away.
 */
import {
  MeshDepthMaterial,
  MeshStandardMaterial,
  type DataTexture,
  type Vector2,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { MAX_BAYS, SURFACE } from '../../world/format';
import { CUT } from '../leaves';
import { surfaceShader } from '../materials';
import { LAYER, type HdAssets } from './assets';

const PARS = /* glsl */ `
uniform sampler2DArray kglColour;
uniform sampler2DArray kglDetail;
uniform vec3 kglMean[6];
vec2 kglUv = vec2(0.0);
float kglLayer = 0.0;
float kglRough = 0.9;
float kglMetal = 0.0;
float kglBump = 1.0;
bool kglLeaf = false;
`;

const COLOUR = /* glsl */ `
{
  float code = vColor.a * 255.0 - 1.0;
  float surface = floor((code + 0.5) / 32.0);
  float bay = max(code - surface * 32.0, 0.0);
  bool flatBay = fwidth(code) < 1e-4;
  vec3 nw = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  kglLeaf = surface == ${SURFACE.foliage}.0;
  bool metal = surface == ${SURFACE.metal}.0;
  // Vehicles, cows and other solid things keep their own paint, with no wall texture.
  bool solid = surface == ${SURFACE.plain}.0 && bay > ${MAX_BAYS - 0.5};
  vec3 paint = vColor.rgb;
  // Takes the baked sun and most of the fake shade near the ground back out of walls.
  if (!metal && !kglLeaf && !solid && abs(nw.y) < 0.9) {
    float shade = 0.825 + 0.125 * (nw.x + nw.z) * 0.7071;
    vec3 tint = shade > 0.825 ? vec3(1.04, 1.0, 0.94) : vec3(0.93, 0.97, 1.06);
    float ground = mix(0.6, 1.0, clamp(vWorld.y / 2.5, 0.0, 1.0));
    paint /= tint * shade * mix(1.0, ground, 0.75);
  }
  vec3 c = kglSurface(paint, code);
  // Metres along the wall: from the bay where it has one, else from where the wall stands.
  float along = flatBay ? dot(vWorld.xz, normalize(vec2(-nw.z, nw.x) + 1e-5)) : bay * 3.0;
  if (metal) {
    // The ridges run down the slope, about 0.2 m apart.
    kglLayer = ${LAYER.metal}.0;
    kglUv = vec2(along / 2.0, vWorld.y / max(length(nw.xz), 0.3) / 2.0);
  } else if (surface == ${SURFACE.timber}.0 || surface == ${SURFACE.planks}.0 || surface == ${SURFACE.door}.0) {
    // Turned a quarter, so the boards stand upright.
    kglLayer = ${LAYER.wood}.0;
    kglUv = flatBay ? vec2(along, vWorld.y) / 2.2 : vec2(vWorld.y, -along) / 2.2;
  } else {
    kglLayer = ${LAYER.plaster}.0;
    kglUv = abs(nw.y) > 0.9 ? vWorld.xz / 3.0 : vec2(along / 3.0, vWorld.y / 1.5);
  }
  // Contact shade where walls meet the ground, so buildings sit heavily on it.
  if (!kglLeaf && !solid && abs(nw.y) < 0.9) c *= mix(0.5, 1.0, smoothstep(0.0, 1.8, vWorld.y));
  if (kglLeaf) {
    kglRough = 0.85;
  } else if (solid) {
    kglRough = 0.7;
    kglBump = 0.0;
  } else {
    vec3 tex = texture(kglColour, vec3(kglUv, kglLayer)).rgb / kglMean[int(kglLayer)];
    float strength = (metal ? 0.9 : 0.75) * (1.0 - kglGlass);
    c *= mix(vec3(1.0), tex, strength);
    float rough = texture(kglDetail, vec3(kglUv, kglLayer)).b;
    kglRough = mix(metal ? clamp(rough * 0.8, 0.32, 0.6) : clamp(rough * 1.1, 0.7, 1.0), 0.05, kglGlass);
    // Zinc sheets mirror the sky.
    kglMetal = metal ? 0.42 : 0.0;
    kglBump = 1.0 - kglGlass;
  }
  diffuseColor.rgb = c;
}
`;

const NORMAL = /* glsl */ `
if (kglLeaf) {
  // Leaves face up as much as their card does, so crowns are lit softly from above.
  normal = normalize(mix(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), 0.75));
} else {
  vec3 map = vec3((texture(kglDetail, vec3(kglUv, kglLayer)).rg * 2.0 - 1.0) * kglBump, 0.0);
  map.z = sqrt(max(1.0 - dot(map.xy, map.xy), 0.05));
  vec3 q0 = dFdx(-vViewPosition);
  vec3 q1 = dFdy(-vViewPosition);
  vec2 st0 = dFdx(kglUv);
  vec2 st1 = dFdy(kglUv);
  vec3 q1perp = cross(q1, normal);
  vec3 q0perp = cross(normal, q0);
  vec3 t = q1perp * st0.x + q0perp * st1.x;
  vec3 b = q1perp * st0.y + q0perp * st1.y;
  float det = max(dot(t, t), dot(b, b));
  float scale = det == 0.0 ? 0.0 : inversesqrt(det);
  normal = normalize((t * map.x + b * map.y) * scale + normal * map.z);
}
`;

/** A vertex with an anchor near the swap centre belongs to a prop whose 3D model is drawn instead. */
const SWAPPED = /* glsl */ `
if (anchor.z > 0.0 && distance(anchor.xy / 16.0, kglSwap) < anchor.z) transformed = vec3(0.0);
`;

const vertex = (shader: WebGLProgramParametersWithUniforms) => {
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      '#include <common>\nattribute vec2 leaf;\nattribute vec3 anchor;\nuniform vec2 kglSwap;\nvarying vec2 vLeaf;\nvarying vec3 vWorld;',
    )
    .replace('#include <begin_vertex>', `#include <begin_vertex>\nvLeaf = leaf;\n${SWAPPED}`)
    .replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    );
};

export function hdCityMaterial(
  assets: HdAssets,
  leafAtlas: { value: DataTexture },
  swapCentre: { value: Vector2 },
): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, flatShading: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      leafAtlas,
      kglSwap: swapCentre,
      kglColour: { value: assets.colour },
      kglDetail: { value: assets.detail },
      kglMean: { value: assets.means },
    });
    vertex(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${surfaceShader(true)}\n${PARS}`)
      .replace('#include <color_fragment>', COLOUR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = kglRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = kglMetal;')
      .replace('#include <normal_fragment_maps>', NORMAL)
      // Panes reflect the sky far more than the wall around them.
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectSpecular *= 1.0 + 2.5 * kglGlass;');
  };
  material.customProgramCacheKey = () => 'kgl-hd-city';
  return material;
}

/** For the shadow map: leaf cards cast the shape of their leaves, not of the card. */
export function leafDepthMaterial(leafAtlas: { value: DataTexture }): MeshDepthMaterial {
  const material = new MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.leafAtlas = leafAtlas;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 leaf;\nvarying vec2 vLeaf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeaf = leaf;');
    // Only leaves have atlas coordinates.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D leafAtlas;\nvarying vec2 vLeaf;')
      .replace(
        'void main() {',
        `void main() {\n  if (vLeaf.x > 0.0 && texture2D(leafAtlas, vLeaf).a < ${CUT}) discard;`,
      );
  };
  material.customProgramCacheKey = () => 'kgl-hd-leaf-depth';
  return material;
}