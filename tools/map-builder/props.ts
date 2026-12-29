/**
 * Props of the Tamu Core: trees, bananas, bamboo and palms on a jittered grid, thicker in yards and in
 * groves, big shade trees and utility poles with their wires along the streets. The Render Pack draws
 * them; the World Pack keeps their trunks, which block the player, shots and sight.
 */
import { CORE_HALF } from '../../src/geo/areas.ts';
import type { Point } from '../../src/geo/projection.ts';
import { pointInRing } from '../../src/geo/rings.ts';
import { distanceToSegment } from '../../src/geo/segments.ts';
import { FIRST_STREET_THING, PROP, ROAD_WIDTHS, type RoadClass } from '../../src/world/format.ts';
import type { Footprint } from './footprints.ts';
import { fnv1a } from './hash.ts';
import { distanceToRing, type Place } from './places.ts';
import type { RoadWay } from './roads.ts';
import { solidCircles } from './solids.ts';
import { boxOf, createSpatialHash } from './shapes.ts';
import type { Water } from './water.ts';

export interface Prop {
  x: number;
  z: number;
  /** A PROP code. */
  kind: number;
  scale: number;
  /** 0–255, varies colour and rotation. */
  tint: number;
  /** A pole's wire to the next pole: its length in metres and direction in radians. */
  wire?: { length: number; angle: number };
  /** A Street Thing's front, radians from +x towards +z, and its paint or width × 4. */
  heading?: number;
  variant?: number;
}

/** At most one plant per cell. */
const CELL = 12;
/** Metres over which groves thicken and thin out. */
const GROVE = 80;
/** A cell this close to a building is a yard. */
const YARD = 12;
const ROAD_MARGIN = 1.5;
const SPAWN_CLEARANCE = 3;
const MARKET_CLEARANCE = 2;
/** No plant or pole stands this close to a Landmark Feature. */
const FEATURE_CLEARANCE = 15;
/** Metres a trunk keeps from walls at scale 1, by PROP code, so leaves do not poke through. */
export const PLANT_CLEARANCE = [1.5, 1.8, 2, 1.2, 2.6, 0.6];
/** Trunk or post radius and height in metres at scale 1, by PROP code, as the game's templates draw them. */
const TRUNK: readonly (readonly [number, number])[] = [
  [0.22, 3],
  [0.14, 1.8],
  // A bamboo clump's stems stand in a ring.
  [0.4, 3.5],
  [0.24, 6.4],
  [0.34, 3.8],
  [0.15, 8],
];
/** Roads with shade trees and poles beside them. */
const STREETS: readonly RoadClass[] = ['primary', 'secondary', 'tertiary', 'residential'];
/** Metres between shade tree places along each side of a street, and the share that have one. */
const TREE_STEP = 11;
const TREE_CHANCE = 0.4;
/** Metres between shade trees. */
const TREE_SPACING = 5;
const POLE_STEP = 32;
const MAX_WIRE = 45;

type Mix = readonly (readonly [number, number])[];
const YARD_MIX: Mix = [
  [PROP.tree, 45],
  [PROP.banana, 35],
  [PROP.palm, 12],
  [PROP.bamboo, 8],
];
const WILD_MIX: Mix = [
  [PROP.tree, 60],
  [PROP.bamboo, 25],
  [PROP.palm, 12],
  [PROP.banana, 3],
];

/** A value from 0 to 1 that depends only on the key; FNV-1a alone keeps neighbouring keys close. */
function unit(key: string): number {
  let hash = fnv1a(key);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return ((hash ^ (hash >>> 16)) >>> 0) / 2 ** 32;
}

/** Smooth value noise, one lattice point every GROVE metres. */
function grove(x: number, z: number): number {
  const [i, j] = [Math.floor(x / GROVE), Math.floor(z / GROVE)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const [u, v] = [smooth(x / GROVE - i), smooth(z / GROVE - j)];
  const at = (a: number, b: number) => unit(`grove ${a},${b}`);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return mix(mix(at(i, j), at(i + 1, j), u), mix(at(i, j + 1), at(i + 1, j + 1), u), v);
}

function pick(mix: Mix, value: number): number {
  let share = value * 100;
  for (const [kind, percent] of mix) {
    share -= percent;
    if (share < 0) return kind;
  }
  return mix[0][0];
}

export interface PropInput {
  footprints: readonly Footprint[];
  ways: readonly RoadWay[];
  water: Pick<Water, 'area'>;
  places: readonly Place[];
  spawns: readonly { x: number; z: number }[];
  /** Places of the Landmark Features, kept clear so nothing stands in front of them. */
  features?: readonly Point[];
}

/** x, z, radius and height of each prop's trunk, for the World Pack. */
export function trunksOf(props: readonly Prop[]): Float32Array {
  return Float32Array.from(
    props.flatMap((prop) => {
      const { x, z, kind, scale } = prop;
      if (kind >= FIRST_STREET_THING) return solidCircles(prop).flat();
      return [x, z, TRUNK[kind][0] * scale, TRUNK[kind][1] * scale];
    }),
  );
}

/** Points `step` metres apart along a line, each with the unit direction of the line there. */
export function along(points: readonly Point[], step: number): { at: Point; way: Point }[] {
  const found: { at: Point; way: Point }[] = [];
  let next = step / 2;
  for (let i = 0; i + 1 < points.length; i++) {
    const [[ax, az], [bx, bz]] = [points[i], points[i + 1]];
    const length = Math.hypot(bx - ax, bz - az);
    if (!length) continue;
    const way: Point = [(bx - ax) / length, (bz - az) / length];
    for (; next <= length; next += step) found.push({ at: [ax + way[0] * next, az + way[1] * next], way });
    next -= length;
  }
  return found;
}

/**
 * Props in a fixed order: none inside a building, on a road, in water, in the market or on a Spawn Point.
 */
export function placeProps({ footprints, ways, water, places, spawns, features = [] }: PropInput): Prop[] {
  const buildings = createSpatialHash<Footprint>(32);
  for (const footprint of footprints) buildings.insert(boxOf(footprint.ring), footprint);
  const roads = createSpatialHash<{ a: Point; b: Point; half: number }>(32);
  for (const way of ways) {
    const half = ROAD_WIDTHS[way.roadClass] / 2;
    for (let i = 0; i + 1 < way.points.length; i++) {
      const [a, b] = [way.points[i], way.points[i + 1]];
      roads.insert(boxOf([a, b], half + ROAD_MARGIN), { a, b, half });
    }
  }
  const waiting = createSpatialHash<{ x: number; z: number }>(32);
  for (const spawn of spawns) waiting.insert(boxOf([[spawn.x, spawn.z]], SPAWN_CLEARANCE), spawn);
  const markets = places.flatMap((place) => (place.kind === 'market' && place.ring ? [place.ring] : []));

  /** Metres to the nearest building within `reach`, or Infinity. */
  const wallWithin = (x: number, z: number, reach: number): number => {
    let wall = Infinity;
    for (const footprint of buildings.query(boxOf([[x, z]], reach))) {
      wall = Math.min(wall, distanceToRing(x, z, footprint.ring));
    }
    return wall;
  };
  const free = (x: number, z: number, verge: number): boolean => {
    if (Math.max(Math.abs(x), Math.abs(z)) > CORE_HALF - 1) return false;
    if (features.some(([fx, fz]) => Math.hypot(fx - x, fz - z) < FEATURE_CLEARANCE)) return false;
    const here = boxOf([[x, z]]);
    for (const { a, b, half } of roads.query(here)) {
      if (distanceToSegment(x, z, a[0], a[1], b[0], b[1]) < half + verge) return false;
    }
    for (const spawn of waiting.query(here)) {
      if (Math.hypot(spawn.x - x, spawn.z - z) < SPAWN_CLEARANCE) return false;
    }
    const wet = water.area.some(
      ([outer, ...holes]) => pointInRing(x, z, outer) && !holes.some((hole) => pointInRing(x, z, hole)),
    );
    return !wet && !markets.some((ring) => distanceToRing(x, z, ring) < MARKET_CLEARANCE);
  };

  const props: Prop[] = [];
  const size = (key: string, from: number, range: number) =>
    Math.round((from + range * unit(`scale ${key}`)) * 100) / 100;
  const tint = (key: string) => Math.floor(unit(`tint ${key}`) * 256);
  const streets = ways.filter((way) => STREETS.includes(way.roadClass));

  // Shade trees along both sides of the streets.
  const shaded = createSpatialHash<Prop>(32);
  for (const way of streets) {
    const offset = ROAD_WIDTHS[way.roadClass] / 2 + 2.2;
    along(way.points, TREE_STEP).forEach(({ at: [px, pz], way: [dx, dz] }, i) => {
      for (const side of [-1, 1]) {
        const key = `${way.id} ${i} ${side}`;
        if (unit(`tree ${key}`) >= TREE_CHANCE) continue;
        const reach = offset + unit(`out ${key}`) * 1.5;
        const [x, z] = [px - dz * reach * side, pz + dx * reach * side];
        const kind = unit(`kind ${key}`) < 0.12 ? PROP.palm : PROP.shade;
        const scale = size(key, 0.8, 0.45);
        const crowded = [...shaded.query(boxOf([[x, z]], TREE_SPACING))].some(
          (tree) => Math.hypot(tree.x - x, tree.z - z) < TREE_SPACING,
        );
        if (crowded || wallWithin(x, z, 4) < PLANT_CLEARANCE[kind] * scale || !free(x, z, 1.2)) continue;
        const tree = { x, z, kind, scale, tint: tint(key) };
        shaded.insert(boxOf([[x, z]]), tree);
        props.push(tree);
      }
    });
  }

  // Utility poles on one side of each street, wired to the next one.
  for (const way of streets) {
    const offset = ROAD_WIDTHS[way.roadClass] / 2 + 0.9;
    const side = unit(`side ${way.id}`) < 0.5 ? -1 : 1;
    let last: Prop | null = null;
    for (const {
      at: [px, pz],
      way: [dx, dz],
    } of along(way.points, POLE_STEP)) {
      const [x, z] = [px - dz * offset * side, pz + dx * offset * side];
      if (wallWithin(x, z, 2) < PLANT_CLEARANCE[PROP.pole] || !free(x, z, 0.3)) {
        last = null;
        continue;
      }
      const pole: Prop = { x, z, kind: PROP.pole, scale: 1, tint: 0 };
      if (last) {
        const length = Math.hypot(x - last.x, z - last.z);
        if (length <= MAX_WIRE) {
          const angle = Math.atan2(z - last.z, x - last.x);
          last.wire = { length, angle };
          // Until it is wired onwards, the next crossarm faces the incoming wire.
          pole.wire = { length: 0, angle };
        }
      }
      props.push(pole);
      last = pole;
    }
  }

  // Trees and plants in yards and groves.
  const cells = Math.ceil((CORE_HALF * 2) / CELL);
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const key = `${i},${j}`;
      const x = -CORE_HALF + (i + unit(`x ${key}`)) * CELL;
      const z = -CORE_HALF + (j + unit(`z ${key}`)) * CELL;
      const wall = wallWithin(x, z, YARD);
      const yard = wall < YARD;
      const thick = grove(x, z);
      const chance = yard ? 0.1 + 0.1 * thick : thick > 0.62 ? 0.4 : 0.02;
      if (unit(`keep ${key}`) >= chance) continue;
      const kind = pick(yard ? YARD_MIX : WILD_MIX, unit(`kind ${key}`));
      const scale = size(key, 0.8, 0.5);
      if (wall < PLANT_CLEARANCE[kind] * scale || !free(x, z, ROAD_MARGIN)) continue;
      props.push({ x, z, kind, scale, tint: tint(key) });
    }
  }
  return props;
}
