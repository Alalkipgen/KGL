/**
 * Refreshes data/raw/ from OpenStreetMap (Overpass) and Microsoft Global ML Building Footprints,
 * clipped to the Tamu City Box. Only --fetch runs this; builds read the committed files.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { TAMU_CITY_BOX } from '../../src/geo/areas.ts';
import { sha256, type OsmElement, type RawManifest } from './raw.ts';

const AGENT = 'kgl-map-builder/1.0 (https://github.com/Alalkipgen/KGL)';
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
const LINKS = 'https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv';
const QUADKEY = '132022310';
const DECIMALS = 7;

const { south, west, north, east } = TAMU_CITY_BOX;
const QUERY = `[out:json][timeout:120][bbox:${south},${west},${north},${east}];
(way[highway]; way[waterway]; way[natural=water]; relation[natural=water];
 nwr[amenity]; nwr[shop]; nwr[tourism]; nwr[historic]; nwr[office]; nwr[leisure]; nwr[man_made];
 nwr[building]; nwr[landuse=religious]; node[name];);
out body geom;`;

async function get(url: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(url, {
    ...init,
    headers: { 'User-Agent': AGENT, ...init.headers },
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}

async function overpass(log: (line: string) => void) {
  // Public mirrors are often busy, so go through them twice before giving up.
  for (const [attempt, endpoint] of [...OVERPASS, ...OVERPASS].entries()) {
    if (attempt === OVERPASS.length) await new Promise((resolve) => setTimeout(resolve, 30_000));
    try {
      const response = await get(endpoint, { method: 'POST', body: new URLSearchParams({ data: QUERY }) });
      const body = (await response.json()) as {
        remark?: string;
        osm3s: { timestamp_osm_base: string };
        elements: OsmElement[];
      };
      if (body.remark) throw new Error(body.remark);
      return { endpoint, timestamp: body.osm3s.timestamp_osm_base, elements: body.elements };
    } catch (error) {
      log(`Overpass ${endpoint} failed: ${String(error)}`);
    }
  }
  throw new Error('Every Overpass endpoint failed');
}

async function microsoftFootprints() {
  const rows = (await (await get(LINKS)).text())
    .split('\n')
    .map((line) => line.trim().split(','))
    .filter((cells) => cells[1] === QUADKEY);
  if (!rows.length) throw new Error(`No Microsoft footprints listed for QuadKey ${QUADKEY}`);
  const urls = rows.map((cells) => cells[2]);
  const uploaded = rows
    .map((cells) => cells[4])
    .sort()
    .at(-1)!;
  const round = (value: number) => Number(value.toFixed(DECIMALS));
  const rings: [number, number][][] = [];
  for (const url of urls) {
    const data = gunzipSync(Buffer.from(await (await get(url)).arrayBuffer())).toString('utf8');
    for (const line of data.split('\n').filter(Boolean)) {
      const { geometry } = JSON.parse(line) as {
        geometry: { type: string; coordinates: [number, number][][] | [number, number][][][] };
      };
      const polygons = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) as [
        number,
        number,
      ][][][];
      for (const [outer] of polygons) {
        const lon = outer.reduce((sum, p) => sum + p[0], 0) / outer.length;
        const lat = outer.reduce((sum, p) => sum + p[1], 0) / outer.length;
        if (lon < west || lon > east || lat < south || lat > north) continue;
        rings.push(outer.map(([x, y]) => [round(x), round(y)]));
      }
    }
  }
  return { urls, uploaded, rings };
}

export async function fetchRaw(dir: string, log: (line: string) => void = console.log): Promise<void> {
  const osm = await overpass(log);
  const order = { node: 0, way: 1, relation: 2 };
  const elements = osm.elements
    .map((element) => ({ ...element, bounds: undefined }))
    .sort((a, b) => order[a.type] - order[b.type] || a.id - b.id);
  const microsoft = await microsoftFootprints();
  const footprints = microsoft.rings
    .map((ring) => JSON.stringify({ type: 'Polygon', coordinates: [ring] }))
    .sort();

  const files = {
    'osm.json': `{"elements":[\n${elements.map((element) => JSON.stringify(element)).join(',\n')}\n]}\n`,
    'footprints.geojsonl': `${footprints.join('\n')}\n`,
  };
  const manifest: RawManifest = {
    fetchedAt: new Date().toISOString().slice(0, 10),
    box: TAMU_CITY_BOX,
    sources: {
      osm: {
        name: '© OpenStreetMap contributors',
        licence: 'ODbL 1.0',
        endpoint: osm.endpoint,
        query: QUERY,
        timestamp: osm.timestamp,
        elements: elements.length,
      },
      footprints: {
        name: 'Microsoft Global ML Building Footprints',
        licence: 'ODbL 1.0',
        quadkey: QUADKEY,
        uploaded: microsoft.uploaded,
        urls: microsoft.urls,
        features: footprints.length,
      },
    },
    files: Object.fromEntries(
      Object.entries(files).map(([name, text]) => [
        name,
        { bytes: Buffer.byteLength(text), sha256: sha256(text) },
      ]),
    ),
  };
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  log(`Raw Map Data: ${elements.length} OSM elements, ${footprints.length} footprints`);
}
