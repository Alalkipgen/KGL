/** The Map Report: what the Map Builder kept, changed and placed, with links to check it. */
import { inCore } from '../../src/geo/areas.ts';
import { xzToLonLat } from '../../src/geo/projection.ts';
import { pointInRing, type Ring } from '../../src/geo/rings.ts';
import { EDGE_WATER, ROAD_CLASSES, PROP } from '../../src/world/format.ts';
import type { Shift } from './align.ts';
import type { Footprint } from './footprints.ts';
import type { Chunk } from './mesh.ts';
import type { Prop } from './props.ts';
import type { Build } from './pipeline.ts';
import { COVERS_PER_SIDE } from './spawns.ts';
import type { RawManifest } from './raw.ts';
import { lengthByClass } from './roads.ts';
import { roofPlan } from './roofs.ts';

export const WORLD_PACK_BUDGET = 1_000_000;
export const RENDER_PACK_BUDGET = 4_000_000;
export const GROUND_RASTER_BUDGET = 1_500_000;
const TARGET = 3;

const n = (value: number, digits = 0) =>
  value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const table = (head: string[], rows: (string | number)[][]) =>
  [head, head.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');

/** A marker on openstreetmap.org at a point in metres. */
function osmPoint(x: number, z: number, label = 'map'): string {
  const [lon, lat] = xzToLonLat(x, z);
  const [a, b] = [lat.toFixed(6), lon.toFixed(6)];
  return `[${label}](https://www.openstreetmap.org/?mlat=${a}&mlon=${b}#map=19/${a}/${b})`;
}
const coordinates = (x: number, z: number) => {
  const [lon, lat] = xzToLonLat(x, z);
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
};
const osmObject = (ref: string) => `[${ref}](https://www.openstreetmap.org/${ref})`;

function shiftText({ x, z }: Shift): string {
  const parts = [
    z ? `${Math.abs(z)} m ${z < 0 ? 'North' : 'South'}` : '',
    x ? `${Math.abs(x)} m ${x > 0 ? 'East' : 'West'}` : '',
  ].filter(Boolean);
  return parts.join(', ') || 'none';
}

/** OpenStreetMap's own buildings against the footprints: a check that does not use roads. */
function referenceLines(build: Build): string[] {
  const matched = build.references.filter((r) => r.iou >= 0.3);
  return [
    `OpenStreetMap has ${build.references.length} building outlines here (red on the map); ${matched.length} overlap a footprint (IoU ≥ 0.3):`,
    table(
      ['OSM building', 'IoU', 'Footprint centre from OSM centre'],
      matched.map((r) => [
        osmObject(`way/${r.wayId}`),
        n(r.iou, 2),
        shiftText({ x: Math.round(r.east * 10) / 10, z: Math.round(r.south * 10) / 10 }),
      ]),
    ),
  ];
}

function alignmentSection(build: Build): string[] {
  const { alignment } = build;
  const share = (inside: number) => `${n(inside, 1)} m (${n((inside / alignment.roadLength) * 100, 2)} %)`;
  const applied = alignment.applied.x !== 0 || alignment.applied.z !== 0;
  const verdict = (alignment.after / alignment.roadLength) * 100 <= TARGET ? 'PASS' : 'FAIL';
  return [
    '### Alignment Check',
    `**${verdict}:** ${share(alignment.after)} of ${n(alignment.roadLength / 1000, 1)} km of road runs inside footprints (target ≤ ${TARGET} %).`,
    `- No shift: ${share(alignment.before)}`,
    `- Best shift in ±10 m: **${shiftText(alignment.best.shift)}** → ${share(alignment.best.inside)}`,
    applied
      ? `- **Applied** ${shiftText(alignment.applied)} to every footprint.`
      : '- Not applied: a shift must at least halve the road inside footprints.',
    '',
    table(
      ['Quarter (road samples, 1 m)', 'Inside, no shift', 'Best shift', 'Inside at best'],
      alignment.quarters.map((q) => [
        `${q.name} (${n(q.samples)})`,
        `${q.before} m`,
        shiftText(q.shift),
        `${q.best} m`,
      ]),
    ),
    '',
    ...referenceLines(build),
    '',
    'Longest road stretches still inside a footprint (check these on the map):',
    table(
      ['Length', 'Road', 'Where'],
      alignment.stretches.map((s) => [
        `${n(s.length, 1)} m`,
        osmObject(`way/${s.wayId}`),
        osmPoint(s.x, s.z),
      ]),
    ),
  ];
}

function collisionSection(build: Build): string[] {
  const { collision, water, rings, world, graph } = build;
  const lengths = lengthByClass(graph);
  const blocked = graph.edges.filter((edge) => edge.blocked);
  const waterEdges = world.edgeKind.filter((kind) => kind === EDGE_WATER).length;
  return [
    '### Collision Rings',
    `- ${n(rings.length)} rings (${n(collision.buildingRings)} building, ${n(collision.waterRings)} water, 1 bounds), ${n(world.vertices.length / 2)} edges (${n(waterEdges)} water)`,
    `- Gaps under 0.8 m closed: ${n(collision.buildingBridges)} between buildings, ${n(collision.waterBridges)} at water`,
    `- Water in the Tamu Core: ${n(water.squareMetres)} m² (waterway lines: ${water.lines}, water areas: ${water.areas}); road ways on a cut corridor across it: ${water.crossings}`,
    ...water.outside.map((w) => `- Outside the Tamu Core: ${w.name}, ${n(w.distance)} m from the edge`),
    `- Edges without a source wall: ${collision.unmatchedEdges}; unions that failed: ${collision.failedUnions}`,
    '',
    '### Road Graph',
    `- ${n(graph.nodes.length)} nodes, ${n(graph.edges.length)} edges: ${ROAD_CLASSES.map((c) => `${c} ${n(lengths[c] / 1000, 1)} km`).join(', ')}`,
    `- Blocked (under 0.6 m clearance somewhere): ${blocked.length} edges, ${n(blocked.reduce((sum, e) => sum + e.length, 0))} m`,
    `- Largest walkable region: ${n(build.walkable.share * 100, 2)} % of free ground (${n(build.walkable.regions)} regions in all)`,
  ];
}

function spawnSection(build: Build): string[] {
  const rows = Array.from({ length: COVERS_PER_SIDE }, (_, row) => [
    ['North', '', '', 'South'][row] ?? '',
    ...build.spawnsPerSquare.slice(row * COVERS_PER_SIDE, (row + 1) * COVERS_PER_SIDE),
  ]);
  return [
    '### Spawn Points',
    `${n(build.world.spawns.length)} in all, about 40 m apart. Per 500 m square (a 0 means the square has no road):`,
    '',
    table(['', 'West', '', '', 'East'], rows),
  ];
}

const pointsInside = (footprints: readonly Footprint[], ring: Ring) =>
  footprints.filter((f) => pointInRing(f.x, f.z, ring));

interface PackEntry {
  bytes: number;
  sha256: string;
}

export interface RenderOutput {
  chunks: readonly Chunk[];
  props: readonly Prop[];
  renderPack: PackEntry;
  groundRaster: PackEntry;
}

function renderSection(build: Build, { chunks, props, renderPack, groundRaster }: RenderOutput): string[] {
  const kinds = Object.entries(PROP).map(
    ([name, kind]) => `${n(props.filter((prop) => prop.kind === kind).length)} ${name}`,
  );
  const parts = chunks.flatMap((chunk) => chunk.parts);
  const triangles = parts.reduce((sum, part) => sum + part.indices.length / 3, 0);
  const largest = Math.max(...parts.map((part) => part.vertices));
  const roofs = new Map<string, number>();
  for (const footprint of build.footprints) {
    const { shape } = roofPlan(footprint);
    roofs.set(shape, (roofs.get(shape) ?? 0) + 1);
  }
  return [
    '### Render Pack and Ground Raster',
    `- \`render-pack.glb\`: ${n(renderPack.bytes)} bytes of ${n(RENDER_PACK_BUDGET)}; ${chunks.length} chunks, ${n(triangles)} triangles, at most ${n(largest)} vertices in one primitive`,
    `- Roofs: ${[...roofs].map(([shape, count]) => `${n(count)} ${shape}`).join(', ')}`,
    `- Props: ${n(props.length)} (${kinds.join(', ')}); ${n(props.filter((prop) => prop.wire?.length).length)} wire spans`,
    `- \`ground.webp\`: ${n(groundRaster.bytes)} bytes of ${n(GROUND_RASTER_BUDGET)}`,
  ];
}

/** Named places the owner may want as Landmark Overrides, with the building under each. */
function landmarkSection(build: Build): string[] {
  const candidates = build.places
    .filter((place) => !place.neutral && !['place', 'other'].includes(place.kind))
    .map((place) => {
      const inside = place.ring
        ? pointsInside(build.footprints, place.ring)
        : build.footprints.filter((f) => pointInRing(place.x, place.z, f.ring));
      const largest = [...inside].sort((a, b) => b.area - a.area)[0];
      if (!largest) return null;
      return [
        place.name || `(unnamed ${place.kind})`,
        place.ring ? `${inside.length} buildings, largest ${n(largest.area)} m²` : `${n(largest.area)} m²`,
        coordinates(largest.x, largest.z),
        osmObject(place.ref),
      ];
    })
    .filter((row) => row !== null);
  const big = [...build.footprints]
    .sort((a: Footprint, b: Footprint) => b.area - a.area)
    .slice(0, 12)
    .map((f) => [
      `${n(f.area)} m²`,
      coordinates(f.x, f.z),
      f.neutral ? 'Neutral Site' : '',
      osmPoint(f.x, f.z),
    ]);
  return [
    '### Landmark Overrides',
    build.landmarks.length
      ? table(
          ['Name', 'Buildings', 'Height'],
          build.landmarks.map((l) => {
            const [low, high] = l.heights.map((height) => n(height, 1));
            return [l.name, l.ids.length, low === high ? `${low} m` : `${low}–${high} m`];
          }),
        )
      : 'None yet. Each one in `data/landmarks.json` names one building or one outline.',
    '',
    'Named places with a building (candidates):',
    table(['Name', 'Building', 'lat, lon to use', 'OSM'], candidates),
    '',
    'Largest buildings (look for monasteries, churches or mosques that OpenStreetMap misses):',
    table(['Area', 'lat, lon', 'Neutral', 'Where'], big),
  ];
}

export function mapReport(
  build: Build,
  manifest: RawManifest,
  pack: PackEntry,
  unplaced: readonly string[] = [],
  render?: RenderOutput,
): string {
  const stats = build.footprintStats;
  const storeys = [1, 2, 3].map((s) => build.footprints.filter((f) => Math.floor(f.height / 3) === s).length);
  const neutralBuildings = build.footprints.filter((f) => f.neutral).length;
  const core = build.places.filter((place) => inCore(place.x, place.z));
  return [
    '## Map Report',
    `OpenStreetMap ${manifest.sources.osm.timestamp.slice(0, 10)} and Microsoft footprints ${manifest.sources.footprints.uploaded} (fetched ${manifest.fetchedAt}).`,
    '',
    ...alignmentSection(build),
    '',
    '### Footprints',
    `- ${n(stats.source)} in the Tamu City Box, ${n(stats.inCore)} in the Tamu Core, **${n(build.footprints.length)} kept**`,
    `- Points removed: ${n(stats.removedVertices)}; too small: ${stats.tooSmall}; repaired: ${stats.repaired}; dropped: ${stats.dropped.length}; duplicates (IoU > 0.3): ${stats.deduped}`,
    ...stats.dropped
      .slice(0, 10)
      .map((d) => `  - dropped at ${osmPoint(d.x, d.z, coordinates(d.x, d.z))}: ${d.reason}`),
    `- Storeys by area and id: ${n(storeys[0])} one, ${n(storeys[1])} two, ${n(storeys[2])} three`,
    '',
    ...collisionSection(build),
    '',
    ...spawnSection(build),
    '',
    '### Neutral Sites',
    `${build.neutral.length} religious places in the Tamu Core, ${neutralBuildings} buildings flagged; no Spawn Point within 25 m.`,
    ...(unplaced.length
      ? [
          `**Not protected yet**, because nothing says where they are (pick them in \`pick.html\`): ${unplaced.join(', ')}.`,
        ]
      : []),
    table(
      ['Place', 'Why', 'Buildings', 'Where'],
      build.neutral.map(({ place, buildings }) => [
        `${place.name || '(unnamed)'} ${place.source ? `(${place.source})` : osmObject(place.ref)}`,
        place.neutral!,
        buildings.length,
        osmPoint(place.x, place.z),
      ]),
    ),
    '',
    ...landmarkSection(build),
    '',
    '### World Pack',
    `\`world-pack.bin\`: ${n(pack.bytes)} bytes of ${n(WORLD_PACK_BUDGET)} (${core.length} POIs). SHA-256 \`${pack.sha256}\``,
    '',
    ...(render ? [...renderSection(build, render), ''] : []),
    `Compare with openstreetmap.org: ${osmPoint(0, 0, 'Tamu Core centre')}, ${osmPoint(-1000, -1000, 'north-west corner')}, ${osmPoint(1000, 1000, 'south-east corner')}.`,
    '',
  ].join('\n');
}
