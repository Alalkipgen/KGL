/** Small polygon helpers shared by the Map Builder steps. */
import { signedAreaXZ, type Ring } from '../../src/geo/rings.ts';
import type { Point } from '../../src/geo/projection.ts';

export interface Box {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export function boxOf(points: readonly Point[], margin = 0): Box {
  const box = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  for (const [x, z] of points) {
    box.minX = Math.min(box.minX, x - margin);
    box.minZ = Math.min(box.minZ, z - margin);
    box.maxX = Math.max(box.maxX, x + margin);
    box.maxZ = Math.max(box.maxZ, z + margin);
  }
  return box;
}

export const boxesOverlap = (a: Box, b: Box): boolean =>
  a.minX <= b.maxX && b.minX <= a.maxX && a.minZ <= b.maxZ && b.minZ <= a.maxZ;

/** Area of polygons given as [outer, ...holes]. */
export function polygonsArea(polygons: readonly (readonly Point[][])[]): number {
  let area = 0;
  for (const [outer, ...holes] of polygons) {
    area += Math.abs(signedAreaXZ(outer));
    for (const hole of holes) area -= Math.abs(signedAreaXZ(hole));
  }
  return area;
}

/** The ring without the closing point that GeoJSON and polygon-clipping repeat. */
export function openRing(ring: readonly Point[]): Ring {
  const last = ring.length - 1;
  const closed = last > 0 && ring[0][0] === ring[last][0] && ring[0][1] === ring[last][1];
  return ring.slice(0, closed ? last : ring.length);
}

/** Buckets items by the cells their boxes touch. */
export function createSpatialHash<T>(cell: number) {
  const cells = new Map<number, T[]>();
  const each = (box: Box, visit: (key: number) => void) => {
    for (let i = Math.floor(box.minX / cell); i <= Math.floor(box.maxX / cell); i++) {
      for (let j = Math.floor(box.minZ / cell); j <= Math.floor(box.maxZ / cell); j++) {
        visit((i + 0x8000) * 0x10000 + (j + 0x8000));
      }
    }
  };
  return {
    insert(box: Box, item: T) {
      each(box, (key) => {
        const bucket = cells.get(key);
        if (bucket) bucket.push(item);
        else cells.set(key, [item]);
      });
    },
    query(box: Box): Set<T> {
      const found = new Set<T>();
      each(box, (key) => cells.get(key)?.forEach((item) => found.add(item)));
      return found;
    },
  };
}
