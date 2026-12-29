/** Landmark Overrides (data/landmarks.json): hand-set heights and colours for places the owner names. */
import { lonLatToXZ } from '../../src/geo/projection.ts';
import { pointInRing } from '../../src/geo/rings.ts';
import { roofJitter, storeyHeight, type Footprint, type RoofShape, type WallStyle } from './footprints.ts';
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
  /** Overrides the roof picked from the footprint shape; a stupa is drawn inside the footprint. */
  roof?: RoofShape;
  roofColor?: string;
  /** Wall details: market posts and awnings, or hospital trim and windows. */
  style?: WallStyle;
  /** Where the values come from. */
  source?: string;
}

/** A structure the owner places, drawn from its own model (data/landmarks.json "features"). */
export interface Feature {
  name: string;
  kind: 'gate' | 'tower' | 'welcome';
  lat: number;
  lon: number;
  /** Degrees from east towards south that its front faces. */
  heading?: number;
  /** A gate's width over the lane, metres. */
  width?: number;
  source?: string;
}

const FEATURE_KEYS = ['name', 'kind', 'lat', 'lon', 'heading', 'width', 'source'];
const FEATURES: Feature['kind'][] = ['gate', 'tower', 'welcome'];

export function parseFeatures(text: string): Feature[] {
  const { features = [] } = JSON.parse(text) as { features?: unknown };
  if (!Array.isArray(features)) throw new Error('landmarks.json "features" must be a list');
  return features.map((entry: Feature, i) => {
    const bad = (what: string) => new Error(`Landmark Feature ${entry?.name ?? `at position ${i + 1}`}: ${what}`);
    const unknown = Object.keys(entry ?? {}).filter((key) => !FEATURE_KEYS.includes(key));
    if (unknown.length) throw bad(`unknown field ${unknown.join(', ')}`);
    if (typeof entry?.name !== 'string' || !entry.name) throw bad('needs a name');
    if (!FEATURES.includes(entry.kind)) throw bad(`kind must be one of ${FEATURES.join(', ')}`);
    if (!Number.isFinite(entry.lat) || !Number.isFinite(entry.lon)) throw bad('needs lat and lon');
    if (entry.width !== undefined && !(entry.width >= 3 && entry.width <= 20)) throw bad('width must be 3–20 m');
    return entry;
  });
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

const KEYS = [
  'name',
  'lat',
  'lon',
  'outline',
  'height',
  'maxStoreys',
  'color',
  'roof',
  'roofColor',
  'style',
  'source',
];
const ROOFS: RoofShape[] = ['gable', 'hip', 'flat', 'stupa'];
const STYLES: WallStyle[] = ['market', 'hospital'];
const COLOUR = /^#[0-9a-f]{6}$/i;

export function parseLandmarks(text: string): LandmarkOverride[] {
  const { overrides } = JSON.parse(text) as { overrides?: unknown };
  if (!Array.isArray(overrides)) throw new Error('landmarks.json needs an "overrides" list');
  return overrides.map((entry: LandmarkOverride, i) => {
    const bad = (what: string) =>
      new Error(`Landmark Override ${entry?.name ?? `at position ${i + 1}`}: ${what}`);
    const unknown = Object.keys(entry ?? {}).filter((key) => !KEYS.includes(key));
    if (unknown.length) throw bad(`unknown field ${unknown.join(', ')}`);
    if (typeof entry?.name !== 'string' || !entry.name) throw bad('needs a name');
    const { lat, lon, outline, height, maxStoreys, color, roof, roofColor, style } = entry;
    if (outline === undefined) {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw bad('needs lat and lon, or an outline');
    } else if (!/^(way|relation)\/\d+$/.test(outline) || lat !== undefined || lon !== undefined) {
      throw bad('outline must look like way/123 and replaces lat and lon');
    }
    if (height !== undefined && !(height >= 3 && height <= 60)) throw bad('height must be 3–60 m');
    if (maxStoreys !== undefined && !(Number.isInteger(maxStoreys) && maxStoreys >= 1)) {
      throw bad('maxStoreys must be a whole number from 1');
    }
    for (const value of [color, roofColor]) {
      if (value !== undefined && !COLOUR.test(value)) throw bad('colours must look like #aabbcc');
    }
    if (roof !== undefined && !ROOFS.includes(roof)) throw bad(`roof must be one of ${ROOFS.join(', ')}`);
    if (style !== undefined && !STYLES.includes(style))
      throw bad(`style must be one of ${STYLES.join(', ')}`);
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
      footprint.roof = override.roof ?? footprint.roof;
      footprint.roofColor = override.roofColor ?? footprint.roofColor;
      footprint.style = override.style ?? footprint.style;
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
