/**
 * Map Builder: Raw Map Data → World Pack, Render Pack, Ground Raster and Map Report.
 *
 *   node tools/map-builder/build.ts [--fetch] [--out public/packs] [--report map-report]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { FORMAT_VERSION } from '../../src/world/format.ts';
import type { PackManifest } from '../../src/world/load.ts';
import { drawMap } from './draw.ts';
import { fetchRaw } from './fetch.ts';
import { encodeRenderPack } from './glb.ts';
import { groundRaster } from './ground.ts';
import { parseLandmarks } from './landmarks.ts';
import { buildChunks } from './mesh.ts';
import { parseNeutralSites, parseUnplaced } from './neutral-sites.ts';
import { pickPage } from './pick.ts';
import { buildWorld } from './pipeline.ts';
import { readRaw, sha256 } from './raw.ts';
import { mapReport } from './report.ts';
import { placeProps } from './props.ts';

const { values } = parseArgs({
  options: {
    fetch: { type: 'boolean', default: false },
    raw: { type: 'string', default: 'data/raw' },
    landmarks: { type: 'string', default: 'data/landmarks.json' },
    'neutral-sites': { type: 'string', default: 'data/neutral-sites.json' },
    out: { type: 'string', default: 'public/packs' },
    report: { type: 'string', default: 'map-report' },
  },
});

if (values.fetch) await fetchRaw(values.raw);
const raw = readRaw(values.raw);
const overrides = parseLandmarks(readFileSync(values.landmarks, 'utf8'));
const neutralText = readFileSync(values['neutral-sites'], 'utf8');
const neutralSites = parseNeutralSites(neutralText);
const unplaced = parseUnplaced(neutralText);
const started = performance.now();
const build = buildWorld(raw, overrides, neutralSites);
const chunks = buildChunks(build.footprints, build.ways);
const props = placeProps({ ...build, spawns: build.world.spawns });
const packs = {
  'world-pack.bin': build.bytes,
  'render-pack.glb': await encodeRenderPack(chunks, props),
  'ground.webp': await groundRaster({ ...build, props }),
};

mkdirSync(values.out, { recursive: true });
const manifest: PackManifest = {
  format: FORMAT_VERSION,
  rawManifestSha256: raw.manifestSha256,
  packs: {},
};
for (const [file, bytes] of Object.entries(packs)) {
  manifest.packs[file] = { bytes: bytes.length, sha256: sha256(bytes) };
  writeFileSync(join(values.out, file), bytes);
}
writeFileSync(join(values.out, 'packs.json'), `${JSON.stringify(manifest, null, 2)}\n`);

mkdirSync(values.report, { recursive: true });
const market = build.places.find((place) => place.kind === 'market' && place.ring);
writeFileSync(
  join(values.report, 'map-report.md'),
  mapReport(build, raw.manifest, manifest.packs['world-pack.bin'], unplaced, {
    chunks,
    props,
    renderPack: manifest.packs['render-pack.glb'],
    groundRaster: manifest.packs['ground.webp'],
  }),
);
writeFileSync(join(values.report, 'pick.html'), pickPage(build, unplaced));
await drawMap(
  build,
  { x: 0, z: 0, side: 2040, scale: 1 },
  'Tamu Core, 2 × 2 km',
  join(values.report, 'map-top.png'),
);
await drawMap(
  build,
  { x: market?.x ?? 0, z: market?.z ?? 0, side: 600, scale: 3 },
  `${market?.name || 'Centre'}, 600 × 600 m`,
  join(values.report, 'map-detail.png'),
);
for (const [file, { bytes, sha256: hash }] of Object.entries(manifest.packs)) {
  console.log(`${file}: ${bytes} bytes, ${hash}`);
}
console.log(`Built in ${((performance.now() - started) / 1000).toFixed(1)} s`);
