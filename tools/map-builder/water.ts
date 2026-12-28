/**
 * Water as an obstacle: OSM water areas and buffered waterway lines, clipped to the Tamu Core, with
 * a corridor cut wherever a road crosses (bridge or ford).
 */
import polygonClipping, { type MultiPolygon, type Polygon } from 'polygon-clipping';
import { CORE_HALF } from '../../src/geo/areas.ts';
import { lonLatToXZ, type Point } from '../../src/geo/projection.ts';
import { pointInRing } from '../../src/geo/rings.ts';
import { segmentsCross } from '../../src/geo/segments.ts';
import { ROAD_WIDTHS } from '../../src/world/format.ts';
import type { LonLat, OsmElement } from './raw.ts';
import type { RoadWay } from './roads.ts';
import { boxOf, boxesOverlap, openRing, polygonsArea } from './shapes.ts';

/** Metres; a width tag wins. */
const WATERWAY_WIDTHS: Record<string, number> = { river: 12, canal: 6, stream: 3, drain: 1.5, ditch: 1.5 };
/** Metres a road corridor is wider than the road. */
const CORRIDOR_MARGIN = 1;

export interface Water {
  area: MultiPolygon;
  areas: number;
  lines: number;
  /** Road ways that cross or enter water, so got a corridor. */
  crossings: number;
  squareMetres: number;
  /** Named water that stays outside the Tamu Core, with its distance in metres. */
  outside: { name: string; distance: number }[];
}

const toPoints = (line: readonly LonLat[]) => line.map(({ lat, lon }) => lonLatToXZ(lon, lat));
const snap = ([x, z]: Point): Point => [Math.round(x * 100) / 100, Math.round(z * 100) / 100];

/** Joins relation member ways end to end into closed rings. */
export function stitch(lines: readonly Point[][]): Point[][] {
  const same = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01;
  const open = lines.map((line) => [...line]);
  const rings: Point[][] = [];
  while (open.length) {
    const chain = open.shift()!;
    while (!same(chain[0], chain.at(-1)!)) {
      const end = chain.at(-1)!;
      const i = open.findIndex((line) => same(line[0], end) || same(line.at(-1)!, end));
      if (i < 0) break;
      const [line] = open.splice(i, 1);
      chain.push(...(same(line[0], end) ? line : line.reverse()).slice(1));
    }
    if (chain.length > 3 && same(chain[0], chain.at(-1)!)) rings.push(openRing(chain.slice(0, -1)));
  }
  return rings;
}

/** A segment widened to `width`, with rounded ends. */
export function corridor(a: Point, b: Point, width: number): Polygon[] {
  const half = width / 2;
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const cap = ([x, z]: Point): Polygon => [
    Array.from({ length: 8 }, (_, i) => {
      const angle = ((i + 0.5) * Math.PI) / 4;
      return snap([x + half * Math.cos(angle), z + half * Math.sin(angle)]);
    }),
  ];
  if (length < 0.01) return [cap(a)];
  const nx = (-(b[1] - a[1]) / length) * half;
  const nz = ((b[0] - a[0]) / length) * half;
  const quad: Polygon = [
    [
      snap([a[0] + nx, a[1] + nz]),
      snap([b[0] + nx, b[1] + nz]),
      snap([b[0] - nx, b[1] - nz]),
      snap([a[0] - nx, a[1] - nz]),
    ],
  ];
  return [quad, cap(a), cap(b)];
}

const union = (polygons: Polygon[]): MultiPolygon =>
  polygons.length ? polygonClipping.union(polygons[0], ...polygons.slice(1)) : [];

/** Distance from the Tamu Core to the nearest point of the lines. */
function distanceFromCore(lines: readonly Point[][]): number {
  const beyond = (v: number) => Math.max(0, Math.abs(v) - CORE_HALF);
  return Math.min(...lines.flat().map(([x, z]) => Math.hypot(beyond(x), beyond(z))));
}

/** Water polygons of the source that reach the Tamu Core, before clipping and corridors. */
export function sourceWater(elements: readonly OsmElement[]) {
  const polygons: Polygon[] = [];
  const outside: Water['outside'] = [];
  let areas = 0;
  let lines = 0;
  const near = CORE_HALF + 20;
  const core = { minX: -near, minZ: -near, maxX: near, maxZ: near };
  const reaches = (points: readonly Point[]) => boxesOverlap(boxOf(points), core);
  for (const element of elements) {
    const tags = element.tags ?? {};
    const name = tags['name:en'] ?? tags.name;
    if (name && (tags.waterway || tags.natural === 'water')) {
      const outline = [element.geometry, ...(element.members ?? []).map((m) => m.geometry)];
      const distance = distanceFromCore(outline.filter((line) => line !== undefined).map(toPoints));
      if (distance > 0 && Number.isFinite(distance)) outside.push({ name, distance });
    }
    if (tags.natural === 'water' && element.type === 'way' && element.geometry) {
      const rings = stitch([toPoints(element.geometry)]).filter(reaches);
      for (const ring of rings) polygons.push([ring]);
      if (rings.length) areas++;
    } else if (tags.natural === 'water' && element.type === 'relation') {
      const members = (role: string) =>
        stitch(
          (element.members ?? [])
            .filter((m) => m.role === role && m.geometry)
            .map((m) => toPoints(m.geometry!)),
        );
      const holes = members('inner');
      const outers = members('outer').filter(reaches);
      for (const outer of outers) {
        polygons.push([outer, ...holes.filter((hole) => pointInRing(hole[0][0], hole[0][1], outer))]);
      }
      if (outers.length) areas++;
    } else if (tags.waterway && element.type === 'way' && element.geometry) {
      const width = Number.parseFloat(tags.width ?? '') || WATERWAY_WIDTHS[tags.waterway];
      if (!width) continue;
      const points = toPoints(element.geometry);
      const pieces: Polygon[] = [];
      for (let i = 0; i + 1 < points.length; i++) {
        if (!boxesOverlap(boxOf([points[i], points[i + 1]], width), core)) continue;
        pieces.push(...corridor(points[i], points[i + 1], width));
      }
      if (pieces.length) {
        polygons.push(...union(pieces));
        lines++;
      }
    }
  }
  return { polygons, areas, lines, outside };
}

export function buildWater(elements: readonly OsmElement[], roads: readonly RoadWay[]): Water {
  const { polygons, areas, lines, outside } = sourceWater(elements);
  const square: Polygon = [
    [
      [-CORE_HALF, -CORE_HALF],
      [CORE_HALF, -CORE_HALF],
      [CORE_HALF, CORE_HALF],
      [-CORE_HALF, CORE_HALF],
    ],
  ];
  let area = polygons.length ? polygonClipping.intersection(union(polygons), square) : [];
  const boxes = area.map((polygon) => boxOf(polygon[0]));
  const edges = area.flatMap((polygon) =>
    polygon.flatMap((ring) => ring.slice(1).map((b, i) => [ring[i], b] as const)),
  );
  const wet = ([x, z]: Point) =>
    area.some(([outer, ...holes]) => pointInRing(x, z, outer) && !holes.some((h) => pointInRing(x, z, h)));
  const cuts: Polygon[] = [];
  let crossings = 0;
  for (const road of roads) {
    const width = ROAD_WIDTHS[road.roadClass] + CORRIDOR_MARGIN;
    let crosses = false;
    for (let i = 0; i + 1 < road.points.length; i++) {
      const [a, b] = [road.points[i], road.points[i + 1]];
      const box = boxOf([a, b], width);
      if (!boxes.some((other) => boxesOverlap(box, other))) continue;
      crosses ||=
        wet(a) ||
        wet(b) ||
        edges.some(([c, d]) => segmentsCross(a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]));
      cuts.push(...corridor(a, b, width));
    }
    if (crosses) crossings++;
  }
  if (area.length && cuts.length) area = polygonClipping.difference(area, union(cuts));
  return { area, areas, lines, crossings, squareMetres: polygonsArea(area), outside };
}
