/** The top-down PNG of the Map Report: North up, drawn with the same projection as the packs. */
import sharp from 'sharp';
import { CHUNK_SIZE, CORE_HALF } from '../../src/geo/areas.ts';
import type { Point } from '../../src/geo/projection.ts';
import {
  EDGE_BUILDING,
  EDGE_WATER,
  ROAD_CLASSES,
  ROAD_WIDTHS,
  type RoadClass,
} from '../../src/world/format.ts';
import type { Build } from './pipeline.ts';
import { NEUTRAL_CLEARANCE } from './places.ts';

const ROAD_COLOURS: Record<RoadClass, string> = {
  primary: '#3d3d42',
  secondary: '#6b6b70',
  tertiary: '#85858a',
  residential: '#c27a55',
  service: '#cf9a72',
  path: '#b79a63',
};

export interface View {
  /** Centre in metres and the side of the square shown. */
  x: number;
  z: number;
  side: number;
  /** Pixels per metre. */
  scale: number;
}

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Labels stick to Latin text: build machines may have no Myanmar font. */
const latin = (text: string) => /^[\u0020-\u024f]+$/.test(text);

export function mapSvg(build: Build, view: View, title: string): string {
  const { scale } = view;
  const size = view.side * scale;
  const margin = 24;
  const legend = 170;
  const left = view.x - view.side / 2;
  const top = view.z - view.side / 2;
  const px = ([x, z]: Point) => `${((x - left) * scale).toFixed(1)},${((z - top) * scale).toFixed(1)}`;
  const path = (points: readonly Point[]) => `M${points.map(px).join('L')}Z`;
  const visible = (x: number, z: number) =>
    Math.abs(x - view.x) < view.side / 2 && Math.abs(z - view.z) < view.side / 2;
  const text = (x: number, z: number, label: string, fill: string, font = 15) => {
    const [at, to] = px([x, z]).split(',');
    return `<text x="${at}" y="${to}" font-size="${font}" fill="${fill}" text-anchor="middle" stroke="#fff" stroke-width="3" paint-order="stroke">${escape(label)}</text>`;
  };

  const parts: string[] = [];
  parts.push(
    `<rect x="0" y="0" width="${size}" height="${size}" fill="#ebe6d6"/>`,
    `<path d="${build.water.area.map((polygon) => polygon.map((ring) => path(ring)).join('')).join('')}" fill="#7fb0d9" fill-rule="evenodd"/>`,
  );
  for (const place of build.places) {
    if (place.ring) {
      const colour = place.neutral ? '#7b3fa0' : '#d9822b';
      parts.push(
        `<path d="${path(place.ring)}" fill="${colour}" fill-opacity="0.12" stroke="${colour}" stroke-width="2" stroke-dasharray="6 4"/>`,
      );
    }
  }

  const { graph } = build;
  for (const roadClass of [...ROAD_CLASSES].reverse()) {
    const lines = graph.edges
      .filter((edge) => edge.roadClass === roadClass)
      .map(
        ({ a, b }) =>
          `M${px([graph.nodes[a].x, graph.nodes[a].z])}L${px([graph.nodes[b].x, graph.nodes[b].z])}`,
      )
      .join('');
    parts.push(
      `<path d="${lines}" fill="none" stroke="${ROAD_COLOURS[roadClass]}" stroke-width="${ROAD_WIDTHS[roadClass] * scale}" stroke-linecap="round" stroke-opacity="0.85"/>`,
    );
  }

  // What is solid: the Collision Rings, then the flagged and named buildings on top.
  const stroke = Math.max(0.7, scale * 0.3);
  for (const [kind, fill, line] of [
    [EDGE_BUILDING, '#9b9894', '#3b2f2f'],
    [EDGE_WATER, 'none', '#3a6f99'],
  ] as const) {
    const d = build.rings
      .filter((ring) => ring.edges[0].kind === kind)
      .map((ring) => path(ring.points))
      .join('');
    if (d) parts.push(`<path d="${d}" fill="${fill}" stroke="${line}" stroke-width="${stroke}"/>`);
  }
  const neutral = new Set(build.footprints.filter((f) => f.neutral).map((f) => f.id));
  const named = new Set(build.landmarks.flatMap((l) => l.ids));
  for (const [ids, fill] of [
    [named, '#2f6fd0'],
    [neutral, '#8e4fb5'],
  ] as const) {
    const d = build.footprints
      .filter((f) => ids.has(f.id))
      .map((f) => path(f.ring))
      .join('');
    if (d) parts.push(`<path d="${d}" fill="${fill}"/>`);
  }
  if (build.references.length) {
    const d = build.references.map((r) => path(r.ring)).join('');
    parts.push(`<path d="${d}" fill="none" stroke="#d0021b" stroke-width="${Math.max(1.5, scale * 0.7)}"/>`);
  }

  const blocked = graph.edges
    .filter((edge) => edge.blocked)
    .map(
      ({ a, b }) =>
        `M${px([graph.nodes[a].x, graph.nodes[a].z])}L${px([graph.nodes[b].x, graph.nodes[b].z])}`,
    )
    .join('');
  parts.push(
    `<path d="${blocked}" fill="none" stroke="#e01b1b" stroke-width="${Math.max(2, scale)}" stroke-dasharray="5 3"/>`,
  );

  for (const spawn of build.world.spawns) {
    if (!visible(spawn.x, spawn.z)) continue;
    const reach = Math.max(6, 2 * scale) / scale;
    const forward: Point = [-Math.sin(spawn.heading), -Math.cos(spawn.heading)];
    const side: Point = [-forward[1] * 0.55, forward[0] * 0.55];
    const corner = (along: number, across: number): Point => [
      spawn.x + (forward[0] * along + side[0] * across) * reach,
      spawn.z + (forward[1] * along + side[1] * across) * reach,
    ];
    parts.push(
      `<path d="${path([corner(1, 0), corner(-0.6, 1), corner(-0.6, -1)])}" fill="#138a36" stroke="#fff" stroke-width="0.8"/>`,
    );
  }

  for (let v = -CORE_HALF + CHUNK_SIZE; v < CORE_HALF; v += CHUNK_SIZE) {
    for (const [from, to] of [
      [
        [v, -CORE_HALF],
        [v, CORE_HALF],
      ],
      [
        [-CORE_HALF, v],
        [CORE_HALF, v],
      ],
    ] as [Point, Point][]) {
      parts.push(
        `<path d="M${px(from)}L${px(to)}" stroke="#555" stroke-width="1" stroke-dasharray="12 8" stroke-opacity="0.6"/>`,
      );
    }
  }
  const core: Point[] = [
    [-CORE_HALF, -CORE_HALF],
    [CORE_HALF, -CORE_HALF],
    [CORE_HALF, CORE_HALF],
    [-CORE_HALF, CORE_HALF],
  ];
  parts.push(`<path d="${path(core)}" fill="none" stroke="#000" stroke-width="3"/>`);

  for (const place of build.places) {
    if (!visible(place.x, place.z)) continue;
    const colour = place.neutral ? '#5b1f80' : '#1d1d1d';
    const [cx, cy] = px([place.x, place.z]).split(',');
    if (place.neutral) {
      // No Spawn Point inside this circle.
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="${NEUTRAL_CLEARANCE * scale}" fill="none" stroke="#7b3fa0" stroke-width="2" stroke-dasharray="6 4"/>`,
      );
    }
    parts.push(`<circle cx="${cx}" cy="${cy}" r="4" fill="${colour}" stroke="#fff"/>`);
    const label = place.name || (place.neutral ? 'Religious site' : '');
    if (label && latin(label)) parts.push(text(place.x, place.z - 8 / scale, label, colour));
  }
  const placeNames = new Set(build.places.map((place) => place.name));
  for (const landmark of build.landmarks) {
    if (visible(landmark.x, landmark.z) && latin(landmark.name) && !placeNames.has(landmark.name)) {
      parts.push(text(landmark.x, landmark.z, landmark.name, '#0b3f8f', 17));
    }
  }

  const bar = view.side > 1000 ? 200 : 50;
  const keys: [string, string][] = [
    ['#9b9894', 'Building'],
    ['#8e4fb5', 'Neutral Site'],
    ['#2f6fd0', 'Landmark Override'],
    ['#7fb0d9', 'Water'],
    ['#c27a55', 'Residential road'],
    ['#3d3d42', 'Main road'],
    ['#b79a63', 'Path'],
    ['#e01b1b', 'Blocked road edge'],
    ['#138a36', 'Spawn Point'],
    ['#d9822b', 'OSM area'],
    ['#d0021b', 'OSM building (outline)'],
  ];
  const width = size + margin * 2;
  const column = width / 4;
  const footer = keys
    .map(([colour, label], i) => {
      const x = margin + (i % 4) * column;
      const y = size + margin + 58 + Math.floor(i / 4) * 30;
      return `<rect x="${x}" y="${y - 15}" width="18" height="18" fill="${colour}"/><text x="${x + 26}" y="${y}" font-size="19">${label}</text>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${size + margin * 2 + legend}" font-family="DejaVu Sans, Arial, sans-serif">
<rect width="100%" height="100%" fill="#fff"/>
<svg x="${margin}" y="${margin}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${parts.join('')}</svg>
<path d="M${margin},${size + margin + 16}h${bar * scale}m0,-7v14m-${bar * scale},-14v14" stroke="#000" stroke-width="3" fill="none"/>
<text x="${margin + bar * scale + 10}" y="${size + margin + 23}" font-size="20">${bar} m</text>
<text x="${width / 2}" y="${size + margin + 23}" font-size="20" text-anchor="middle">${escape(title)}</text>
<text x="${width - margin}" y="${size + margin + 23}" font-size="22" text-anchor="end">North ↑</text>
${footer}
</svg>`;
}

export async function drawMap(build: Build, view: View, title: string, file: string): Promise<void> {
  await sharp(Buffer.from(mapSvg(build, view, title)))
    .png({ compressionLevel: 9, palette: true })
    .toFile(file);
}
