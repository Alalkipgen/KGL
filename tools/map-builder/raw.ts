/** Raw Map Data: the committed subset in data/raw/, checked against its manifest. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type Tags = Record<string, string>;

export interface LonLat {
  lat: number;
  lon: number;
}

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  geometry?: LonLat[];
  members?: { type: string; ref: number; role: string; geometry?: LonLat[] }[];
  tags?: Tags;
}

export interface RawManifest {
  fetchedAt: string;
  box: { south: number; west: number; north: number; east: number };
  sources: {
    osm: {
      name: string;
      licence: string;
      endpoint: string;
      query: string;
      timestamp: string;
      elements: number;
    };
    footprints: {
      name: string;
      licence: string;
      quadkey: string;
      uploaded: string;
      urls: string[];
      features: number;
    };
  };
  files: Record<string, { bytes: number; sha256: string }>;
}

export interface RawData {
  osm: OsmElement[];
  /** Outer rings as [lon, lat] pairs. */
  footprints: [number, number][][];
  manifest: RawManifest;
  manifestSha256: string;
}

export const sha256 = (data: Uint8Array | string): string => createHash('sha256').update(data).digest('hex');

export function readRaw(dir: string): RawData {
  const manifestBytes = readFileSync(join(dir, 'manifest.json'));
  const manifest = JSON.parse(manifestBytes.toString('utf8')) as RawManifest;
  const read = (name: string) => {
    const data = readFileSync(join(dir, name));
    const entry = manifest.files[name];
    if (!entry || entry.bytes !== data.length || entry.sha256 !== sha256(data)) {
      throw new Error(`${join(dir, name)} does not match manifest.json; run the Map Builder with --fetch`);
    }
    return data.toString('utf8');
  };
  const osm = (JSON.parse(read('osm.json')) as { elements: OsmElement[] }).elements;
  const footprints = read('footprints.geojsonl')
    .split('\n')
    .filter(Boolean)
    .map((line) => (JSON.parse(line) as { coordinates: [number, number][][] }).coordinates[0]);
  return { osm, footprints, manifest, manifestSha256: sha256(manifestBytes) };
}
