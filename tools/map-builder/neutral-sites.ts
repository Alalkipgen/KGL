/**
 * Hand-listed Neutral Sites (data/neutral-sites.json): places of worship OpenStreetMap does not have, each
 * with where it is known from. They protect buildings and keep Spawn Points away like OpenStreetMap ones.
 */
import { inCore } from '../../src/geo/areas.ts';
import { lonLatToXZ } from '../../src/geo/projection.ts';
import type { Place } from './places.ts';

export interface NeutralSite {
  name: string;
  lat: number;
  lon: number;
  source: string;
}

const KEYS = ['name', 'lat', 'lon', 'source'];

export function parseNeutralSites(text: string): NeutralSite[] {
  const { sites } = JSON.parse(text) as { sites?: unknown };
  if (!Array.isArray(sites)) throw new Error('neutral-sites.json needs a "sites" list');
  return sites.map((entry: NeutralSite, i) => {
    const bad = (what: string) => new Error(`Neutral Site ${entry?.name ?? `at position ${i + 1}`}: ${what}`);
    const unknown = Object.keys(entry ?? {}).filter((key) => !KEYS.includes(key));
    if (unknown.length) throw bad(`unknown field ${unknown.join(', ')}`);
    if (typeof entry?.name !== 'string' || !entry.name) throw bad('needs a name');
    if (!Number.isFinite(entry.lat) || !Number.isFinite(entry.lon)) throw bad('needs lat and lon');
    if (typeof entry.source !== 'string' || !entry.source) throw bad('needs a source');
    return entry;
  });
}

/** Names the owner knows to be real places of worship, still waiting for a location. */
export function parseUnplaced(text: string): string[] {
  const { unplaced = [] } = JSON.parse(text) as { unplaced?: unknown };
  if (!Array.isArray(unplaced) || !unplaced.every((name) => typeof name === 'string' && name)) {
    throw new Error('neutral-sites.json "unplaced" must be a list of names');
  }
  return unplaced as string[];
}

export function neutralSitePlaces(sites: readonly NeutralSite[]): Place[] {
  return sites.map((site, i) => {
    const [x, z] = lonLatToXZ(site.lon, site.lat);
    if (!inCore(x, z)) throw new Error(`Neutral Site ${site.name} is outside the Tamu Core`);
    return {
      ref: `neutral-sites/${i + 1}`,
      x,
      z,
      ring: null,
      name: site.name,
      kind: 'worship',
      neutral: 'listed place of worship',
      source: site.source,
    };
  });
}
