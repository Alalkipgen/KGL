/**
 * Rings and winding. Outer rings have a negative signed area (counter-clockwise seen from above,
 * North up), holes a positive one. Rings do not repeat their first point at the end.
 */
import type { Point } from './projection.ts';

export type Ring = Point[];

export function signedAreaXZ(ring: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    sum += ax * bz - bx * az;
  }
  return sum / 2;
}

/** The ring wound as an outer ring, or as a hole. */
export function orientRing(ring: readonly Point[], hole = false): Ring {
  const positive = signedAreaXZ(ring) > 0;
  return positive === hole ? [...ring] : [...ring].reverse();
}

/** Area-weighted centroid; the vertex average for a ring with no area. */
export function ringCentroid(ring: readonly Point[]): Point {
  let area = 0;
  let cx = 0;
  let cz = 0;
  const [ox, oz] = ring[0];
  for (let i = 0; i < ring.length; i++) {
    const ax = ring[i][0] - ox;
    const az = ring[i][1] - oz;
    const bx = ring[(i + 1) % ring.length][0] - ox;
    const bz = ring[(i + 1) % ring.length][1] - oz;
    const cross = ax * bz - bx * az;
    area += cross;
    cx += (ax + bx) * cross;
    cz += (az + bz) * cross;
  }
  if (Math.abs(area) < 1e-9) {
    const sum = ring.reduce<Point>(([x, z], [px, pz]) => [x + px, z + pz], [0, 0]);
    return [sum[0] / ring.length, sum[1] / ring.length];
  }
  return [ox + cx / (3 * area), oz + cz / (3 * area)];
}

/** Crossing-number test; points on an edge may go either way. */
export function pointInRing(x: number, z: number, ring: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) inside = !inside;
  }
  return inside;
}

/** Unit normal of a wall along (dx, dz): it faces the walkable side of an outer ring or a hole. */
export function wallNormal(dx: number, dz: number): Point {
  const length = Math.hypot(dx, dz) || 1;
  return [-dz / length, dx / length];
}

/** Y of the normal of a roof triangle in ring order; positive means the roof faces up. */
export function roofNormalY(a: Point, b: Point, c: Point): number {
  return (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
}
