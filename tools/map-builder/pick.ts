/**
 * A phone page (map-report/pick.html) for saying which building is which: choose a name, tap the building,
 * copy the list. The owner sends it back; it becomes entries in data/neutral-sites.json or data/landmarks.json.
 */
import { readFileSync } from 'node:fs';
import earcut from 'earcut';
import { pointInRing, ringCentroid, type Ring } from '../../src/geo/rings.ts';
import { xzToLonLat, type Point } from '../../src/geo/projection.ts';
import { ROAD_CLASSES, ROAD_WIDTHS } from '../../src/world/format.ts';
import type { Build } from './pipeline.ts';

/** Schools the owner may also want to point at, so that their height can be set. */
const SCHOOLS = ['အထက (၁)', 'အထက (၂)', 'အမက (၁)'];

/** A point surely inside the footprint: its centre, or the middle of its largest triangle. */
function insidePoint(ring: Ring): Point {
  const centre = ringCentroid(ring);
  if (pointInRing(centre[0], centre[1], ring)) return centre;
  const flat = ring.flat();
  const corners = earcut(flat).map((i): Point => [flat[i * 2], flat[i * 2 + 1]]);
  let best = centre;
  let bestArea = 0;
  for (let i = 0; i < corners.length; i += 3) {
    const [[ax, az], [bx, bz], [cx, cz]] = corners.slice(i, i + 3);
    const area = Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az));
    if (area > bestArea) [best, bestArea] = [[(ax + bx + cx) / 3, (az + bz + cz) / 3], area];
  }
  return best;
}

export function pickPage(build: Build, unplaced: readonly string[]): string {
  const round = (value: number) => Math.round(value * 10) / 10;
  const flat = (ring: readonly Point[]) => ring.flat().map(round);
  const labels = new Map<string, [number, number]>();
  for (const { name, x, z } of [...build.places, ...build.landmarks]) {
    if (name && !labels.has(name)) labels.set(name, [round(x), round(z)]);
  }
  const data = {
    buildings: build.footprints.map((footprint) => {
      const [x, z] = insidePoint(footprint.ring);
      const [lon, lat] = xzToLonLat(x, z);
      return {
        ring: flat(footprint.ring),
        neutral: footprint.neutral,
        at: [round(x), round(z)],
        lat: +lat.toFixed(6),
        lon: +lon.toFixed(6),
      };
    }),
    roads: build.graph.edges.map(({ a, b, roadClass }) => [
      ...flat([
        [build.graph.nodes[a].x, build.graph.nodes[a].z],
        [build.graph.nodes[b].x, build.graph.nodes[b].z],
      ]),
      ROAD_WIDTHS[roadClass],
      ROAD_CLASSES.indexOf(roadClass) < 3 ? 1 : 0,
    ]),
    water: build.water.area.flatMap((polygon) => polygon.map(flat)),
    outlines: build.places.flatMap((place) => (place.ring ? [flat(place.ring)] : [])),
    labels: [...labels].map(([name, [x, z]]) => [name, x, z]),
    names: [...unplaced, ...SCHOOLS],
  };
  const template = readFileSync(new URL('./pick.template.html', import.meta.url), 'utf8');
  return template.replace('__DATA__', () => JSON.stringify(data).replace(/</g, '\\u003c'));
}
