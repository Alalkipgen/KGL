/** Landmark Overrides (data/landmarks.json): hand-set values for buildings the owner names. */
import { lonLatToXZ } from '../../src/geo/projection.ts';
import { pointInRing } from '../../src/geo/rings.ts';
import type { Footprint } from './footprints.ts';

export interface LandmarkOverride {
  name: string;
  lat: number;
  lon: number;
  height?: number;
  color?: string;
  /** Marks a religious building that OpenStreetMap does not know about. */
  neutral?: boolean;
  /** Where the values come from. */
  source?: string;
}

export interface AppliedLandmark {
  name: string;
  id: number;
  height: number;
  neutral: boolean;
}

const KEYS = ['name', 'lat', 'lon', 'height', 'color', 'neutral', 'source'];

export function parseLandmarks(text: string): LandmarkOverride[] {
  const { overrides } = JSON.parse(text) as { overrides?: unknown };
  if (!Array.isArray(overrides)) throw new Error('landmarks.json needs an "overrides" list');
  return overrides.map((entry: LandmarkOverride, i) => {
    const bad = (what: string) =>
      new Error(`Landmark Override ${entry?.name ?? `at position ${i + 1}`}: ${what}`);
    const unknown = Object.keys(entry ?? {}).filter((key) => !KEYS.includes(key));
    if (unknown.length) throw bad(`unknown field ${unknown.join(', ')}`);
    if (typeof entry?.name !== 'string' || !entry.name) throw bad('needs a name');
    if (!Number.isFinite(entry.lat) || !Number.isFinite(entry.lon)) throw bad('needs lat and lon');
    const { height, color, neutral } = entry;
    if (height !== undefined && !(height >= 3 && height <= 60)) throw bad('height must be 3–60 m');
    if (color !== undefined && !/^#[0-9a-f]{6}$/i.test(color)) throw bad('color must look like #aabbcc');
    if (neutral !== undefined && typeof neutral !== 'boolean') throw bad('neutral must be true or false');
    return entry;
  });
}

/** Applies each override to the one footprint under its point; anything else fails the build. */
export function applyLandmarks(
  footprints: Footprint[],
  overrides: readonly LandmarkOverride[],
): AppliedLandmark[] {
  return overrides.map((override) => {
    const [x, z] = lonLatToXZ(override.lon, override.lat);
    const matches = footprints.filter((footprint) => pointInRing(x, z, footprint.ring));
    if (matches.length !== 1) {
      throw new Error(`Landmark Override ${override.name} matches ${matches.length} footprints, not 1`);
    }
    const [footprint] = matches;
    footprint.height = override.height ?? footprint.height;
    footprint.color = override.color ?? footprint.color;
    footprint.neutral ||= override.neutral ?? false;
    return { name: override.name, id: footprint.id, height: footprint.height, neutral: footprint.neutral };
  });
}
