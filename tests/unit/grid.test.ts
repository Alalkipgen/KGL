import { describe, expect, it } from 'vitest';
import { distanceToSegment } from '../../src/geo/segments.ts';
import { ringArrays, type Ring } from '../../tools/map-builder/collision.ts';
import { buildGrid } from '../../tools/map-builder/grid.ts';

describe('Spatial Grid', () => {
  // Pseudo-random triangles all over and beyond the Tamu Core.
  let seed = 3;
  const random = () => ((seed = (seed * 48271) % 0x7fffffff) / 0x7fffffff) * 2100 - 1050;
  const rings: Ring[] = Array.from({ length: 40 }, () => {
    const [x, z] = [random(), random()];
    const points: [number, number][] = [
      [x, z],
      [x + random() / 30, z + random() / 30],
      [x + random() / 30, z + random() / 30],
    ];
    return { points, hole: false, edges: points.map(() => ({ kind: 1, height: 3, id: 1 })) };
  });
  const world = ringArrays(rings);
  const grid = buildGrid(world);

  it('lists every edge in each cell it passes through', () => {
    const { bounds, vertices, next } = world;
    for (let e = 0; e < next.length; e++) {
      const [ax, az] = [vertices[e * 2], vertices[e * 2 + 1]];
      const [bx, bz] = [vertices[next[e] * 2], vertices[next[e] * 2 + 1]];
      for (let step = 0; step <= 200; step++) {
        const x = ax + ((bx - ax) * step) / 200;
        const z = az + ((bz - az) * step) / 200;
        const c = Math.min(grid.cols - 1, Math.max(0, Math.floor((x - bounds.minX) / grid.cell)));
        const r = Math.min(grid.rows - 1, Math.max(0, Math.floor((z - bounds.minZ) / grid.cell)));
        const i = r * grid.cols + c;
        expect(grid.edges.subarray(grid.offsets[i], grid.offsets[i + 1])).toContain(e);
      }
    }
  });

  it('lists no edge far from its cell', () => {
    const { bounds, vertices, next } = world;
    const reach = (grid.cell * Math.SQRT2) / 2 + 0.01;
    for (let r = 1; r < grid.rows - 1; r++) {
      for (let c = 1; c < grid.cols - 1; c++) {
        const i = r * grid.cols + c;
        const x = bounds.minX + (c + 0.5) * grid.cell;
        const z = bounds.minZ + (r + 0.5) * grid.cell;
        for (let k = grid.offsets[i]; k < grid.offsets[i + 1]; k++) {
          const e = grid.edges[k];
          const n = next[e] * 2;
          const d = distanceToSegment(
            x,
            z,
            vertices[e * 2],
            vertices[e * 2 + 1],
            vertices[n],
            vertices[n + 1],
          );
          expect(d).toBeLessThanOrEqual(reach);
        }
      }
    }
  });
});
