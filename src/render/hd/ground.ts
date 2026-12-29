/**
 * HD 3D's ground: one PBR plane under the whole town. A mask drawn from the World Pack at start says where
 * asphalt, packed red earth and water lie; grass covers the rest. No baked shadows, unlike the Ground
 * Raster, since the real sun casts them.
 */
import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
} from 'three';
import { CORE_HALF } from '../../geo/areas';
import { EDGE_BUILDING, EDGE_WATER, ROAD_CLASSES, ROAD_WIDTHS } from '../../world/format';
import type { WorldData } from '../../world/world-pack';
import { NOISE } from '../materials';
import { LAYER, type HdAssets } from './assets';

const MASK_SIZE = 2048;
/** Metres the plane reaches beyond the Tamu Core, past the end of the fog. */
const BEYOND = 420;
/** Road classes drawn as earth tracks rather than asphalt. */
const TRACKS = new Set(['service', 'path']);

/** Red: asphalt. Green: packed earth. Blue: water. Drawn north up, one texel per metre or so. */
export function groundMask(world: WorldData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = MASK_SIZE;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#000';
  context.fillRect(0, 0, MASK_SIZE, MASK_SIZE);
  const scale = MASK_SIZE / (CORE_HALF * 2);
  context.setTransform(scale, 0, 0, scale, CORE_HALF * scale, CORE_HALF * scale);
  context.lineCap = context.lineJoin = 'round';

  const rings = (kind: number) => {
    context.beginPath();
    for (const { start, count } of world.rings) {
      if (world.edgeKind[start] !== kind) continue;
      for (let i = 0; i < count; i++) {
        const [x, z] = [world.vertices[(start + i) * 2], world.vertices[(start + i) * 2 + 1]];
        if (i) context.lineTo(x, z);
        else context.moveTo(x, z);
      }
      context.closePath();
    }
  };
  // Packed earth around the buildings.
  rings(EDGE_BUILDING);
  context.fillStyle = context.strokeStyle = 'rgb(0, 220, 0)';
  context.lineWidth = 3;
  context.fill('evenodd');
  context.stroke();

  const { x, z, a, b, roadClass } = world.roads;
  const roads = (colour: string, pick: (name: string) => boolean, extra: number) => {
    ROAD_CLASSES.forEach((name, type) => {
      if (!pick(name)) return;
      context.strokeStyle = colour;
      context.lineWidth = ROAD_WIDTHS[name] + extra * 2;
      context.beginPath();
      for (let i = 0; i < a.length; i++) {
        if (roadClass[i] !== type) continue;
        context.moveTo(x[a[i]], z[a[i]]);
        context.lineTo(x[b[i]], z[b[i]]);
      }
      context.stroke();
    });
  };
  roads('rgb(0, 255, 0)', () => true, 1);
  roads('rgb(255, 0, 0)', (name) => !TRACKS.has(name), 0);
  rings(EDGE_WATER);
  context.fillStyle = 'rgb(0, 0, 255)';
  context.fill('evenodd');
  return canvas;
}

const PARS = /* glsl */ `
varying vec3 vWorld;
uniform sampler2D kglMask;
uniform sampler2DArray kglColour;
uniform sampler2DArray kglDetail;
uniform vec3 kglMean[6];
${NOISE}
float kglRough = 0.9;
vec2 kglSlope = vec2(0.0);
// One layer of the ground, sampled only where it shows; the gradients come from outside the branch.
void kglLay(float weight, vec2 uv, vec4 grad, float tile, int layer, float far, vec3 tint,
    inout vec3 colour, inout vec3 normalRough) {
  if (weight < 0.004) return;
  vec3 at = vec3(uv / tile, float(layer));
  vec3 texel = textureGrad(kglColour, at, grad.xy / tile, grad.zw / tile).rgb;
  colour += weight * tint * mix(texel, kglMean[layer], far);
  normalRough += weight * textureGrad(kglDetail, at, grad.xy / tile, grad.zw / tile).rgb;
}
`;

const COLOUR = /* glsl */ `
{
  vec2 at = vWorld.xz;
  bool inside = max(abs(at.x), abs(at.y)) < ${CORE_HALF}.0;
  vec3 mask = inside ? texture(kglMask, (at + ${CORE_HALF}.0) / ${CORE_HALF * 2}.0).rgb : vec3(0.0);
  // Ragged edges, so roads and yards never look ruled.
  float ragged = kglNoise(at * 1.3) - 0.5 + 0.5 * (kglNoise(at * 4.1) - 0.5);
  float road = smoothstep(0.35, 0.65, mask.r + ragged * 0.3);
  float earth = max(smoothstep(0.3, 0.7, mask.g + ragged * 0.8),
    smoothstep(0.62, 0.72, kglNoise(at * 0.09) + ragged * 0.12));
  float water = smoothstep(0.4, 0.6, mask.b);
  // v runs north, so the normal maps keep their handedness.
  vec2 uv = vec2(at.x, -at.y);
  vec3 colour = vec3(0.0);
  vec3 normalRough = vec3(0.0);
  // Further off, the average colour, so the repeating tiles never show.
  float far = 0.85 * smoothstep(10.0, 60.0, length(vViewPosition));
  vec4 grad = vec4(dFdx(uv), dFdy(uv));
  // Red-brown Tamu earth, and asphalt a little bleached by the sun.
  kglLay((1.0 - earth) * (1.0 - road), uv, grad, 3.0, ${LAYER.grass}, far, vec3(0.8, 1.0, 0.75), colour, normalRough);
  kglLay(earth * (1.0 - road), uv, grad, 2.6, ${LAYER.dirt}, far, vec3(1.3, 0.98, 0.8), colour, normalRough);
  kglLay(road, uv, grad, 3.5, ${LAYER.asphalt}, far, vec3(2.2), colour, normalRough);
  // Slow changes of tone hide the tiling.
  colour *= 0.82 + 0.36 * kglNoise(at * 0.07) * (0.7 + 0.6 * kglNoise(at * 0.31));
  diffuseColor.rgb = mix(colour, vec3(0.05, 0.075, 0.055), water);
  kglRough = mix(clamp(normalRough.b, 0.6, 1.0), 0.12, water);
  kglSlope = (normalRough.rg * 2.0 - 1.0) * (1.0 - water);
}
`;

const NORMAL = /* glsl */ `
{
  // On flat ground the tangent is east, the bitangent north and the normal up.
  vec3 up = vec3(kglSlope.x, sqrt(max(1.0 - dot(kglSlope, kglSlope), 0.05)), -kglSlope.y);
  normal = normalize((viewMatrix * vec4(up, 0.0)).xyz);
}
`;

export function hdGround(assets: HdAssets, world: WorldData): Mesh {
  const mask = new CanvasTexture(groundMask(world));
  mask.flipY = false;
  mask.magFilter = LinearFilter;
  mask.minFilter = LinearMipmapLinearFilter;
  const material = new MeshStandardMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      kglMask: { value: mask },
      kglColour: { value: assets.colour },
      kglDetail: { value: assets.detail },
      kglMean: { value: assets.means },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <color_fragment>', COLOUR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = kglRough;')
      .replace('#include <normal_fragment_maps>', NORMAL);
  };
  material.customProgramCacheKey = () => 'kgl-hd-ground';
  const half = CORE_HALF + BEYOND;
  const plane = new PlaneGeometry(half * 2, half * 2).rotateX(-Math.PI / 2);
  const ground = new Mesh(plane, material);
  ground.receiveShadow = true;
  return ground;
}