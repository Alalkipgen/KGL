/**
 * Boxes added to a loaded town at run time, as Collision Rings and trunks: cover, the outpost's walls and
 * fences, and its trees. The game adds them before anything looks at the town.
 */
import { EDGE_BUILDING, EDGE_WATER } from './format.ts';
import type { WorldData } from './world-pack.ts';

export interface Box {
  x: number;
  z: number;
  /** Radians from +x towards +z. */
  turn: number;
  /** Metres along `turn`, and across it. */
  length: number;
  width: number;
  /** Height bullets pass over, metres. */
  top: number;
  /** Stops people only: bullets and sight go through, as through wire. */
  open?: boolean;
}

/** A tree trunk or pole: it stops people and bullets. */
export interface Trunk {
  x: number;
  z: number;
  radius: number;
  height: number;
}

/**
 * A door made of the box ring `ring` of `world`: opened, its edges are moved far off the map, where they touch
 * nothing (the Spatial Grid still lists them); shut, they are put back.
 */
export function createDoor(world: WorldData, ring: number): (open: boolean) => void {
  const { start, count } = world.rings[ring];
  const span = world.vertices.subarray(start * 2, (start + count) * 2);
  const shut = span.slice();
  return (open) => (open ? span.fill(1e7) : span.set(shut));
}

/** `world` with each box added as a Collision Ring, and each trunk to its trunks. */
export function withBoxes(world: WorldData, boxes: readonly Box[], trunks: readonly Trunk[] = []): WorldData {
  const first = world.next.length;
  const total = first + boxes.length * 4;
  if (total > 0x10000) throw new Error('Too many Collision Ring edges for 16-bit indices');
  const grown = <T extends Float32Array | Uint32Array | Uint8Array>(from: T, size: number): T => {
    const to = new (from.constructor as new (length: number) => T)(size);
    to.set(from);
    return to;
  };
  const vertices = grown(world.vertices, total * 2);
  const next = grown(world.next, total);
  const edgeKind = grown(world.edgeKind, total);
  const edgeHeight = grown(world.edgeHeight, total);
  const edgeBuilding = grown(world.edgeBuilding, total);
  const rings = [...world.rings];
  boxes.forEach(({ x, z, turn, length, width, top, open }, n) => {
    const start = first + n * 4;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    // Wound as the map's buildings are, so each wall's normal points out.
    [
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
    ].forEach(([i, j], k) => {
      const [u, v] = [(i * length) / 2, (j * width) / 2];
      vertices[(start + k) * 2] = x + u * cos - v * sin;
      vertices[(start + k) * 2 + 1] = z + u * sin + v * cos;
      next[start + k] = start + ((k + 1) % 4);
      // Water stops people but not rays, which is what an open box is.
      edgeKind[start + k] = open ? EDGE_WATER : EDGE_BUILDING;
      edgeHeight[start + k] = top;
    });
    rings.push({ start, count: 4, hole: false });
  });

  // Each new edge joins every grid cell its box touches.
  const { bounds } = world;
  const { cell, cols, rows, offsets, edges } = world.grid;
  const at = (v: number, min: number, count: number) =>
    Math.min(count - 1, Math.max(0, Math.floor((v - min) / cell)));
  const added = new Map<number, number[]>();
  for (let e = first; e < total; e++) {
    const [ax, az, bx, bz] = [...[e, next[e]].flatMap((v) => [vertices[v * 2], vertices[v * 2 + 1]])];
    for (let r = at(Math.min(az, bz) - 1e-3, bounds.minZ, rows); r <= at(Math.max(az, bz) + 1e-3, bounds.minZ, rows); r++) {
      for (let c = at(Math.min(ax, bx) - 1e-3, bounds.minX, cols); c <= at(Math.max(ax, bx) + 1e-3, bounds.minX, cols); c++) {
        const list = added.get(r * cols + c);
        if (list) list.push(e);
        else added.set(r * cols + c, [e]);
      }
    }
  }
  const grownOffsets = new Uint32Array(offsets.length);
  for (let i = 0; i < cols * rows; i++) {
    grownOffsets[i + 1] = grownOffsets[i] + offsets[i + 1] - offsets[i] + (added.get(i)?.length ?? 0);
  }
  const grownEdges = new Uint16Array(grownOffsets[cols * rows]);
  for (let i = 0; i < cols * rows; i++) {
    let k = grownOffsets[i];
    for (let j = offsets[i]; j < offsets[i + 1]; j++) grownEdges[k++] = edges[j];
    for (const e of added.get(i) ?? []) grownEdges[k++] = e;
  }

  const posts = world.trunks ?? new Float32Array();
  const allTrunks = new Float32Array(posts.length + trunks.length * 4);
  allTrunks.set(posts);
  trunks.forEach(({ x, z, radius, height }, i) => allTrunks.set([x, z, radius, height], posts.length + i * 4));

  return {
    ...world,
    vertices,
    next,
    edgeKind,
    edgeHeight,
    edgeBuilding,
    rings,
    grid: { cell, cols, rows, offsets: grownOffsets, edges: grownEdges },
    trunks: allTrunks,
  };
}
