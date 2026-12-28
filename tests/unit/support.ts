/** Small synthetic towns for the World tests: footprints go through the real Collision Ring steps. */
import type { Ring } from '../../src/geo/rings.ts';
import { orientRing } from '../../src/geo/rings.ts';
import { xzToLonLat, type Point } from '../../src/geo/projection.ts';
import type { CollisionData } from '../../src/world/world-pack.ts';
import { createWorldQuery } from '../../src/world/world-query.ts';
import { buildCollisionRings, ringArrays } from '../../tools/map-builder/collision.ts';
import type { Footprint } from '../../tools/map-builder/footprints.ts';
import { buildGrid } from '../../tools/map-builder/grid.ts';
import type { OsmElement, Tags } from '../../tools/map-builder/raw.ts';

/** An axis-aligned rectangle wound as an outer ring. */
export function box(minX: number, minZ: number, maxX: number, maxZ: number): Ring {
  return orientRing([
    [minX, minZ],
    [maxX, minZ],
    [maxX, maxZ],
    [minX, maxZ],
  ]);
}

export function footprint(ring: Ring, height = 3.2, id = 1, neutral = false): Footprint {
  const x = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
  const z = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
  return { ring, x, z, area: 0, id, height, neutral, color: null };
}

export function worldOf(footprints: Footprint[], water: Ring[][] = []) {
  const { rings, stats } = buildCollisionRings(footprints, water);
  const arrays = ringArrays(rings);
  const data: CollisionData = { ...arrays, grid: buildGrid(arrays) };
  return { data, rings, stats, query: createWorldQuery(data) };
}

const geometry = (points: readonly Point[]) =>
  points.map(([x, z]) => {
    const [lon, lat] = xzToLonLat(x, z);
    return { lat, lon };
  });

export function osmNode(id: number, [x, z]: Point, tags: Tags): OsmElement {
  const [lon, lat] = xzToLonLat(x, z);
  return { type: 'node', id, lat, lon, tags };
}

/** A way through metres; `nodes` are its OSM node ids, shared ids make junctions. */
export function osmWay(id: number, points: readonly Point[], tags: Tags, nodes?: number[]): OsmElement {
  return {
    type: 'way',
    id,
    nodes: nodes ?? points.map((_, i) => id * 1000 + i),
    geometry: geometry(points),
    tags,
  };
}

/** A footprint as data/raw stores it: a closed [lon, lat] ring. */
export function rawFootprint(ring: readonly Point[]): [number, number][] {
  return [...ring, ring[0]].map(([x, z]) => xzToLonLat(x, z));
}
