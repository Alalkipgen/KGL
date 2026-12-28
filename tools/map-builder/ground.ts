/** The Ground Raster: ground, yards, water and roads of the Tamu Core as one 2048² image. */
import sharp from 'sharp';
import { CORE_HALF } from '../../src/geo/areas.ts';
import type { Point } from '../../src/geo/projection.ts';
import { ROAD_CLASSES, ROAD_WIDTHS } from '../../src/world/format.ts';
import type { Footprint } from './footprints.ts';
import { fnv1a } from './hash.ts';
import { RASTER } from './palette.ts';
import type { RoadWay } from './roads.ts';
import type { Water } from './water.ts';

export const RASTER_SIZE = 2048;
const SCALE = RASTER_SIZE / (CORE_HALF * 2);
/** Soft patches, so the ground shows movement and distance. */
const PATCHES = 6000;
/** Metres of packed earth around buildings. */
const YARD = 1.5;

/** North is up: x grows to the right and z downwards, one pixel per 2,000 ÷ 2,048 m. */
export function groundSvg(build: {
  footprints: readonly Footprint[];
  ways: readonly RoadWay[];
  water: Pick<Water, 'area'>;
}): string {
  const px = ([x, z]: Point) =>
    `${((x + CORE_HALF) * SCALE).toFixed(1)},${((z + CORE_HALF) * SCALE).toFixed(1)}`;
  const closed = (ring: readonly Point[]) => `M${ring.map(px).join('L')}Z`;
  const parts = [`<rect width="${RASTER_SIZE}" height="${RASTER_SIZE}" fill="${RASTER.ground}"/>`];
  for (let i = 0; i < PATCHES; i++) {
    const hash = fnv1a(`ground patch ${i}`);
    parts.push(
      `<circle cx="${fnv1a(`x ${i}`) % RASTER_SIZE}" cy="${fnv1a(`y ${i}`) % RASTER_SIZE}" r="${3 + (hash % 10)}" fill="${RASTER.patches[(hash >>> 8) % 2]}" fill-opacity="0.45"/>`,
    );
  }
  parts.push(
    `<path d="${build.footprints.map((f) => closed(f.ring)).join('')}" fill="${RASTER.yard}" stroke="${RASTER.yard}" stroke-width="${YARD * 2 * SCALE}" stroke-linejoin="round" opacity="0.6"/>`,
    `<path d="${build.water.area.map((polygon) => polygon.map(closed).join('')).join('')}" fill="${RASTER.water}" fill-rule="evenodd"/>`,
  );
  // Narrow roads first, so wider roads stay whole at junctions.
  for (const roadClass of [...ROAD_CLASSES].reverse()) {
    const lines = build.ways
      .filter((way) => way.roadClass === roadClass)
      .map((way) => `M${way.points.map(px).join('L')}`)
      .join('');
    parts.push(
      `<path d="${lines}" fill="none" stroke="${RASTER.roads[roadClass]}" stroke-width="${ROAD_WIDTHS[roadClass] * SCALE}" stroke-linecap="round" stroke-linejoin="round"/>`,
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${RASTER_SIZE}" height="${RASTER_SIZE}">${parts.join('')}</svg>`;
}

export async function groundRaster(build: Parameters<typeof groundSvg>[0]): Promise<Uint8Array> {
  return sharp(Buffer.from(groundSvg(build)))
    .removeAlpha()
    .webp({ quality: 80 })
    .toBuffer();
}
