import { describe, expect, it } from 'vitest';
import { chunkOf, inCore } from '../../src/geo/areas.ts';
import { M_PER_DEG_LAT, M_PER_DEG_LON, lonLatToXZ, xzToLonLat } from '../../src/geo/projection.ts';
import {
  orientRing,
  pointInRing,
  ringCentroid,
  roofNormalY,
  signedAreaXZ,
  wallNormal,
  type Ring,
} from '../../src/geo/rings.ts';
import { closestParam, distanceToSegment, segmentsCross } from '../../src/geo/segments.ts';
import { box } from './support.ts';

// docs/ARCHITECTURE.md › Coordinates and winding
const VECTORS = [
  { lat: 24.2157, lon: 94.3041, x: 0, z: 0 },
  { lat: 24.2257, lon: 94.3141, x: 1015.81, z: -1107.61 },
  { lat: 24.2361, lon: 94.3041, x: 0, z: -2259.53 },
  { lat: 24.1889, lon: 94.3041, x: 0, z: 2968.4 },
  { lat: 24.2157, lon: 94.2914, x: -1290.08, z: 0 },
  { lat: 24.2157, lon: 94.3234, x: 1960.52, z: 0 },
];

describe('projection', () => {
  it('has the documented metres per degree', () => {
    expect(M_PER_DEG_LAT).toBeCloseTo(110761.33, 1);
    expect(M_PER_DEG_LON).toBeCloseTo(101581.43, 1);
  });

  it.each(VECTORS)('maps $lat, $lon to $x, $z and back', ({ lat, lon, x, z }) => {
    const [px, pz] = lonLatToXZ(lon, lat);
    expect(Math.abs(px - x)).toBeLessThan(0.01);
    expect(Math.abs(pz - z)).toBeLessThan(0.01);
    const [backLon, backLat] = xzToLonLat(px, pz);
    expect(backLon).toBeCloseTo(lon, 10);
    expect(backLat).toBeCloseTo(lat, 10);
  });

  it('puts North at −Z and East at +X', () => {
    expect(lonLatToXZ(94.3041, 24.2167)[1]).toBeLessThan(0);
    expect(lonLatToXZ(94.3051, 24.2157)[0]).toBeGreaterThan(0);
  });
});

describe('winding', () => {
  // Counter-clockwise seen from above with North (−Z) up: east, then north, then west.
  const ring: Ring = [
    [0, 0],
    [10, 0],
    [10, -10],
    [0, -10],
  ];

  it('gives outer rings a negative area and holes a positive one', () => {
    expect(signedAreaXZ(ring)).toBe(-100);
    expect(signedAreaXZ([...ring].reverse())).toBe(100);
    expect(signedAreaXZ(orientRing([...ring].reverse()))).toBe(-100);
    expect(signedAreaXZ(orientRing(ring, true))).toBe(100);
  });

  it('gives the same sign for the same ring in lon/lat only after conversion', () => {
    const lonLat: [number, number][] = [
      [94.304, 24.215],
      [94.305, 24.215],
      [94.305, 24.216],
      [94.304, 24.216],
    ];
    // Counter-clockwise in lon/lat is counter-clockwise from above: negative in X/Z.
    expect(signedAreaXZ(lonLat.map(([lon, lat]) => lonLatToXZ(lon, lat)))).toBeLessThan(0);
  });

  it('turns every outer wall normal away from the building', () => {
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i];
      const [bx, bz] = ring[(i + 1) % ring.length];
      const [nx, nz] = wallNormal(bx - ax, bz - az);
      expect(pointInRing((ax + bx) / 2 + nx, (az + bz) / 2 + nz, ring)).toBe(false);
      expect(pointInRing((ax + bx) / 2 - nx, (az + bz) / 2 - nz, ring)).toBe(true);
    }
  });

  it('gives roof triangles in ring order an upward normal', () => {
    expect(roofNormalY(ring[0], ring[1], ring[2])).toBeGreaterThan(0);
    expect(roofNormalY(ring[2], ring[1], ring[0])).toBeLessThan(0);
  });
});

describe('rings', () => {
  it('weights the centroid by area, not by vertex count', () => {
    const ring = box(0, 0, 10, 10);
    const extra: Ring = [...ring, [0, 5]];
    const [x, z] = ringCentroid(extra);
    expect(x).toBeCloseTo(5, 9);
    expect(z).toBeCloseTo(5, 9);
    expect(
      ringCentroid([
        [0, 0],
        [2, 0],
        [4, 0],
      ]),
    ).toEqual([2, 0]);
  });

  it('tells inside from outside', () => {
    const ring = box(-5, -5, 5, 5);
    expect(pointInRing(0, 0, ring)).toBe(true);
    expect(pointInRing(6, 0, ring)).toBe(false);
    expect(pointInRing(0, -5.01, ring)).toBe(false);
  });
});

describe('segments', () => {
  it('clamps the closest point to the segment', () => {
    expect(closestParam(-3, 1, 0, 0, 10, 0)).toBe(0);
    expect(closestParam(4, 1, 0, 0, 10, 0)).toBeCloseTo(0.4);
    expect(closestParam(12, 1, 0, 0, 10, 0)).toBe(1);
    expect(closestParam(1, 1, 2, 2, 2, 2)).toBe(0);
    expect(distanceToSegment(13, 4, 0, 0, 10, 0)).toBeCloseTo(5);
  });

  it('counts only interior crossings', () => {
    expect(segmentsCross(0, -1, 0, 1, -1, 0, 1, 0)).toBe(true);
    expect(segmentsCross(0, 0, 0, 1, -1, 0, 1, 0)).toBe(false);
    expect(segmentsCross(0, 1, 0, 2, -1, 0, 1, 0)).toBe(false);
    expect(segmentsCross(-1, 0, 1, 0, -2, 0, 2, 0)).toBe(false);
  });
});

describe('areas', () => {
  it('splits the Tamu Core into 4 × 4 chunks', () => {
    expect(inCore(-1000, -1000)).toBe(true);
    expect(inCore(1000, 0)).toBe(false);
    expect(chunkOf(-999, -999)).toBe(0);
    expect(chunkOf(999, -999)).toBe(3);
    expect(chunkOf(-999, 999)).toBe(12);
    expect(chunkOf(0, 0)).toBe(10);
  });
});
