import { describe, expect, it } from 'vitest';
import { signedAreaXZ, type Ring } from '../../src/geo/rings.ts';
import {
  cleanRing,
  dedupe,
  heightFor,
  isSimple,
  prepareFootprints,
  shiftFootprint,
} from '../../tools/map-builder/footprints.ts';
import { positionId } from '../../tools/map-builder/hash.ts';
import { box, rawFootprint } from './support.ts';

describe('cleanRing', () => {
  it('drops the closing point, repeats, short edges and collinear points, and fixes winding', () => {
    const ring = cleanRing([
      [0, 0],
      [0, 10],
      [0, 10],
      [5, 10],
      [10, 10],
      [10, 9.99],
      [10, 0],
      [0, 0],
    ])!;
    expect(ring).toHaveLength(4);
    expect(signedAreaXZ(ring)).toBeCloseTo(-100, 0);
  });

  it('removes a spike that goes out and back', () => {
    const ring = cleanRing([
      [0, 0],
      [10, 0],
      [15, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ])!;
    expect(ring).toHaveLength(4);
  });

  it('refuses rings under 4 m²', () => {
    expect(cleanRing(box(0, 0, 1.9, 1.9))).toBeNull();
    expect(cleanRing(box(0, 0, 2.1, 2.1))).not.toBeNull();
    expect(
      cleanRing([
        [0, 0],
        [5, 0],
        [10, 0],
      ]),
    ).toBeNull();
  });
});

describe('isSimple', () => {
  it('rejects a bowtie and accepts a concave ring', () => {
    expect(
      isSimple([
        [0, 0],
        [10, 10],
        [10, 0],
        [0, 10],
      ]),
    ).toBe(false);
    expect(
      isSimple([
        [0, 0],
        [10, 0],
        [10, 10],
        [5, 3],
        [0, 10],
      ]),
    ).toBe(true);
  });
});

describe('dedupe', () => {
  it('keeps the larger of two footprints that overlap with IoU above 0.3', () => {
    const large = box(0, 0, 10, 10);
    const mostlyInside = box(1, 1, 8, 8);
    const touching = box(10, 0, 20, 10);
    const slightlyOver = box(8, 8, 14, 14);
    const kept = dedupe([mostlyInside, large, touching, slightlyOver]);
    expect(kept).toContain(large);
    expect(kept).not.toContain(mostlyInside);
    expect(kept).toContain(touching);
    expect(kept).toContain(slightlyOver);
  });
});

describe('heights', () => {
  it('uses storeys from the area band, the stable id and jitter', () => {
    for (let id = 0; id < 500; id += 7) {
      const low = heightFor(50, id);
      expect(Math.floor(low / 3)).toBe(1);
      expect([1, 2]).toContain(Math.floor(heightFor(200, id) / 3));
      expect([2, 3]).toContain(Math.floor(heightFor(400, id) / 3));
      expect(low % 3).toBeGreaterThanOrEqual(0.1);
      expect(low % 3).toBeLessThanOrEqual(0.4);
    }
  });

  it('never reuses or returns a zero id', () => {
    const used = new Set<number>();
    const first = positionId(1.23, 4.56, used);
    const second = positionId(1.21, 4.58, used);
    expect(first).not.toBe(0);
    expect(second).not.toBe(first);
    expect(positionId(1.23, 4.56, new Set())).toBe(first);
  });
});

describe('prepareFootprints', () => {
  const inside = box(10, 10, 20, 20);
  const bowtie: Ring = [
    [100, 100],
    [110, 110],
    [110, 100],
    [100, 110],
  ];
  const outside = box(1200, 0, 1210, 10);
  const acrossEdge = box(995, 0, 1010, 10);
  const tiny = box(50, 50, 51, 51);
  const source = [inside, bowtie, outside, acrossEdge, tiny, box(10, 10, 20, 19)].map(rawFootprint);
  const { footprints, stats } = prepareFootprints(source);

  it('clips by centroid, repairs crossings, drops slivers and dedupes', () => {
    expect(stats.source).toBe(6);
    expect(stats.inCore).toBe(4);
    expect(stats.tooSmall).toBe(1);
    expect(stats.repaired).toBe(1);
    expect(stats.deduped).toBe(1);
    // inside, and the bowtie as two triangles; across the edge has its centroid outside.
    expect(footprints).toHaveLength(3);
    for (const f of footprints) {
      expect(isSimple(f.ring)).toBe(true);
      expect(signedAreaXZ(f.ring)).toBeLessThan(0);
      expect(f.height).toBeGreaterThanOrEqual(3.1);
    }
  });

  it('gives the same ids whatever the source order, and keeps them when shifted', () => {
    const again = prepareFootprints([...source].reverse()).footprints;
    expect(again.map((f) => f.id)).toEqual(footprints.map((f) => f.id));
    expect(new Set(footprints.map((f) => f.id)).size).toBe(footprints.length);
    const moved = shiftFootprint(footprints[0], 3, -2);
    expect(moved.id).toBe(footprints[0].id);
    expect(moved.x).toBeCloseTo(footprints[0].x + 3);
    expect(moved.ring[0][1]).toBeCloseTo(footprints[0].ring[0][1] - 2);
  });
});
