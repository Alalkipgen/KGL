/**
 * HD 3D's grass: tufts of alpha-tested crossed blades, swaying in the wind, instanced where the ground mask
 * shows grass, earth yards and road verges, around the camera only. Never on asphalt, water, inside walls or
 * in the story compounds.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RGBAFormat,
  SRGBColorSpace,
  type PerspectiveCamera,
} from 'three';
import { CORE_HALF } from '../../geo/areas';
import { outpostPaved } from '../../world/tamu-outpost';
import { policePaved } from '../../world/tamu-police-compound';
import { BUILDING_MARK } from './ground';

/** Metres around the camera that grass stands; it shrinks away over the last ten. */
const REACH = 45;
/** Side of the square that holds at most one tuft, metres. */
const CELL = 0.95;
/** Metres the camera moves before the tufts are placed again. */
const STEP = 2.5;
const CAPACITY = 7000;

/** A square of blades, rooted on the bottom row, painted everywhere so no dark fringe shows. */
function bladeTexture(): DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const blades = Array.from({ length: 22 }, (_, i) => {
    const r = (k: number) => Math.abs(Math.sin((i + 1) * 12.9898 * k) * 43758.5453) % 1;
    const root = 0.08 + 0.84 * r(1);
    return { root, lean: (r(2) - 0.5) * 0.45, height: 0.45 + 0.55 * r(3), width: 0.018 + 0.02 * r(4) };
  });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [u, v] = [(x + 0.5) / size, (y + 0.5) / size];
      let cover = false;
      for (const b of blades) {
        if (v > b.height) continue;
        const t = v / b.height;
        const at = b.root + b.lean * t * t;
        if (Math.abs(u - at) < b.width * (1 - t * 0.85)) {
          cover = true;
          break;
        }
      }
      const light = 0.55 + 0.45 * v;
      data.set([Math.round(125 * light + 30 * v), Math.round(150 * light + 20 * v), Math.round(62 * light), cover ? 255 : 0], (y * size + x) * 4);
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Three crossed cards, 0.7 m across and 1 m tall before scaling, their tops leaning out a little. */
function tuft(): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  const index: number[] = [];
  for (let card = 0; card < 3; card++) {
    const a = (card / 3) * Math.PI + 0.3;
    const [c, s] = [Math.cos(a) * 0.35, Math.sin(a) * 0.35];
    const lean = 0.09;
    const [lx, lz] = [-Math.sin(a) * lean, Math.cos(a) * lean];
    const first = positions.length / 3;
    positions.push(-c, 0, -s, c, 0, s, c + lx, 1, s + lz, -c + lx, 1, -s + lz);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    for (let v = 0; v < 4; v++) normals.push(0, 1, 0);
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setIndex(index);
  return geometry;
}

const hash = (x: number, y: number) => {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
};

export function createGrass(drawn: HTMLCanvasElement, time: { value: number }) {
  const side = drawn.width;
  const pixels = drawn.getContext('2d')!.getImageData(0, 0, side, side).data;
  // Per texel: 0 bare, 1 open grass, 2 yard or wall foot, 3 road verge.
  const zones = new Uint8Array(side * side);
  for (let i = 0; i < zones.length; i++) {
    const [r, g, b] = [pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2]];
    if (r > 80 || b > 80 || Math.abs(g - BUILDING_MARK) < 8) continue;
    zones[i] = g > 240 ? 3 : g > 90 ? 2 : 1;
  }
  const scale = side / (CORE_HALF * 2);
  const zone = (x: number, z: number) => {
    const u = Math.floor((x + CORE_HALF) * scale);
    const v = Math.floor((z + CORE_HALF) * scale);
    return u < 0 || v < 0 || u >= side || v >= side ? 1 : zones[v * side + u];
  };

  const material = new MeshStandardMaterial({
    map: bladeTexture(),
    side: DoubleSide,
    alphaTest: 0.45,
    alphaToCoverage: true,
    roughness: 0.92,
  });
  material.envMapIntensity = 0.5;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.kglTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float kglTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vec3 place = instanceMatrix[3].xyz;
float sway = sin(kglTime * 2.0 + place.x * 0.7 + place.z * 0.5) * 0.11 + sin(kglTime * 3.7 + place.x * 1.9) * 0.04;
transformed.xz += vec2(sway, sway * 0.7) * uv.y * uv.y;
transformed.y *= 1.0 - smoothstep(${(REACH - 10).toFixed(1)}, ${REACH.toFixed(1)}, distance(place.xz, cameraPosition.xz));`,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      // Both sides take the light of the ground they stand on.
      '#include <normal_fragment_begin>\nnormal = normalize(vNormal);',
    );
  };
  material.customProgramCacheKey = () => 'kgl-hd-grass';
  const mesh = new InstancedMesh(tuft(), material, CAPACITY);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
  mesh.instanceColor.setUsage(DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  const matrices = mesh.instanceMatrix.array as Float32Array;
  const colours = mesh.instanceColor.array as Float32Array;
  let lastX = Infinity;
  let lastZ = Infinity;

  function place(x: number, z: number) {
    let n = 0;
    const span = Math.ceil((REACH + STEP) / CELL);
    const [cx, cz] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    const far = (REACH + STEP) ** 2;
    for (let ix = cx - span; ix <= cx + span && n < CAPACITY; ix++) {
      for (let iz = cz - span; iz <= cz + span && n < CAPACITY; iz++) {
        const px = (ix + hash(ix, iz)) * CELL;
        const pz = (iz + hash(iz, ix)) * CELL;
        if ((px - x) ** 2 + (pz - z) ** 2 > far) continue;
        const kind = zone(px, pz);
        if (!kind || outpostPaved(px, pz) || policePaved(px, pz)) continue;
        const pick = hash(ix + 41, iz - 17);
        // Thick in the open, sparse in yards, ragged along the verges; bare patches in slow swells.
        const patch = hash(Math.floor(px / 6), Math.floor(pz / 6));
        if (pick > (kind === 1 ? 0.35 + 0.6 * patch : kind === 2 ? 0.09 : 0.3)) continue;
        const size = hash(ix - 7, iz + 13);
        const height = (kind === 1 ? 0.16 + 0.26 * size : kind === 2 ? 0.14 + 0.2 * size : 0.2 + 0.35 * size) * 1.1;
        const width = 0.55 + 0.7 * hash(iz + 3, ix - 5);
        const a = hash(ix * 3, iz * 5) * Math.PI;
        const [c, s] = [Math.cos(a) * width, Math.sin(a) * width];
        const m = n * 16;
        matrices[m] = c;
        matrices[m + 1] = 0;
        matrices[m + 2] = -s;
        matrices[m + 4] = 0;
        matrices[m + 5] = height;
        matrices[m + 6] = 0;
        matrices[m + 8] = s;
        matrices[m + 9] = 0;
        matrices[m + 10] = c;
        matrices[m + 12] = px;
        matrices[m + 13] = 0;
        matrices[m + 14] = pz;
        matrices[m + 15] = 1;
        // Greener in the open, drier and paler by roads and in yards.
        const dry = Math.min(1, hash(Math.floor(px / 3), Math.floor(pz / 3)) * 0.8 + (kind > 1 ? 0.4 : 0));
        colours[n * 3] = 0.85 + 0.35 * dry;
        colours[n * 3 + 1] = 0.95 + 0.05 * dry;
        colours[n * 3 + 2] = 0.8 - 0.15 * dry;
        n++;
      }
    }
    mesh.count = n;
    // Only the tufts drawn are uploaded.
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceColor!.clearUpdateRanges();
    if (n > 0) {
      mesh.instanceMatrix.addUpdateRange(0, n * 16);
      mesh.instanceColor!.addUpdateRange(0, n * 3);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }

  return {
    mesh,
    follow(camera: PerspectiveCamera) {
      const { x, z } = camera.position;
      if (Math.hypot(x - lastX, z - lastZ) < STEP) return;
      lastX = x;
      lastZ = z;
      place(x, z);
    },
  };
}
