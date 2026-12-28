import { describe, expect, it } from 'vitest';
import type { Point } from '../../src/geo/projection.ts';
import type { Ring } from '../../src/geo/rings.ts';
import { alignmentCheck, insideSpans, osmReferences } from '../../tools/map-builder/align.ts';
import { roadWays } from '../../tools/map-builder/roads.ts';
import { box, osmWay } from './support.ts';

/** Two crossing streets lined with 6 m deep houses 2 m from the road centre line. */
function town() {
  const houses: Ring[] = [];
  for (let at = -200; at < 200; at += 20) {
    if (Math.abs(at + 5) < 15) continue;
    houses.push(box(at, -8, at + 10, -2), box(at, 2, at + 10, 8));
    houses.push(box(-8, at, -2, at + 10), box(2, at, 8, at + 10));
  }
  const ways = roadWays([
    osmWay(
      1,
      [
        [-300, 0],
        [300, 0],
      ],
      { highway: 'residential' },
    ),
    osmWay(
      2,
      [
        [0, -300],
        [0, 300],
      ],
      { highway: 'residential' },
    ),
  ]);
  return { houses, ways };
}
const move = (rings: Ring[], dx: number, dz: number): Ring[] =>
  rings.map((ring) => ring.map(([x, z]): Point => [x + dx, z + dz]));

describe('insideSpans', () => {
  it('returns the merged ranges of a segment inside rings', () => {
    const spans = insideSpans([0, 0], [100, 0], [box(10, -5, 20, 5), box(20, -5, 30, 5), box(50, -5, 60, 5)]);
    expect(spans).toHaveLength(2);
    expect(spans[0][0]).toBeCloseTo(0.1);
    expect(spans[0][1]).toBeCloseTo(0.3);
    expect(spans[1]).toEqual([expect.closeTo(0.5), expect.closeTo(0.6)]);
  });

  it('counts a segment that starts inside', () => {
    expect(insideSpans([0, 0], [10, 0], [box(-5, -5, 5, 5)])).toEqual([[0, 0.5]]);
  });
});

describe('alignmentCheck', () => {
  it('leaves footprints alone when no road runs through them', () => {
    const { houses, ways } = town();
    const result = alignmentCheck(houses, ways);
    expect(result.before).toBe(0);
    expect(result.applied).toEqual({ x: 0, z: 0 });
    expect(result.roadLength).toBeCloseTo(1200);
  });

  it('finds and applies the shift back when the footprints are offset', () => {
    const { houses, ways } = town();
    const result = alignmentCheck(move(houses, 4, -3), ways);
    expect(result.before).toBeGreaterThan(100);
    // Any shift that clears both streets will do; it must undo most of the offset.
    expect(Math.abs(result.applied.x + 4)).toBeLessThanOrEqual(2);
    expect(Math.abs(result.applied.z - 3)).toBeLessThanOrEqual(2);
    expect(result.after).toBe(0);
    expect(result.best.inside).toBe(0);
    expect(result.stretches).toEqual([]);
  });

  it('does not apply a shift that helps less than half', () => {
    const { houses, ways } = town();
    // One block straddles the road wherever it moves within ±10 m.
    const block = box(20, -30, 60, 30);
    const result = alignmentCheck([...houses, block], ways);
    expect(result.before).toBeCloseTo(40);
    expect(result.applied).toEqual({ x: 0, z: 0 });
    expect(result.after).toBeCloseTo(40);
    expect(result.stretches[0]).toMatchObject({ wayId: 1, length: expect.closeTo(40) });
    expect(result.stretches[0].x).toBeCloseTo(40);
  });

  it('ignores tunnels and building passages', () => {
    const ways = roadWays([
      osmWay(
        1,
        [
          [0, 0],
          [100, 0],
        ],
        { highway: 'service', tunnel: 'building_passage' },
      ),
    ]);
    expect(alignmentCheck([box(10, -5, 20, 5)], ways).roadLength).toBe(0);
  });

  it('joins a stretch across the segments of one way', () => {
    const ways = roadWays([
      osmWay(
        7,
        [
          [0, 0],
          [10, 0],
          [20, 0],
          [30, 0],
        ],
        { highway: 'path' },
      ),
    ]);
    const result = alignmentCheck([box(5, -20, 25, 20)], ways);
    expect(result.stretches).toHaveLength(1);
    expect(result.stretches[0].length).toBeCloseTo(20);
  });
});

describe('osmReferences', () => {
  it('matches OSM buildings to the footprint that overlaps them', () => {
    const outline = box(0, 0, 10, 10);
    const elements = [
      osmWay(5, [...outline, outline[0]], { building: 'yes' }),
      osmWay(6, [...box(100, 100, 110, 110), box(100, 100, 110, 110)[0]], { building: 'yes' }),
      osmWay(7, [...outline, outline[0]], { amenity: 'school' }),
    ];
    const [first, second] = osmReferences(elements, [box(1, -1, 11, 9)]);
    expect(first.wayId).toBe(5);
    expect(first.iou).toBeGreaterThan(0.6);
    expect(first.east).toBeCloseTo(1, 5);
    expect(first.south).toBeCloseTo(-1, 5);
    expect(second).toMatchObject({ wayId: 6, iou: 0 });
  });
});
