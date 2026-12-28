/** OSM places: the POIs of the World Pack and the Neutral Sites among them. */
import { inCore } from '../../src/geo/areas.ts';
import { lonLatToXZ, type Point } from '../../src/geo/projection.ts';
import { pointInRing, ringCentroid, type Ring } from '../../src/geo/rings.ts';
import { distanceToSegment } from '../../src/geo/segments.ts';
import type { SiteKind } from '../../src/world/format.ts';
import type { Footprint } from './footprints.ts';
import type { OsmElement, Tags } from './raw.ts';
import { openRing } from './shapes.ts';

/** A religious node outside every footprint flags the nearest one within this distance. */
const NEAREST = 15;
/** No Spawn Point this close to a Neutral Site. */
export const NEUTRAL_CLEARANCE = 25;

const RELIGIOUS_BUILDING =
  /^(temple|pagoda|monastery|church|mosque|chapel|cathedral|shrine|stupa|synagogue|religious)$/;
const RELIGIOUS_NAME =
  /monastery|pagoda|temple|church|mosque|chapel|cathedral|shrine|stupa|gurdwara|ဘုရား|စေတီ|ဘုန်းကြီးကျောင်း|ဗလီ|ဓမ္မာရုံ/i;

/** Why a tagged feature is a Neutral Site, or null when it is not one. */
export function neutralReason(tags: Tags): string | null {
  if (tags.highway || tags.waterway) return null;
  if (tags.amenity === 'place_of_worship' || tags.amenity === 'monastery') return `amenity=${tags.amenity}`;
  if (RELIGIOUS_BUILDING.test(tags.building ?? '')) return `building=${tags.building}`;
  if (tags.man_made === 'stupa' || tags.man_made === 'pagoda') return `man_made=${tags.man_made}`;
  if (tags['tower:type'] === 'pagoda') return 'tower:type=pagoda';
  if (/^(stupa|temple|monastery|church|wayside_shrine)$/.test(tags.historic ?? '')) {
    return `historic=${tags.historic}`;
  }
  if (tags.landuse === 'religious') return 'landuse=religious';
  const named = Object.entries(tags).some(
    ([key, value]) => (key === 'name' || key === 'name:en') && RELIGIOUS_NAME.test(value),
  );
  return named ? 'religious name' : null;
}

export interface Place {
  ref: string;
  x: number;
  z: number;
  /** The outline, for a place mapped as an area. */
  ring: Ring | null;
  name: string;
  kind: SiteKind;
  neutral: string | null;
  /** Set for a hand-listed Neutral Site, which has no OpenStreetMap object. */
  source?: string;
}

const KINDS: [SiteKind, (tags: Tags) => boolean][] = [
  ['market', (t) => t.amenity === 'marketplace' || t.shop !== undefined],
  ['school', (t) => /^(school|college|university|kindergarten)$/.test(t.amenity ?? '')],
  ['health', (t) => /^(hospital|clinic|doctors|pharmacy|dentist)$/.test(t.amenity ?? '')],
  ['food', (t) => /^(restaurant|cafe|fast_food|bar)$/.test(t.amenity ?? '')],
  ['lodging', (t) => /^(hotel|guest_house|motel|hostel)$/.test(t.tourism ?? '')],
  ['bank', (t) => /^(bank|atm|bureau_de_change)$/.test(t.amenity ?? '')],
  [
    'office',
    (t) =>
      t.office !== undefined ||
      /^(townhall|police|fire_station|post_office|courthouse)$/.test(t.amenity ?? ''),
  ],
  ['transport', (t) => /^(bus_station|fuel|parking)$/.test(t.amenity ?? '')],
  ['place', (t) => t.place !== undefined],
  ['historic', (t) => t.historic !== undefined],
];
const PLACE_KEYS = ['amenity', 'shop', 'tourism', 'historic', 'office', 'leisure', 'man_made', 'place'];

export function siteKind(tags: Tags): SiteKind {
  if (neutralReason(tags)) return 'worship';
  return KINDS.find(([, matches]) => matches(tags))?.[0] ?? 'other';
}

function outline(element: OsmElement): Ring[] {
  const lines =
    element.type === 'way'
      ? [element.geometry]
      : (element.members ?? []).filter((m) => m.role !== 'inner').map((m) => m.geometry);
  return lines
    .filter((line) => line !== undefined && line.length > 0)
    .map((line) => line!.map(({ lat, lon }) => lonLatToXZ(lon, lat)));
}

/** POIs and Neutral Sites inside the Tamu Core, ordered by OSM type and id. */
export function osmPlaces(elements: readonly OsmElement[]): Place[] {
  const places: Place[] = [];
  for (const element of elements) {
    const tags = element.tags ?? {};
    const neutral = neutralReason(tags);
    const poi = PLACE_KEYS.some((key) => tags[key] !== undefined);
    if (tags.highway || tags.waterway || tags.natural === 'water' || !(neutral || poi)) continue;
    let point: Point;
    let ring: Ring | null = null;
    if (element.type === 'node') {
      point = lonLatToXZ(element.lon!, element.lat!);
    } else {
      const [line] = outline(element);
      if (!line) continue;
      const closed = line.length > 3 && line[0][0] === line.at(-1)![0] && line[0][1] === line.at(-1)![1];
      if (closed) ring = openRing(line);
      point = ringCentroid(openRing(line));
    }
    if (!inCore(point[0], point[1])) continue;
    places.push({
      ref: `${element.type}/${element.id}`,
      x: point[0],
      z: point[1],
      ring,
      name: tags['name:en'] ?? tags.name ?? '',
      kind: siteKind(tags),
      neutral,
    });
  }
  return places;
}

export function distanceToRing(x: number, z: number, ring: readonly Point[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    best = Math.min(best, distanceToSegment(x, z, ax, az, bx, bz));
  }
  return pointInRing(x, z, ring) ? 0 : best;
}

export interface NeutralMatch {
  place: Place;
  /** Flagged footprint ids; empty when the place has no footprint. */
  buildings: number[];
}

/** Flags the footprints that belong to Neutral Sites. */
export function flagNeutral(footprints: Footprint[], places: readonly Place[]): NeutralMatch[] {
  return places
    .filter((place) => place.neutral)
    .map((place) => {
      let matches = footprints.filter(
        (f) => pointInRing(place.x, place.z, f.ring) || (place.ring && pointInRing(f.x, f.z, place.ring)),
      );
      if (!matches.length && !place.ring) {
        const near = footprints
          .map((footprint) => ({ footprint, d: distanceToRing(place.x, place.z, footprint.ring) }))
          .filter((item) => item.d <= NEAREST)
          .sort((a, b) => a.d - b.d)[0];
        if (near) matches = [near.footprint];
      }
      for (const footprint of matches) footprint.neutral = true;
      return { place, buildings: matches.map((f) => f.id) };
    });
}

/** True when a point is too close to a Neutral Site to hold a Spawn Point. */
export function nearNeutral(
  x: number,
  z: number,
  footprints: readonly Footprint[],
  places: readonly Place[],
): boolean {
  return (
    places.some(
      (place) =>
        place.neutral &&
        (Math.hypot(place.x - x, place.z - z) < NEUTRAL_CLEARANCE ||
          (place.ring !== null && distanceToRing(x, z, place.ring) < NEUTRAL_CLEARANCE)),
    ) ||
    footprints.some(
      (f) =>
        f.neutral &&
        Math.hypot(f.x - x, f.z - z) < NEUTRAL_CLEARANCE + 100 &&
        distanceToRing(x, z, f.ring) < NEUTRAL_CLEARANCE,
    )
  );
}
