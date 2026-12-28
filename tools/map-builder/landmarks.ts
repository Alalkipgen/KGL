/** Landmark Overrides (data/landmarks.json): hand-set heights and colours for places the owner names. */
import { lonLatToXZ } from '../../src/geo/projection.ts';
import { pointInRing } from '../../src/geo/rings.ts';
import { roofJitter, storeyHeight, type Footprint } from './footprints.ts';
import type { Place } from './places.ts';

export interface LandmarkOverride {
  name: string;
  /** One building: the footprint under this point. */
  lat?: number;
  lon?: number;
  /** A compound: every footprint whose centre is inside this OpenStreetMap outline, written "way/123". */
  outline?: string;
  height?: number;
  /** Taller buildings are lowered to this many storeys. */
  maxStoreys?: number;
  color?: string;
  /** Where the values come from. */
  source?: string;
}

export interface AppliedLandmark {
  name: string;
  ids: number[];
  /** Where the Map Report writes the name. */
  x: number;
  z: number;
  /** Lowest and tallest of the buildings. */
  heights: [number, number];
}

const KEYS = ['name', 'lat', 'lon', 'outline', 'height', 'maxStoreys', 'color', 'source'];

export function parseLandmarks(text: string): LandmarkOverride[] {
  const { overrides } = JSON.parse(text) as { overrides?: unknown };
  if (!Array.isArray(overrides)) throw new Error('landmarks.json needs an "overrides" list');
  return overrides.map((entry: LandmarkOverride, i) => {
    const bad = (what: string) =>
      new Error(`Landmark Override ${entry?.name ?? `at position ${i + 1}`}: ${what}`);
    const unknown = Object.keys(entry ?? {}).filter((key) => !KEYS.includes(key));
    if (unknown.length) throw bad(`unknown field ${unknown.join(', ')}`);
    if (typeof entry?.name !== 'string' || !entry.name) throw bad('needs a name');
    const { lat, lon, outline, height, maxStoreys, color } = entry;
    if (outline === undefined) {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw bad('needs lat and lon, or an outline');
    } else if (!/^(way|relation)\/\d+$/.test(outline) || lat !== undefined || lon !== undefined) {
      throw bad('outline must look like way/123 and replaces lat and lon');
    }
    if (height !== undefined && !(height >= 3 && height <= 60)) throw bad('height must be 3–60 m');
    if (maxStoreys !== undefined && !(Number.isInteger(maxStoreys) && maxStoreys >= 1)) {
      throw bad('maxStoreys must be a whole number from 1');
    }
    if (color !== undefined && !/^#[0-9a-f]{6}$/i.test(color)) throw bad('color must look like #aabbcc');
    return entry;
  });
}

/**
 * Applies compounds first, so that a single building named inside one wins. A point that is not under
 * exactly one footprint, or an outline with no footprint in it, fails the build.
 */
export function applyLandmarks(
  footprints: Footprint[],
  overrides: readonly LandmarkOverride[],
  places: readonly Place[],
): AppliedLandmark[] {
  const compoundsFirst = [...overrides].sort((a, b) => Number(!a.outline) - Number(!b.outline));
  return compoundsFirst.map((override) => {
    let matches: Footprint[];
    let at: { x: number; z: number };
    if (override.outline) {
      const place = places.find((p) => p.ref === override.outline);
      const ring = place?.ring;
      if (!ring) {
        throw new Error(
          `Landmark Override ${override.name}: no outline ${override.outline} in the Tamu Core`,
        );
      }
      matches = footprints.filter((footprint) => pointInRing(footprint.x, footprint.z, ring));
      if (!matches.length) throw new Error(`Landmark Override ${override.name} matches no footprint`);
      at = place;
    } else {
      const [x, z] = lonLatToXZ(override.lon!, override.lat!);
      matches = footprints.filter((footprint) => pointInRing(x, z, footprint.ring));
      if (matches.length !== 1) {
        throw new Error(`Landmark Override ${override.name} matches ${matches.length} footprints, not 1`);
      }
      at = matches[0];
    }
    for (const footprint of matches) {
      const { id } = footprint;
      if (override.height !== undefined) {
        footprint.height = override.height + (override.outline ? roofJitter(id) : 0);
      }
      if (override.maxStoreys !== undefined) {
        footprint.height = Math.min(footprint.height, storeyHeight(override.maxStoreys, id));
      }
      footprint.color = override.color ?? footprint.color;
    }
    const heights = matches.map((f) => f.height);
    return {
      name: override.name,
      ids: matches.map((f) => f.id),
      x: at.x,
      z: at.z,
      heights: [Math.min(...heights), Math.max(...heights)],
    };
  });
}
