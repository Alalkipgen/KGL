/** OSM highway ways as road lines and the Road Graph: junctions, lengths, classes, clearance. */
import { ROAD_CLASSES, type RoadClass } from '../../src/world/format.ts';
import { CORE_HALF, inCore } from '../../src/geo/areas.ts';
import { lonLatToXZ, type Point } from '../../src/geo/projection.ts';
import { positionId } from './hash.ts';
import type { OsmElement } from './raw.ts';

/** Roads are clipped this far inside the Tamu Core so their ends keep the needed clearance. */
const CLIP = CORE_HALF - 1;
const MAX_EDGE = 25;
/** An edge needs this much room along its whole length, or it is marked blocked. */
export const ROAD_CLEARANCE = 0.6;

const CLASSES: Record<string, RoadClass> = {
  motorway: 'primary',
  trunk: 'primary',
  primary: 'primary',
  secondary: 'secondary',
  tertiary: 'tertiary',
  unclassified: 'residential',
  residential: 'residential',
  living_street: 'residential',
  road: 'residential',
  service: 'service',
  track: 'path',
  path: 'path',
  footway: 'path',
  pedestrian: 'path',
  steps: 'path',
  cycleway: 'path',
  bridleway: 'path',
};

export interface RoadWay {
  id: number;
  roadClass: RoadClass;
  /** Tunnels, covered ways and building passages may run through footprints. */
  covered: boolean;
  nodes: number[];
  points: Point[];
}

export function roadWays(elements: readonly OsmElement[]): RoadWay[] {
  const ways: RoadWay[] = [];
  for (const element of elements) {
    const tags = element.tags ?? {};
    const roadClass = CLASSES[(tags.highway ?? '').replace(/_link$/, '')];
    if (element.type !== 'way' || !roadClass || !element.geometry || !element.nodes) continue;
    ways.push({
      id: element.id,
      roadClass,
      covered: [tags.tunnel, tags.covered].some((value) => value !== undefined && value !== 'no'),
      nodes: element.nodes,
      points: element.geometry.map(({ lat, lon }) => lonLatToXZ(lon, lat)),
    });
  }
  return ways.sort((a, b) => a.id - b.id);
}

/** Parameters of the part of segment ab inside the square of half size `half`, or null. */
export function clipToSquare(a: Point, b: Point, half: number): [number, number] | null {
  let from = 0;
  let to = 1;
  for (const axis of [0, 1]) {
    const delta = b[axis] - a[axis];
    if (delta === 0) {
      if (Math.abs(a[axis]) > half) return null;
      continue;
    }
    const low = (-half - a[axis]) / delta;
    const high = (half - a[axis]) / delta;
    from = Math.max(from, Math.min(low, high));
    to = Math.min(to, Math.max(low, high));
  }
  return from < to ? [from, to] : null;
}

export interface RoadEdge {
  a: number;
  b: number;
  length: number;
  roadClass: RoadClass;
  blocked: boolean;
  wayId: number;
}

export interface RoadGraph {
  nodes: { x: number; z: number; id: number }[];
  edges: RoadEdge[];
}

export function buildRoadGraph(ways: readonly RoadWay[]): RoadGraph {
  const nodes: RoadGraph['nodes'] = [];
  const edges: RoadEdge[] = [];
  const used = new Set<number>();
  const byKey = new Map<string, number>();
  const linked = new Set<string>();
  const node = (key: string, [x, z]: Point) => {
    let index = byKey.get(key);
    if (index === undefined) {
      index = nodes.push({ x, z, id: positionId(x, z, used) }) - 1;
      byKey.set(key, index);
    }
    return index;
  };
  const at = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const key = ([x, z]: Point) => `at ${Math.round(x * 100)} ${Math.round(z * 100)}`;

  for (const way of ways) {
    for (let i = 0; i + 1 < way.points.length; i++) {
      const [a, b] = [way.points[i], way.points[i + 1]];
      const span = clipToSquare(a, b, CLIP);
      if (!span) continue;
      const [from, to] = span;
      const start = at(a, b, from);
      const end = at(a, b, to);
      const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
      const parts = Math.max(1, Math.ceil(length / MAX_EDGE));
      let previous = node(from === 0 ? `osm ${way.nodes[i]}` : key(start), start);
      for (let part = 1; part <= parts; part++) {
        const point = at(start, end, part / parts);
        const last = part === parts && to === 1;
        const next = node(last ? `osm ${way.nodes[i + 1]}` : key(point), point);
        const pair = previous < next ? `${previous} ${next}` : `${next} ${previous}`;
        if (next !== previous && !linked.has(pair)) {
          linked.add(pair);
          const length = Math.hypot(nodes[next].x - nodes[previous].x, nodes[next].z - nodes[previous].z);
          edges.push({
            a: previous,
            b: next,
            length,
            roadClass: way.roadClass,
            blocked: false,
            wayId: way.id,
          });
        }
        previous = next;
      }
    }
  }
  return { nodes, edges };
}

/** Marks edges where some point, sampled every metre, has less than the needed clearance. */
export function markBlocked(graph: RoadGraph, isBlocked: (x: number, z: number, radius: number) => boolean) {
  for (const edge of graph.edges) {
    const a = graph.nodes[edge.a];
    const b = graph.nodes[edge.b];
    const samples = Math.max(1, Math.ceil(edge.length));
    for (let i = 0; i <= samples && !edge.blocked; i++) {
      const t = i / samples;
      edge.blocked = isBlocked(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, ROAD_CLEARANCE);
    }
  }
}

/** Road length inside the Tamu Core by class, in metres. */
export function lengthByClass(graph: RoadGraph): Record<RoadClass, number> {
  const totals = Object.fromEntries(ROAD_CLASSES.map((name) => [name, 0])) as Record<RoadClass, number>;
  for (const edge of graph.edges) {
    const a = graph.nodes[edge.a];
    if (inCore(a.x, a.z)) totals[edge.roadClass] += edge.length;
  }
  return totals;
}
