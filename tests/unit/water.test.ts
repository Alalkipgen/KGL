import { describe, expect, it } from 'vitest';
import type { Point } from '../../src/geo/projection.ts';
import { pointInRing } from '../../src/geo/rings.ts';
import { roadWays } from '../../tools/map-builder/roads.ts';
import { buildWater, corridor, stitch } from '../../tools/map-builder/water.ts';
import { box, osmWay } from './support.ts';

const wet = (area: ReturnType<typeof buildWater>['area'], [x, z]: Point) =>
  area.some(([outer, ...holes]) => pointInRing(x, z, outer) && !holes.some((h) => pointInRing(x, z, h)));

describe('stitch', () => {
  it('joins pieces end to end, reversing them as needed', () => {
    const rings = stitch([
      [
        [0, 0],
        [10, 0],
      ],
      [
        [10, 10],
        [10, 0],
      ],
      [
        [10, 10],
        [0, 10],
        [0, 0],
      ],
      [
        [50, 50],
        [60, 50],
      ],
    ]);
    expect(rings).toHaveLength(1);
    expect(rings[0]).toHaveLength(4);
  });
});

describe('corridor', () => {
  it('widens a segment with rounded ends', () => {
    const [quad, ...caps] = corridor([0, 0], [10, 0], 4);
    expect(caps).toHaveLength(2);
    expect(pointInRing(5, 1.9, quad[0] as Point[])).toBe(true);
    expect(corridor([0, 0], [0, 0], 4)).toHaveLength(1);
  });
});

describe('buildWater', () => {
  const stream = osmWay(
    1,
    [
      [0, -100],
      [0, 100],
    ],
    { waterway: 'stream' },
  );
  const road = roadWays([
    osmWay(
      2,
      [
        [-50, 0],
        [50, 0],
      ],
      { highway: 'residential' },
    ),
  ]);

  it('buffers a stream to 3 m and cuts a corridor where a road crosses', () => {
    const water = buildWater([stream], road);
    expect(water.lines).toBe(1);
    expect(water.crossings).toBe(1);
    expect(wet(water.area, [1.4, 50])).toBe(true);
    expect(wet(water.area, [1.7, 50])).toBe(false);
    // Residential 4.5 m + 1 m corridor.
    expect(wet(water.area, [0, 2.5])).toBe(false);
    expect(wet(water.area, [0, 3.5])).toBe(true);
    expect(water.area).toHaveLength(2);
  });

  it('uses the width tag and clips to the Tamu Core', () => {
    const river = osmWay(
      3,
      [
        [900, 500],
        [1200, 500],
      ],
      { waterway: 'river', width: '20' },
    );
    const water = buildWater([river], []);
    expect(wet(water.area, [999, 509])).toBe(true);
    expect(Math.max(...water.area.flatMap(([outer]) => outer.map((p) => p[0])))).toBeCloseTo(1000, 1);
    expect(water.squareMetres).toBeGreaterThan(1900);
    expect(water.squareMetres).toBeLessThan(2200);
  });

  it('reports named water outside the Tamu Core', () => {
    const far = osmWay(
      4,
      [
        [-1088, 0],
        [-1200, 40],
      ],
      { waterway: 'river', 'name:en': 'Far River' },
    );
    const water = buildWater([far], []);
    expect(water.lines).toBe(0);
    expect(water.area).toEqual([]);
    expect(water.outside).toEqual([{ name: 'Far River', distance: expect.closeTo(88, 1) }]);
  });

  it('keeps islands of a water area dry', () => {
    const outer = box(0, 0, 100, 100);
    const inner = box(40, 40, 60, 60);
    const relation = {
      type: 'relation' as const,
      id: 9,
      tags: { natural: 'water', type: 'multipolygon' },
      members: [
        { type: 'way', ref: 1, role: 'outer', geometry: osmWay(1, [...outer, outer[0]], {}).geometry },
        { type: 'way', ref: 2, role: 'inner', geometry: osmWay(2, [...inner, inner[0]], {}).geometry },
      ],
    };
    const water = buildWater([relation], []);
    expect(water.areas).toBe(1);
    expect(wet(water.area, [10, 10])).toBe(true);
    expect(wet(water.area, [50, 50])).toBe(false);
  });
});
