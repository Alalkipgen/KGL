/** Spatial Grid: for every 8 m cell, the Collision Ring edges that touch it (CSR arrays). */
import type { CollisionData } from '../../src/world/world-pack.ts';

export const GRID_CELL = 8;
const EPSILON = 1e-3;

/** Liang–Barsky: does segment ab touch the box? */
function touches(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
): boolean {
  let from = 0;
  let to = 1;
  const clip = (start: number, delta: number, low: number, high: number) => {
    if (delta === 0) return start >= low && start <= high;
    const a = (low - start) / delta;
    const b = (high - start) / delta;
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
    return from <= to;
  };
  return clip(ax, bx - ax, minX, maxX) && clip(az, bz - az, minZ, maxZ);
}

export function buildGrid(
  world: Pick<CollisionData, 'bounds' | 'vertices' | 'next'>,
  cell = GRID_CELL,
): CollisionData['grid'] {
  const { bounds, vertices, next } = world;
  const cols = Math.ceil((bounds.maxX - bounds.minX) / cell);
  const rows = Math.ceil((bounds.maxZ - bounds.minZ) / cell);
  const col = (x: number) => Math.min(cols - 1, Math.max(0, Math.floor((x - bounds.minX) / cell)));
  const row = (z: number) => Math.min(rows - 1, Math.max(0, Math.floor((z - bounds.minZ) / cell)));
  // Edges beyond the bounds belong to the outermost cells, which therefore reach to infinity.
  const low = (i: number, min: number) => (i === 0 ? -Infinity : min + i * cell - EPSILON);
  const high = (i: number, last: number, min: number) =>
    i === last - 1 ? Infinity : min + (i + 1) * cell + EPSILON;

  const cells: number[][] = Array.from({ length: cols * rows }, () => []);
  for (let e = 0; e < next.length; e++) {
    const ax = vertices[e * 2];
    const az = vertices[e * 2 + 1];
    const bx = vertices[next[e] * 2];
    const bz = vertices[next[e] * 2 + 1];
    for (let r = row(Math.min(az, bz) - EPSILON); r <= row(Math.max(az, bz) + EPSILON); r++) {
      for (let c = col(Math.min(ax, bx) - EPSILON); c <= col(Math.max(ax, bx) + EPSILON); c++) {
        const box = [
          low(c, bounds.minX),
          low(r, bounds.minZ),
          high(c, cols, bounds.minX),
          high(r, rows, bounds.minZ),
        ] as const;
        if (touches(ax, az, bx, bz, ...box)) cells[r * cols + c].push(e);
      }
    }
  }
  const offsets = new Uint32Array(cols * rows + 1);
  cells.forEach((list, i) => (offsets[i + 1] = offsets[i] + list.length));
  if (next.length > 0x10000) throw new Error('Too many Collision Ring edges for 16-bit indices');
  const edges = new Uint16Array(offsets[cols * rows]);
  cells.forEach((list, i) => edges.set(list, offsets[i]));
  return { cell, cols, rows, offsets, edges };
}
