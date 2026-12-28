import { describe, expect, it } from 'vitest';
import { pointInRing, signedAreaXZ } from '../../src/geo/rings.ts';
import { EDGE_BOUNDS, EDGE_BUILDING, EDGE_WATER } from '../../src/world/format.ts';
import {
  boundsRing,
  bridge,
  convexHull,
  gapBridges,
  type SourceEdge,
} from '../../tools/map-builder/collision.ts';
import { box, footprint, worldOf } from './support.ts';

const edge = (ax: number, az: number, bx: number, bz: number, owner: number, height = 3): SourceEdge => ({
  a: [ax, az],
  b: [bx, bz],
  owner,
  kind: EDGE_BUILDING,
  height,
  id: owner + 1,
});
const buildingRings = (rings: ReturnType<typeof worldOf>['rings']) =>
  rings.filter((ring) => ring.edges[0].kind === EDGE_BUILDING);

describe('convexHull', () => {
  it('drops inner and collinear points', () => {
    expect(
      convexHull([
        [0, 0],
        [1, 0],
        [2, 0],
        [2, 2],
        [0, 2],
        [1, 1],
      ]),
    ).toHaveLength(4);
  });
});

describe('bridge', () => {
  it('fills the whole overlap of two parallel walls closer than 0.8 m', () => {
    const ring = bridge(edge(0, 0, 0, 10, 0), edge(0.5, 2, 0.5, 8, 1))!;
    expect(pointInRing(0.25, 2.5, ring)).toBe(true);
    expect(pointInRing(0.25, 7.5, ring)).toBe(true);
    expect(pointInRing(0.25, 9, ring)).toBe(false);
  });

  it('refuses walls 0.8 m or more apart, touching walls and crossing walls', () => {
    expect(bridge(edge(0, 0, 0, 10, 0), edge(0.8, 0, 0.8, 10, 1))).toBeNull();
    expect(bridge(edge(0, 0, 0, 10, 0), edge(0, 2, 0, 8, 1))).toBeNull();
    expect(bridge(edge(-1, 5, 1, 5, 0), edge(0, 0, 0, 10, 1))).toBeNull();
  });

  it('fills the gap at a corner', () => {
    const ring = bridge(edge(0, 0, 10, 0, 0), edge(10.4, 0.3, 20, 0.3, 1))!;
    expect(ring).not.toBeNull();
    expect(Math.abs(signedAreaXZ(ring))).toBeGreaterThan(0);
  });

  it('only bridges walls of different obstacles, taking the lower height and water over walls', () => {
    const walls = [edge(0, 0, 0, 5, 0, 6), edge(0.5, 0, 0.5, 5, 0, 6), edge(1, 0, 1, 5, 1, 3)];
    const [only] = gapBridges(walls);
    expect(only).toMatchObject({ kind: EDGE_BUILDING, height: 3, id: 2 });
    const shore = gapBridges([walls[1], { ...walls[2], kind: EDGE_WATER, height: 0, id: 0 }]);
    expect(shore[0]).toMatchObject({ kind: EDGE_WATER, height: 0, id: 0 });
  });
});

describe('buildCollisionRings', () => {
  it('merges overlapping and touching footprints into one ring', () => {
    const { rings } = worldOf([footprint(box(0, 0, 10, 10), 3, 1), footprint(box(10, 0, 20, 10), 3, 2)]);
    expect(buildingRings(rings)).toHaveLength(1);
    expect(Math.abs(signedAreaXZ(buildingRings(rings)[0].points))).toBeCloseTo(200, 1);
  });

  it('closes a 0.5 m gap, keeps a 0.9 m gap open', () => {
    const closed = worldOf([footprint(box(0, 0, 10, 10), 3, 1), footprint(box(10.5, 0, 20, 10), 3, 2)]);
    expect(buildingRings(closed.rings)).toHaveLength(1);
    expect(closed.stats.buildingBridges).toBeGreaterThan(0);
    expect(closed.query.isBlocked(10.25, 5, 0)).toBe(true);
    const open = worldOf([footprint(box(0, 0, 10, 10), 3, 1), footprint(box(10.9, 0, 20, 10), 3, 2)]);
    expect(buildingRings(open.rings)).toHaveLength(2);
    expect(open.query.isBlocked(10.45, 5, 0)).toBe(false);
  });

  it('gives each edge the height and building of the wall under it, tallest where they meet', () => {
    const { rings, stats } = worldOf([
      footprint(box(0, 0, 10, 10), 3.2, 7),
      footprint(box(10, 2, 20, 8), 6.3, 9),
    ]);
    expect(stats.unmatchedEdges).toBe(0);
    const [ring] = buildingRings(rings);
    const attribute = (x: number, z: number) =>
      ring.points
        .map((a, i) => ({ a, b: ring.points[(i + 1) % ring.points.length], e: ring.edges[i] }))
        .find(({ a, b }) => Math.abs((a[0] + b[0]) / 2 - x) < 0.01 && Math.abs((a[1] + b[1]) / 2 - z) < 0.01)!
        .e;
    expect(attribute(0, 5)).toMatchObject({ height: 3.2, id: 7 });
    expect(attribute(20, 5)).toMatchObject({ height: 6.3, id: 9 });
    // The stub of the lower building's East wall above the taller one.
    expect(attribute(10, 1)).toMatchObject({ height: 3.2, id: 7 });
  });

  it('winds outer rings negative and courtyards and the bounds positive', () => {
    const walls = [box(0, 0, 30, 5), box(0, 25, 30, 30), box(0, 5, 5, 25), box(25, 5, 30, 25)].map(
      (ring, i) => footprint(ring, 3, i + 1),
    );
    const { rings, query } = worldOf(walls);
    const [outer, yard] = buildingRings(rings);
    expect(outer.hole).toBe(false);
    expect(yard.hole).toBe(true);
    expect(signedAreaXZ(outer.points)).toBeLessThan(0);
    expect(signedAreaXZ(yard.points)).toBeGreaterThan(0);
    expect(query.isBlocked(15, 15, 0.4)).toBe(false);
    expect(query.isBlocked(2, 15, 0)).toBe(true);
    const bounds = boundsRing();
    expect(signedAreaXZ(bounds.points)).toBeGreaterThan(0);
    expect(bounds.edges.every((e) => e.kind === EDGE_BOUNDS)).toBe(true);
    expect(rings.at(-1)).toEqual(bounds);
  });

  it('keeps water separate, without height, and bridges a narrow strip between wall and water', () => {
    const water = [[box(10.5, -20, 16, 20)]];
    const { rings, stats, query } = worldOf([footprint(box(0, 0, 10, 10), 3, 1)], water);
    expect(rings.filter((r) => r.edges[0].kind === EDGE_WATER).length).toBeGreaterThan(0);
    expect(
      rings
        .flatMap((r) => r.edges)
        .filter((e) => e.kind === EDGE_WATER)
        .every((e) => e.height === 0),
    ).toBe(true);
    expect(stats.waterBridges).toBeGreaterThan(0);
    expect(query.isBlocked(10.25, 5, 0)).toBe(true);
    expect(query.isBlocked(13, 5, 0)).toBe(true);
    expect(query.isBlocked(18, 5, 0.4)).toBe(false);
  });
});
