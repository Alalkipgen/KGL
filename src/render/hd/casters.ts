/**
 * Shadow casters near the player: a copy of the triangles within reach of the shadow map, drawn by the
 * shadow pass only. Casting whole 250 m chunks would double the triangles of a frame.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Mesh,
  MeshBasicMaterial,
  type MeshDepthMaterial,
  type Vector3,
} from 'three';
import { builtIndex } from '../detail';

const CELL = 12;
/** Triangles the casters may hold; the nearest win when a street holds more. */
const CAPACITY = 48_000;
/** Metres the centre moves before the casters are gathered again. */
const STEP = 5;
/** Road paint and other marks on the ground cast nothing worth drawing. */
const FLOOR = 0.12;

/** The triangles of one chunk, listed by the cell their middle falls in. */
type Cells = Map<number, number[]>;

const key = (cx: number, cz: number) => (cx + 512) * 1024 + (cz + 512);

function cellsOf(geometry: BufferGeometry): Cells {
  const cells: Cells = new Map();
  const position = geometry.getAttribute('position');
  const anchor = geometry.getAttribute('anchor');
  const at = builtIndex(geometry);
  for (let k = 0; k < geometry.getIndex()!.count; k += 3) {
    const [a, b, c] = [at(k), at(k + 1), at(k + 2)];
    // Props drawn as 3D models cast their own shadows.
    if (anchor && anchor.getZ(a) > 0) continue;
    if (Math.max(position.getY(a), position.getY(b), position.getY(c)) < FLOOR) continue;
    const x = (position.getX(a) + position.getX(b) + position.getX(c)) / 3;
    const z = (position.getZ(a) + position.getZ(b) + position.getZ(c)) / 3;
    const cell = key(Math.floor(x / CELL), Math.floor(z / CELL));
    const list = cells.get(cell);
    if (list) list.push(k);
    else cells.set(cell, [k]);
  }
  return cells;
}

export function createCasters(chunks: readonly Mesh[], depth: MeshDepthMaterial, reach: number) {
  const positions = new BufferAttribute(new Float32Array(CAPACITY * 9), 3);
  const uvs = new BufferAttribute(new Uint16Array(CAPACITY * 6), 2, true);
  positions.setUsage(DynamicDrawUsage);
  uvs.setUsage(DynamicDrawUsage);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', positions);
  geometry.setAttribute('leaf', uvs);
  geometry.setDrawRange(0, 0);
  const material = new MeshBasicMaterial();
  material.shadowSide = DoubleSide;
  const mesh = new Mesh(geometry, material);
  mesh.layers.set(1);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.customDepthMaterial = depth;

  const cells: (Cells | undefined)[] = chunks.map(() => undefined);
  // Cell offsets within reach, nearest first.
  const span = Math.ceil(reach / CELL);
  const around: [number, number][] = [];
  for (let x = -span; x <= span; x++) {
    for (let z = -span; z <= span; z++) if (Math.hypot(x, z) * CELL <= reach + CELL) around.push([x, z]);
  }
  around.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  let lastX = Infinity;
  let lastZ = Infinity;

  function gather(x: number, z: number) {
    const near = chunks.flatMap((chunk, i) => {
      const box = chunk.geometry.boundingBox!;
      const dx = Math.max(box.min.x - x, 0, x - box.max.x);
      const dz = Math.max(box.min.z - z, 0, z - box.max.z);
      if (Math.hypot(dx, dz) > reach) return [];
      cells[i] ??= cellsOf(chunk.geometry);
      return [i];
    });
    const [cx, cz] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    const out = positions.array as Float32Array;
    const leaves = uvs.array as Uint16Array;
    let v = 0;
    for (const [ox, oz] of around) {
      const at = key(cx + ox, cz + oz);
      for (const i of near) {
        const list = cells[i]!.get(at);
        if (!list) continue;
        const source = chunks[i].geometry;
        const position = source.getAttribute('position');
        const leaf = source.getAttribute('leaf');
        const index = builtIndex(source);
        for (const k of list) {
          if (v + 3 > CAPACITY * 3) break;
          for (let c = 0; c < 3; c++, v++) {
            const n = index(k + c);
            out[v * 3] = position.getX(n);
            out[v * 3 + 1] = position.getY(n);
            out[v * 3 + 2] = position.getZ(n);
            leaves[v * 2] = leaf ? (leaf.array as Uint16Array)[n * 2] : 0;
            leaves[v * 2 + 1] = leaf ? (leaf.array as Uint16Array)[n * 2 + 1] : 0;
          }
        }
      }
    }
    geometry.setDrawRange(0, v);
    positions.clearUpdateRanges();
    uvs.clearUpdateRanges();
    positions.addUpdateRange(0, v * 3);
    uvs.addUpdateRange(0, v * 2);
    positions.needsUpdate = true;
    uvs.needsUpdate = true;
  }

  return {
    mesh,
    /** Gathers again once the centre has moved on. */
    follow(centre: Vector3) {
      if (Math.hypot(centre.x - lastX, centre.z - lastZ) < STEP) return;
      lastX = centre.x;
      lastZ = centre.z;
      gather(centre.x, centre.z);
    },
  };
}