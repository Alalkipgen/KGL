/**
 * Unlit materials with procedural surface detail: windows, planks, corrugated metal, stains and grain
 * come from the shader, so the Render Pack needs no textures or UVs. The surface code is in vertex alpha.
 * Only plants and painted signs use a texture, the atlas drawn in code.
 */
import {
  MeshBasicMaterial,
  type MeshBasicMaterialParameters,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { MAX_BAYS, SURFACE } from '../world/format';
import { createLeafAtlas, CUT } from './leaves';

export const NOISE = /* glsl */ `
float kglHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float kglNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(kglHash(i), kglHash(i + vec2(1.0, 0.0)), f.x),
             mix(kglHash(i + vec2(0.0, 1.0)), kglHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Fades detail finer than the pixel, so it never shimmers.
float kglFade(float cell, float pixel) {
  return clamp(1.5 - pixel / cell * 2.0, 0.0, 1.0);
}
// 1 inside [lo, hi], with edges one pixel soft.
float kglBox(float v, float lo, float hi, float pixel) {
  float w = max(pixel, 1e-4);
  return clamp((v - lo) / w + 0.5, 0.0, 1.0) * clamp((hi - v) / w + 0.5, 0.0, 1.0);
}
`;

/**
 * The surface shader of the chunk meshes. Classic bakes the sun into its colours; HD 3D passes unlit paint
 * in and lights it for real, so `hd` leaves the light out, keeps the corrugation to the normal map and marks
 * glass in `kglGlass`.
 */
export const surfaceShader = (hd: boolean) => /* glsl */ `
varying vec3 vWorld;
varying vec2 vLeaf;
uniform sampler2D leafAtlas;
${NOISE}
// Linear colours.
const vec3 FRAME = vec3(0.82, 0.77, 0.65);
const vec3 GLASS = vec3(0.022, 0.033, 0.047);
const vec3 GLINT = vec3(0.16, 0.22, 0.3);
const vec3 SHUTTER_GREEN = vec3(0.07, 0.15, 0.09);
const vec3 SHUTTER_BLUE = vec3(0.05, 0.14, 0.24);
const vec3 SHUTTER_WOOD = vec3(0.09, 0.045, 0.022);
const vec3 RUST = vec3(0.19, 0.055, 0.02);
const vec3 SUN = normalize(vec3(1.0, 1.5, 1.0));
float kglGlass = 0.0;

vec3 kglSurface(vec3 base, float code) {
  vec3 dx = dFdx(vWorld);
  vec3 dy = dFdy(vWorld);
  vec3 n = normalize(cross(dx, dy));
  float pixel = length(abs(dx) + abs(dy));
  float bayPixel = fwidth(code);
  float surface = floor((code + 0.5) / 32.0);
  float bay = max(code - surface * 32.0, 0.0);
  float y = vWorld.y;
  // Metres along a wall or an eave. The vertex data gives it exactly; a normal from derivatives does not.
  float s = bay * 3.0;
  float spixel = bayPixel * 3.0;
  // Gables have one bay value all over, so their boards lie flat. Cells measured along s start half a
  // cell off, so rounding around that value cannot turn them into speckles.
  bool flatBay = bayPixel < 1e-4;
  // The same light as the baked walls.
  float light = ${hd ? '1.0' : '(0.825 + 0.125 * (n.x + n.z) * 0.7071) * mix(0.6, 1.0, clamp(y / 2.5, 0.0, 1.0))'};
  vec3 c = base;

  if (surface == ${SURFACE.foliage}.0) {
    // Leaf cards: the light is baked into the vertex colours.
    vec4 leaf = texture2D(leafAtlas, vLeaf);
    if (leaf.a < ${CUT}) discard;
    return c * leaf.rgb * 2.0;
  }

  // Vehicles, cows and other solid things carry their own light and take no wall weathering.
  if (surface == ${SURFACE.plain}.0 && bay > ${MAX_BAYS - 0.5}) return c;

  if (surface == ${SURFACE.metal}.0) {
${hd ? '' : `    c *= 0.68 + 0.44 * max(dot(n, SUN), 0.0);
    float ridge = cos(s * 31.4);
    c *= 1.0 + 0.16 * ridge * kglFade(0.12, spixel);
`}    // Sheets overlap in rows up the slope.
    c *= 1.0 - 0.25 * kglBox(fract(y / 0.7), 0.0, 0.07, fwidth(y) / 0.7) * kglFade(0.3, pixel);
    float sheet = kglHash(vec2(floor(s / 0.8 + 0.37), floor(y / 0.7)));
    c *= mix(1.0, 0.9 + 0.2 * sheet, kglFade(0.7, pixel));
    float streaks = mix(0.5, kglNoise(vec2(s * 4.0, y * 1.6)), kglFade(0.25, spixel));
    float rust = kglNoise(vWorld.xz * 0.35) * 0.7 + streaks * 0.3;
    return mix(c, RUST, smoothstep(0.55, 0.78, rust) * 0.7);
  }

  if (surface == ${SURFACE.door}.0) {
    // Here the bay runs 0 to 1 across the door.
    float boards = kglBox(fract(bay * 5.0), 0.0, 0.08, bayPixel * 5.0) * kglFade(0.2, pixel);
    c *= 1.0 - 0.35 * boards;
    c *= 1.0 - 0.6 * kglBox(bay, 0.485, 0.515, bayPixel);
    float frame = 1.0 - kglBox(bay, 0.07, 0.93, bayPixel) * kglBox(y, -1.0, 2.16, fwidth(y));
    c = mix(c, FRAME * light * 0.75, frame);
    float handle = kglBox(bay, 0.55, 0.6, bayPixel) * kglBox(y, 1.0, 1.1, fwidth(y));
    return mix(c, FRAME * 0.9, handle);
  }

  if (surface == ${SURFACE.plain}.0 && n.y > 0.9) {
    // Flat concrete roofs and terraces.
    float stain = kglNoise(vWorld.xz * 0.6) * 0.65 + kglNoise(vWorld.xz * 2.7) * 0.35;
    return c * (0.75 + 0.45 * stain);
  }
  if (abs(n.y) > 0.5) return c;

  // Walls: uneven paint, rain streaks and mud splashed up from the ground.
  float patchy = kglNoise(vec2(s * 0.7, y * 1.1));
  c *= 0.9 + 0.2 * patchy;
  float streak = kglNoise(vec2(s * 4.0, y * 0.35));
  c *= 1.0 - 0.1 * smoothstep(0.55, 0.9, streak) * kglFade(0.25, pixel);
  float mud = 1.0 - smoothstep(0.05, 0.7, y - 0.35 * kglNoise(vec2(s * 2.3, 3.0)));
  c = mix(c, c * vec3(0.75, 0.55, 0.38), mud * 0.7);

  if (surface == ${SURFACE.timber}.0 || surface == ${SURFACE.planks}.0) {
    float across = flatBay ? y : s;
    float width = flatBay ? fwidth(y) : spixel;
    float board = floor(across / 0.22 + 0.5);
    float gap = kglBox(fract(across / 0.22 + 0.5), 0.0, 0.09, width / 0.22) * kglFade(0.22, width);
    c *= mix(1.0, 0.8 + 0.4 * kglHash(vec2(board, 7.0)), kglFade(0.22, width));
    c *= 1.0 - 0.45 * gap;
  }

  // Windows and doors sit in the middle of each bay, on every storey.
  if (surface <= ${SURFACE.timber}.0 && y > 0.0) {
    float u = fract(bay);
    float upixel = bayPixel;
    float v = y - floor(y / 3.0) * 3.0;
    float vpixel = fwidth(y);
    float outer = kglBox(u, 0.27, 0.73, upixel) * kglBox(v, 0.9, 2.2, vpixel);
    // A shadow under each sill and above each lintel.
    float shade = kglBox(u, 0.26, 0.74, upixel) * (kglBox(v, 0.78, 0.9, vpixel) + kglBox(v, 2.2, 2.3, vpixel));
    c *= 1.0 - 0.3 * min(shade, 1.0);
    float inner = kglBox(u, 0.3, 0.7, upixel) * kglBox(v, 0.98, 2.12, vpixel);
    vec3 window;
    if (surface == ${SURFACE.painted}.0) {
      // Glass behind a white grille.
      vec3 glass = mix(GLASS, GLINT, smoothstep(0.3, 1.0, (v - 0.98) + (u - 0.5)) * 0.6);
      float bars = max(kglBox(fract((u - 0.3) * 7.5), 0.0, 0.14, upixel * 7.5), kglBox(v, 1.74, 1.79, vpixel));
      window = mix(glass, FRAME * light * 0.85, bars * kglFade(0.12, pixel));
    } else {
      // Two shutters with louvres, some of them open onto a dark room.
      float side = step(0.5, u);
      // Green shutters on greenish walls, blue on the others.
      vec3 wood = surface == ${SURFACE.timber}.0 ? SHUTTER_WOOD
        : base.g > base.r ? SHUTTER_GREEN : SHUTTER_BLUE;
      float louvre = kglBox(fract(v * 9.0), 0.0, 0.3, vpixel * 9.0) * kglFade(0.11, pixel);
      window = wood * light * (1.0 - 0.45 * louvre);
      window = mix(window, window * 0.45, kglBox(u, 0.49, 0.51, upixel));
      float open = step(0.72, kglHash(vec2(floor(bay) * 2.0 + side, floor(y / 3.0) + 11.0)));
      window = mix(window, GLASS, open);
    }
    c = mix(c, FRAME * light * 0.9, outer);
    c = mix(c, window, inner);
    if (surface == ${SURFACE.painted}.0) kglGlass = inner;
  }
  return c;
}
`;

function patch(shader: WebGLProgramParametersWithUniforms, pars: string, colour: string) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
    .replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    );
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${pars}`)
    .replace('#include <color_fragment>', colour);
}

/** For the chunk meshes: vertex colours carry paint and light, alpha the surface code. */
export function cityMaterial(): MeshBasicMaterial {
  const material = new MeshBasicMaterial({ vertexColors: true });
  const leafAtlas = { value: createLeafAtlas() };
  material.userData.leafAtlas = leafAtlas;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.leafAtlas = leafAtlas;
    // Where each plant vertex sits in the atlas; buildings have none and read zeros.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 leaf;\nvarying vec2 vLeaf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeaf = leaf;');
    patch(shader, surfaceShader(false), 'diffuseColor.rgb *= kglSurface(vColor.rgb, vColor.a * 255.0 - 1.0);');
  };
  material.customProgramCacheKey = () => 'kgl-city';
  return material;
}

/** For the ground: earth and grass grain on top of the Ground Raster or a plain colour. */
export function groundMaterial(parameters: MeshBasicMaterialParameters): MeshBasicMaterial {
  const material = new MeshBasicMaterial(parameters);
  material.onBeforeCompile = (shader) =>
    patch(
      shader,
      `varying vec3 vWorld;\n${NOISE}`,
      /* glsl */ `
      float pixel = length(fwidth(vWorld.xz));
      float grain = kglNoise(vWorld.xz * 9.0);
      float clump = kglNoise(vWorld.xz * 1.7);
      float field = kglNoise(vWorld.xz * 0.12);
      diffuseColor.rgb *= (0.9 + 0.2 * field)
        * mix(1.0, 0.78 + 0.44 * clump, kglFade(0.6, pixel))
        * mix(1.0, 0.75 + 0.5 * grain, kglFade(0.11, pixel));
      `,
    );
  material.customProgramCacheKey = () => 'kgl-ground';
  return material;
}
