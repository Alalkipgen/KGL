/** The Ground Raster: ground, yards, water and roads of the Tamu Core as one 2048² image. */
import sharp from 'sharp';
import { CORE_HALF } from '../../src/geo/areas.ts';
import type { Point } from '../../src/geo/projection.ts';
import { orientRing } from '../../src/geo/rings.ts';
import { PROP, ROAD_CLASSES, ROAD_WIDTHS, type RoadClass } from '../../src/world/format.ts';
import type { Footprint } from './footprints.ts';
import { fnv1a } from './hash.ts';
import { RASTER } from './palette.ts';
import type { RoadWay } from './roads.ts';
import type { Prop } from './props.ts';
import type { Water } from './water.ts';

export const RASTER_SIZE = 2048;
const SCALE = RASTER_SIZE / (CORE_HALF * 2);
/** Soft patches, so the ground shows movement and distance. */
const PATCHES = 6000;
/** Metres of packed earth around buildings. */
const YARD = 1.5;
/** The sun stands in the south-east, so shadows fall to the north-west. */
const SHADOW = { x: -Math.SQRT1_2, z: -Math.SQRT1_2 };
/** Metres of shadow per metre of height. */
const SHADOW_LENGTH = 0.55;
/** Crown radius and height in metres at scale 1, by PROP code; poles cast none worth drawing. */
const CROWN: Partial<Record<number, [number, number]>> = {
  [PROP.tree]: [2.4, 4.2],
  [PROP.banana]: [1.4, 2.4],
  [PROP.bamboo]: [1.7, 4.5],
  [PROP.palm]: [1.3, 7],
  [PROP.shade]: [4.2, 6],
  [PROP.bike]: [0.6, 0.9],
  [PROP.tuktuk]: [1.2, 1.6],
  [PROP.truck]: [2, 2.2],
  [PROP.cow]: [0.8, 1.2],
  [PROP.stall]: [1.2, 2.1],
  [PROP.tower]: [2, 11],
};
/** Grass beside a road, and the bare earth between it and the asphalt, in metres each side. */
const VERGE = 3;
const SHOULDER = 1;

/** North is up: x grows to the right and z downwards, one pixel per 2,000 ÷ 2,048 m. */
export function groundSvg(build: {
  footprints: readonly Footprint[];
  ways: readonly RoadWay[];
  water: Pick<Water, 'area'>;
  props?: readonly Prop[];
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
  const lines = new Map(
    ROAD_CLASSES.map((roadClass) => [
      roadClass,
      build.ways
        .filter((way) => way.roadClass === roadClass)
        .map((way) => `M${way.points.map(px).join('L')}`)
        .join(''),
    ]),
  );
  const stroke = (roadClass: RoadClass, colour: string, extra: number, opacity = 1) =>
    `<path d="${lines.get(roadClass)}" fill="none" stroke="${colour}" stroke-opacity="${opacity}" stroke-width="${(ROAD_WIDTHS[roadClass] + extra * 2) * SCALE}" stroke-linecap="round" stroke-linejoin="round"/>`;
  // Every verge and shoulder lies under every road, and narrow roads under wide ones.
  const narrowFirst = [...ROAD_CLASSES].reverse();
  for (const roadClass of narrowFirst) parts.push(stroke(roadClass, RASTER.verge, VERGE, 0.55));
  for (const roadClass of narrowFirst) parts.push(stroke(roadClass, RASTER.shoulder, SHOULDER, 0.85));
  for (const roadClass of narrowFirst) parts.push(stroke(roadClass, RASTER.roads[roadClass], 0));
  parts.push(`<g fill="${RASTER.shadow}" opacity="0.32">${shadows(build, px, closed)}</g>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${RASTER_SIZE}" height="${RASTER_SIZE}">${parts.join('')}</svg>`;
}

/**
 * Baked shadows of buildings and plants. Each building is one path whose parts all wind the same way, so
 * overlaps stay as dark as one.
 */
function shadows(
  { footprints, props = [] }: { footprints: readonly Footprint[]; props?: readonly Prop[] },
  px: (point: Point) => string,
  closed: (ring: readonly Point[]) => string,
): string {
  const cast = footprints.map(({ ring, height }) => {
    const move = ([x, z]: Point): Point => [
      x + SHADOW.x * height * SHADOW_LENGTH,
      z + SHADOW.z * height * SHADOW_LENGTH,
    ];
    const sides = ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length];
      return closed(orientRing([a, b, move(b), move(a)]));
    });
    return `<path d="${closed(orientRing(ring.map(move)))}${sides.join('')}"/>`;
  });
  const leaves = props.map(({ x, z, kind, scale }) => {
    const crown = CROWN[kind];
    if (!crown) return '';
    const [radius, height] = crown;
    const reach = height * scale * SHADOW_LENGTH;
    const [cx, cy] = px([x + SHADOW.x * reach, z + SHADOW.z * reach]).split(',');
    return `<circle cx="${cx}" cy="${cy}" r="${(radius * scale * SCALE).toFixed(1)}"/>`;
  });
  return cast.join('') + leaves.join('');
}

export async function groundRaster(build: Parameters<typeof groundSvg>[0]): Promise<Uint8Array> {
  return sharp(Buffer.from(groundSvg(build)))
    .removeAlpha()
    .webp({ quality: 80 })
    .toBuffer();
}
