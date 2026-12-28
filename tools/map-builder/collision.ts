/**
 * Collision Rings: footprints and water, each unioned, with gaps under 0.8 m closed, plus the Tamu
 * Core bounds. Every output edge takes the height, kind and building id of the source edge under it.
 */
import polygonClipping, { type MultiPolygon, type Polygon } from 'polygon-clipping';
import { CORE_HALF } from '../../src/geo/areas.ts';
import type { Point } from '../../src/geo/projection.ts';
import { orientRing, signedAreaXZ } from '../../src/geo/rings.ts';
import { closestParam, distanceToSegment, segmentsCross } from '../../src/geo/segments.ts';
import { BOUNDS_HEIGHT, EDGE_BOUNDS, EDGE_BUILDING, EDGE_WATER } from '../../src/world/format.ts';
import { ringSuccessors, type CollisionData } from '../../src/world/world-pack.ts';
import type { Footprint } from './footprints.ts';
import { boxOf, createSpatialHash, openRing } from './shapes.ts';

export const MAX_GAP = 0.8;
/** How far along both walls a bridge reaches past their closest points. */
const BRIDGE_REACH = 0.1;

export interface Attribute {
  kind: number;
  height: number;
  id: number;
}

export interface SourceEdge extends Attribute {
  a: Point;
  b: Point;
  owner: number;
}

export interface Ring {
  points: Point[];
  hole: boolean;
  edges: Attribute[];
}

export interface CollisionStats {
  buildingBridges: number;
  waterBridges: number;
  unmatchedEdges: number;
  failedUnions: number;
  buildingRings: number;
  waterRings: number;
}

const snap = ([x, z]: Point): Point => [Math.round(x * 100) / 100, Math.round(z * 100) / 100];

const ringEdges = (ring: readonly Point[], owner: number, attribute: Attribute): SourceEdge[] =>
  ring.map((a, i) => ({ a, b: ring[(i + 1) % ring.length], owner, ...attribute }));

/** Andrew's monotone chain. */
export function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const turn = (o: Point, a: Point, b: Point) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (input: Point[]) => {
    const chain: Point[] = [];
    for (const p of input) {
      while (chain.length > 1 && turn(chain.at(-2)!, chain.at(-1)!, p) <= 0) chain.pop();
      chain.push(p);
    }
    return chain.slice(0, -1);
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** A polygon that fills the gap between two walls closer than MAX_GAP, or null. */
export function bridge(e: SourceEdge, f: SourceEdge): Point[] | null {
  if (segmentsCross(e.a[0], e.a[1], e.b[0], e.b[1], f.a[0], f.a[1], f.b[0], f.b[1])) return null;
  const project = (p: Point, s: SourceEdge) => {
    const t = closestParam(p[0], p[1], s.a[0], s.a[1], s.b[0], s.b[1]);
    const q: Point = [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t];
    return { p, q, t, d: Math.hypot(p[0] - q[0], p[1] - q[1]) };
  };
  const ends = [
    ...[e.a, e.b].map((p) => ({ ...project(p, f), from: e, to: f })),
    ...[f.a, f.b].map((p) => ({ ...project(p, e), from: f, to: e })),
  ];
  const closest = ends.reduce((best, item) => (item.d < best.d ? item : best));
  if (closest.d < 0.005 || closest.d >= MAX_GAP) return null;
  const along = (p: Point, s: SourceEdge): Point[] => {
    const length = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
    const t = closestParam(p[0], p[1], s.a[0], s.a[1], s.b[0], s.b[1]);
    return [-BRIDGE_REACH, BRIDGE_REACH].map((reach) => {
      const u = Math.min(1, Math.max(0, t + reach / length));
      return [s.a[0] + (s.b[0] - s.a[0]) * u, s.a[1] + (s.b[1] - s.a[1]) * u];
    });
  };
  const points = [
    ...along(closest.p, closest.from),
    ...along(closest.q, closest.to),
    ...ends.filter((item) => item.d < MAX_GAP).flatMap((item) => [item.p, item.q]),
  ];
  const hull = convexHull(points.map(snap));
  return hull.length >= 3 && Math.abs(signedAreaXZ(hull)) > 1e-3 ? hull : null;
}

/** Bridge polygons for every pair of walls of different obstacles that are closer than MAX_GAP. */
export function gapBridges(edges: readonly SourceEdge[]) {
  const hash = createSpatialHash<number>(4);
  edges.forEach((edge, i) => hash.insert(boxOf([edge.a, edge.b]), i));
  const bridges: { ring: Point[]; kind: number; height: number; id: number }[] = [];
  edges.forEach((e, i) => {
    for (const j of hash.query(boxOf([e.a, e.b], MAX_GAP))) {
      const f = edges[j];
      if (j <= i || e.owner === f.owner) continue;
      const ring = bridge(e, f);
      if (!ring) continue;
      // A bridge that touches water is water, so shots pass it.
      const low = e.height <= f.height ? e : f;
      const water = e.kind === EDGE_WATER || f.kind === EDGE_WATER;
      bridges.push(
        water
          ? { ring, kind: EDGE_WATER, height: 0, id: 0 }
          : { ring, kind: EDGE_BUILDING, height: low.height, id: low.id },
      );
    }
  });
  return bridges;
}

/** Union in clusters of touching boxes, which keeps polygon-clipping fast and stable. */
export function unionClusters(polygons: readonly Polygon[]): { result: MultiPolygon; failed: number } {
  const parent = polygons.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const boxes = polygons.map((polygon) => boxOf(polygon[0], 0.01));
  const hash = createSpatialHash<number>(16);
  boxes.forEach((box, i) => {
    for (const j of hash.query(box)) {
      const other = boxes[j];
      if (
        box.minX <= other.maxX &&
        other.minX <= box.maxX &&
        box.minZ <= other.maxZ &&
        other.minZ <= box.maxZ
      ) {
        parent[root(i)] = root(j);
      }
    }
    hash.insert(box, i);
  });
  const clusters = new Map<number, Polygon[]>();
  polygons.forEach((polygon, i) => {
    const key = root(i);
    const cluster = clusters.get(key);
    if (cluster) cluster.push(polygon);
    else clusters.set(key, [polygon]);
  });
  const result: MultiPolygon = [];
  let failed = 0;
  for (const [first, ...rest] of clusters.values()) {
    try {
      result.push(...polygonClipping.union(first, ...rest));
    } catch {
      let merged: MultiPolygon = [first];
      for (const polygon of rest) {
        try {
          merged = polygonClipping.union(merged, polygon);
        } catch {
          // Keep it as its own ring: overlapping rings still block, they only keep an inner edge.
          result.push(polygon);
          failed++;
        }
      }
      result.push(...merged);
    }
  }
  return { result, failed };
}

/** The rings of a union, each edge carrying the attributes of the source edge it lies on. */
export function attributeRings(union: MultiPolygon, sources: readonly SourceEdge[]) {
  const hash = createSpatialHash<SourceEdge>(4);
  for (const edge of sources) hash.insert(boxOf([edge.a, edge.b], 0.05), edge);
  let unmatched = 0;
  const distance = (p: Point, s: SourceEdge) => distanceToSegment(p[0], p[1], s.a[0], s.a[1], s.b[0], s.b[1]);
  const attributeOf = (a: Point, b: Point): Attribute => {
    const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let near = [...hash.query(boxOf([mid], 0.05))].filter((s) => distance(mid, s) < 0.02);
    // Where walls coincide, the tallest counts.
    near.sort((s, t) => t.height - s.height || s.id - t.id);
    if (!near.length) {
      unmatched++;
      near = [...hash.query(boxOf([mid], 2))].sort((s, t) => distance(mid, s) - distance(mid, t));
    }
    const [{ kind, height, id }] = near;
    return { kind, height, id };
  };

  const rings: Ring[] = [];
  for (const polygon of union) {
    polygon.forEach((closed, index) => {
      const points = orientRing(openRing(closed), index > 0).filter((p, i, all) => {
        const before = all[(i + all.length - 1) % all.length];
        return Math.hypot(p[0] - before[0], p[1] - before[1]) >= 0.005;
      });
      if (points.length < 3) return;
      const edges = points.map((a, i) => attributeOf(a, points[(i + 1) % points.length]));
      // Drop points that only split a straight wall of one building.
      for (let i = 0; i < points.length && points.length > 3; i++) {
        const before = (i + points.length - 1) % points.length;
        const [p, q, r] = [points[before], points[i], points[(i + 1) % points.length]];
        const base = Math.hypot(r[0] - p[0], r[1] - p[1]);
        const [e, f] = [edges[before], edges[i]];
        const straight =
          base > 0 && Math.abs((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / base < 0.005;
        const onwards = (q[0] - p[0]) * (r[0] - q[0]) + (q[1] - p[1]) * (r[1] - q[1]) > 0;
        if (straight && onwards && e.kind === f.kind && e.height === f.height && e.id === f.id) {
          points.splice(i, 1);
          edges.splice(i, 1);
          i--;
        }
      }
      rings.push({ points, hole: index > 0, edges });
    });
  }
  return { rings, unmatched };
}

export function buildCollisionRings(
  footprints: readonly Footprint[],
  water: MultiPolygon,
): { rings: Ring[]; stats: CollisionStats } {
  const buildings = footprints.map((f) => ({
    ring: f.ring.map(snap),
    kind: EDGE_BUILDING,
    height: f.height,
    id: f.id,
  }));
  const wet: Polygon[] = water.map((polygon) => polygon.map((ring) => openRing(ring).map(snap)));
  const buildingEdges = buildings.flatMap((b, i) => ringEdges(b.ring, i, b));
  const waterAttribute = { kind: EDGE_WATER, height: 0, id: 0 };
  const waterEdges = wet.flatMap((polygon, i) =>
    polygon.flatMap((ring) => ringEdges(ring, buildings.length + i, waterAttribute)),
  );
  const bridges = gapBridges([...buildingEdges, ...waterEdges]);
  const wallBridges = bridges.filter((b) => b.kind === EDGE_BUILDING);
  const shoreBridges = bridges.filter((b) => b.kind === EDGE_WATER);

  const stats: CollisionStats = {
    buildingBridges: wallBridges.length,
    waterBridges: shoreBridges.length,
    unmatchedEdges: 0,
    failedUnions: 0,
    buildingRings: 0,
    waterRings: 0,
  };
  const merge = (polygons: Polygon[], sources: SourceEdge[]) => {
    const { result, failed } = unionClusters(polygons);
    const { rings, unmatched } = attributeRings(result, sources);
    stats.failedUnions += failed;
    stats.unmatchedEdges += unmatched;
    return rings;
  };
  const extra = (list: typeof bridges) =>
    list.flatMap((b) => ringEdges(b.ring, -1, { kind: b.kind, height: b.height, id: b.id }));
  const walls = merge(
    [...buildings, ...wallBridges].map((b) => [b.ring]),
    [...buildingEdges, ...extra(wallBridges)],
  );
  const shores = merge(
    [...wet, ...shoreBridges.map((b): Polygon => [b.ring])],
    [...waterEdges, ...extra(shoreBridges)],
  );
  stats.buildingRings = walls.length;
  stats.waterRings = shores.length;
  return { rings: [...walls, ...shores, boundsRing()], stats };
}

/** The Tamu Core edge as a hole: its walls face inwards. */
export function boundsRing(): Ring {
  const half = CORE_HALF;
  const points = orientRing(
    [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
    ],
    true,
  );
  const edge = { kind: EDGE_BOUNDS, height: BOUNDS_HEIGHT, id: 0 };
  return { points, hole: true, edges: points.map(() => ({ ...edge })) };
}

/** Flat arrays of the rings, as the World Pack stores them, without the Spatial Grid. */
export function ringArrays(rings: readonly Ring[]): Omit<CollisionData, 'grid'> {
  const count = rings.reduce((sum, ring) => sum + ring.points.length, 0);
  const vertices = new Float32Array(count * 2);
  const edgeHeight = new Float32Array(count);
  const edgeBuilding = new Uint32Array(count);
  const edgeKind = new Uint8Array(count);
  let at = 0;
  const table = rings.map((ring) => {
    const start = at;
    ring.points.forEach(([x, z], i) => {
      vertices[at * 2] = x;
      vertices[at * 2 + 1] = z;
      edgeHeight[at] = ring.edges[i].height;
      edgeBuilding[at] = ring.edges[i].id;
      edgeKind[at] = ring.edges[i].kind;
      at++;
    });
    return { start, count: ring.points.length, hole: ring.hole };
  });
  return {
    bounds: { minX: -CORE_HALF, minZ: -CORE_HALF, maxX: CORE_HALF, maxZ: CORE_HALF },
    vertices,
    next: ringSuccessors(table, count),
    edgeHeight,
    edgeBuilding,
    edgeKind,
    rings: table,
  };
}
