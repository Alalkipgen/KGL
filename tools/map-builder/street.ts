/**
 * Street Things: parked motorbikes, tuk-tuks, loaded trucks, cows, market stalls, shop signs, balconies,
 * red-white posts by the water, and the Landmark Features the owner places. The Render Pack keeps each as a
 * point the game turns into a model; the World Pack keeps what of it blocks the player.
 */
import { inCore } from '../../src/geo/areas.ts';
import { lonLatToXZ, type Point } from '../../src/geo/projection.ts';
import { pointInRing } from '../../src/geo/rings.ts';
import { distanceToSegment } from '../../src/geo/segments.ts';
import { PROP, ROAD_WIDTHS, SHOP_NAMES, SHOP_SIGN_WIDTHS } from '../../src/world/format.ts';
import { frontWall, marketStalls, shopAwning, type Front } from './details.ts';
import type { Footprint } from './footprints.ts';
import { fnv1a } from './hash.ts';
import type { Feature } from './landmarks.ts';
import { roadDistance } from './mesh.ts';
import { distanceToRing, type Place } from './places.ts';
import { along, type Prop } from './props.ts';
import type { RoadWay } from './roads.ts';
import { boxOf, createSpatialHash } from './shapes.ts';
import { solidCircles, type Circle } from './solids.ts';
import type { Water } from './water.ts';

export interface StreetInput {
  footprints: readonly Footprint[];
  ways: readonly RoadWay[];
  water: Pick<Water, 'area'>;
  places: readonly Place[];
  spawns: readonly { x: number; z: number }[];
  /** Trees and poles already standing, which Street Things keep clear of. */
  props: readonly Prop[];
  features?: readonly Feature[];
}

/** Road classes with traffic parked beside them. */
const TRAFFIC = ['primary', 'secondary', 'tertiary'] as const;
/** A building whose front is this close to a road has a shop front. */
const SHOP_ROAD = 11;
const SPAWN_CLEARANCE = 3;
const PAINTS = 6;
/** Metres within which no two shop signs carry the same name. */
export const SIGN_SPACING = 45;

/**
 * Names each shop sign: the first from `start` that no sign within `SIGN_SPACING` carries, or, where every
 * name is taken, the one whose nearest sign is farthest.
 */
export function shopNames() {
  const placed = createSpatialHash<{ x: number; z: number; name: number }>(SIGN_SPACING);
  const nearest = new Float64Array(SHOP_NAMES);
  return (x: number, z: number, start: number) => {
    nearest.fill(Infinity);
    for (const sign of placed.query(boxOf([[x, z]], SIGN_SPACING))) {
      nearest[sign.name] = Math.min(nearest[sign.name], Math.hypot(sign.x - x, sign.z - z));
    }
    let name = start;
    for (let offset = 0; offset < SHOP_NAMES; offset++) {
      const candidate = (start + offset) % SHOP_NAMES;
      if (nearest[candidate] > nearest[name]) name = candidate;
      if (nearest[candidate] > SIGN_SPACING) {
        name = candidate;
        break;
      }
    }
    placed.insert(boxOf([[x, z]]), { x, z, name });
    return name;
  };
}

/** A value from 0 to 1 that depends only on the key. */
function unit(key: string): number {
  let hash = fnv1a(key);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return ((hash ^ (hash >>> 16)) >>> 0) / 2 ** 32;
}

const angleOf = ([x, z]: Point) => Math.atan2(z, x);

export function placeStreet(input: StreetInput): Prop[] {
  const { footprints, ways, water, places, spawns, props, features = [] } = input;
  const buildings = createSpatialHash<Footprint>(32);
  for (const footprint of footprints) buildings.insert(boxOf(footprint.ring), footprint);
  const roads = createSpatialHash<{ a: Point; b: Point; half: number }>(32);
  for (const way of ways) {
    const half = ROAD_WIDTHS[way.roadClass] / 2;
    for (let i = 0; i + 1 < way.points.length; i++) {
      const [a, b] = [way.points[i], way.points[i + 1]];
      roads.insert(boxOf([a, b], half + 4), { a, b, half });
    }
  }
  const solids = createSpatialHash<Circle>(32);
  const addSolid = (circle: Circle) => solids.insert(boxOf([[circle[0], circle[1]]], 3), circle);
  for (const { x, z } of props) addSolid([x, z, 0.4, 0]);
  const toRoad = roadDistance(ways);
  const rings = water.area;

  const inWall = (x: number, z: number, reach: number) =>
    [...buildings.query(boxOf([[x, z]], reach))].some(({ ring }) => distanceToRing(x, z, ring) < reach);
  const onRoad = (x: number, z: number, margin: number) =>
    [...roads.query(boxOf([[x, z]]))].some(
      ({ a, b, half }) => distanceToSegment(x, z, a[0], a[1], b[0], b[1]) < half + margin,
    );
  const wet = (x: number, z: number) =>
    rings.some(
      ([outer, ...holes]) => pointInRing(x, z, outer) && !holes.some((hole) => pointInRing(x, z, hole)),
    );
  const taken = (x: number, z: number, radius: number) =>
    spawns.some((s) => Math.hypot(s.x - x, s.z - z) < SPAWN_CLEARANCE + radius) ||
    [...solids.query(boxOf([[x, z]], radius))].some(
      ([cx, cz, r]) => Math.hypot(cx - x, cz - z) < r + radius,
    );

  const found: Prop[] = [];
  const add = (kind: number, x: number, z: number, heading: number, variant = 0) => {
    const prop = { kind, x, z, heading, variant, scale: 1, tint: 0 };
    for (const circle of solidCircles(prop)) addSolid(circle);
    found.push(prop);
  };
  /**
   * Adds a Street Thing whose circles all stand clear of walls, water, other things and Spawn Points, and
   * `margin` metres off every road.
   */
  const stand = (kind: number, x: number, z: number, heading: number, variant: number, margin: number) => {
    if (!inCore(x, z)) return false;
    const circles = solidCircles({ kind, x, z, heading, variant, scale: 1, tint: 0 });
    for (const [cx, cz, r] of circles) {
      if (wet(cx, cz) || inWall(cx, cz, r + 0.15) || onRoad(cx, cz, margin) || taken(cx, cz, r)) return false;
    }
    add(kind, x, z, heading, variant);
    return true;
  };

  // The owner's Landmark Features stand where they are put.
  for (const feature of features) {
    const [x, z] = lonLatToXZ(feature.lon, feature.lat);
    const heading = ((feature.heading ?? 0) * Math.PI) / 180;
    const width = feature.kind === 'gate' ? Math.round((feature.width ?? 6) * 4) : 0;
    add(PROP[feature.kind], x, z, heading, width);
  }

  const markets = places.flatMap((place) => (place.kind === 'market' && place.ring ? [place.ring] : []));
  const inMarket = (x: number, z: number) => markets.some((ring) => pointInRing(x, z, ring));

  // Goods on the market's open stalls.
  for (const footprint of footprints) {
    if (footprint.style !== 'market') continue;
    marketStalls(footprint).forEach(({ at, heading }, i) => {
      add(PROP.goods, at[0], at[1], heading, (footprint.id + i) % 4);
    });
  }

  // Shop fronts: a painted name or a balcony, and motorbikes parked outside.
  const nameSign = shopNames();
  for (const footprint of footprints) {
    const { id, style, neutral, height, roof } = footprint;
    if (style || neutral || roof === 'stupa') continue;
    const front: Front | null = frontWall(footprint.ring, toRoad);
    if (!front || front.road > SHOP_ROAD || front.length < 3) continue;
    const { a, along: way, normal, length } = front;
    const at = (s: number, depth: number): Point => [
      a[0] + way[0] * s + normal[0] * depth,
      a[1] + way[1] * s + normal[1] * depth,
    ];
    const heading = angleOf(normal);
    const awning = shopAwning(footprint, front);
    if (height >= 5.5 && unit(`balcony ${id}`) < 0.3) {
      const [x, z] = at(length / 2, 0);
      add(PROP.balcony, x, z, heading, Math.round(Math.min(length - 0.6, 6) * 4));
    } else if (unit(`sign ${id}`) < 0.6 && (!awning || height >= 3.2)) {
      const [x, z] = at(length / 2, 0.06);
      const name = nameSign(x, z, Math.floor(unit(`name ${id}`) * SHOP_NAMES));
      // The widest that leaves a margin at the ends of the front.
      const size = SHOP_SIGN_WIDTHS.findLastIndex((width) => width <= length - 0.5);
      add(awning ? PROP.shopSignHigh : PROP.shopSign, x, z, heading, name * 4 + Math.max(0, size));
    }
    if (unit(`bikes ${id}`) >= 0.08) continue;
    const count = 1 + Math.floor(unit(`many ${id}`) * 2.5);
    for (let i = 0; i < count; i++) {
      const [x, z] = at(length * 0.2 + i * 0.95, 1.3);
      const turn = (unit(`turn ${id} ${i}`) - 0.5) * 0.35;
      const paint = Math.floor(unit(`paint ${id} ${i}`) * PAINTS);
      stand(PROP.bike, x, z, heading + Math.PI + turn, paint, 0.2);
    }
  }

  // Traffic parked on the shoulders: tuk-tuks often, loaded trucks on the main road.
  for (const way of ways) {
    if (!(TRAFFIC as readonly string[]).includes(way.roadClass)) continue;
    const half = ROAD_WIDTHS[way.roadClass] / 2;
    along(way.points, 24).forEach(({ at: [px, pz], way: [dx, dz] }, i) => {
      const key = `${way.id} ${i}`;
      const side = unit(`side ${key}`) < 0.5 ? -1 : 1;
      const roll = unit(`traffic ${key}`);
      // Parked facing with the traffic on its side; Myanmar drives on the right.
      const heading = angleOf([dx * side, dz * side]);
      const truck = way.roadClass === 'primary' && roll < 0.12;
      if (!truck && roll >= 0.18) return;
      const kind = truck ? PROP.truck : roll < 0.14 ? PROP.tuktuk : PROP.bike;
      const out = half + (truck ? 1.7 : kind === PROP.tuktuk ? 1.3 : 0.8);
      const [x, z] = [px - dz * out * side, pz + dx * out * side];
      stand(kind, x, z, heading, Math.floor(unit(`paint ${key}`) * PAINTS), 0.15);
    });
  }

  // Vendors under umbrellas: against the walls in the market's lanes and along the streets around it.
  for (const ring of markets) {
    const [x0, x1] = [Math.min(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[0]))];
    const [z0, z1] = [Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[1]))];
    for (let x = x0; x <= x1; x += 4) {
      for (let z = z0; z <= z1; z += 4) {
        if (!pointInRing(x, z, ring) || unit(`lane ${x},${z}`) >= 0.45) continue;
        // Only hugging a wall, so the middle of the lane stays clear.
        if (inWall(x, z, 0.75) || !inWall(x, z, 1.5)) continue;
        stand(PROP.stall, x, z, unit(`face ${x},${z}`) * Math.PI * 2, Math.floor(unit(`top ${x},${z}`) * 6), 0.2);
      }
    }
    const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
    for (const way of ways) {
      const half = ROAD_WIDTHS[way.roadClass] / 2;
      along(way.points, 4.5).forEach(({ at: [px, pz], way: [dx, dz] }, i) => {
        if (Math.hypot(px - cx, pz - cz) > 150 || inMarket(px, pz)) return;
        for (const side of [-1, 1]) {
          const key = `${way.id} ${i} ${side}`;
          if (unit(`vendor ${key}`) >= 0.22) continue;
          const [x, z] = [px - dz * (half + 1.1) * side, pz + dx * (half + 1.1) * side];
          stand(PROP.stall, x, z, angleOf([dz * side, -dx * side]), Math.floor(unit(`top ${key}`) * 6), 0.4);
        }
      });
    }
  }

  // Red-white posts on the shoulders where a road runs by water.
  const byWater = (x: number, z: number) => rings.some(([outer]) => distanceToRing(x, z, outer) < 9);
  for (const way of ways) {
    const half = ROAD_WIDTHS[way.roadClass] / 2;
    along(way.points, 2.5).forEach(({ at: [px, pz], way: [dx, dz] }) => {
      for (const side of [-1, 1]) {
        const [x, z] = [px - dz * (half + 0.45) * side, pz + dx * (half + 0.45) * side];
        if (inCore(x, z) && byWater(x, z) && !wet(x, z) && !onRoad(x, z, 0.2) && !inWall(x, z, 0.3)) {
          add(PROP.post, x, z, angleOf([dx, dz]));
        }
      }
    });
  }

  // Cows grazing on open ground, more often near water.
  for (let x = -1000; x < 1000; x += 30) {
    for (let z = -1000; z < 1000; z += 30) {
      const key = `${x},${z}`;
      const at: Point = [x + unit(`cow x ${key}`) * 30, z + unit(`cow z ${key}`) * 30];
      const chance = byWater(at[0], at[1]) ? 0.25 : 0.012;
      if (unit(`cow ${key}`) >= chance || inWall(at[0], at[1], 4)) continue;
      const heading = unit(`graze ${key}`) * Math.PI * 2;
      stand(PROP.cow, at[0], at[1], heading, Math.floor(unit(`hide ${key}`) * 3), 1.5);
    }
  }
  return found;
}
