// Precache assertions and size budgets for dist/ (AGENTS.md › Mobile budgets).
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const DIST = 'dist';
const PRECACHE_LIMIT = 7_000_000;
const FILE_LIMIT = 8 * 1024 * 1024;
const JS_GZIP_LIMIT = 300_000;
const PACK_LIMITS = [
  ['packs/world-pack.bin', 'World Pack', 1_000_000],
  ['packs/render-pack.glb', 'Render Pack', 4_000_000],
  ['packs/ground.webp', 'Ground Raster', 1_500_000],
];
const PACKS = [...PACK_LIMITS.map(([file]) => file), 'packs/packs.json'];
// Served from the network only: the service worker itself, the 404 page, CI screenshots and the HD Pack,
// which has its own budget and is downloaded only by those who choose HD 3D.
const NOT_PRECACHED = [/^sw\.js$/, /^workbox-[\w-]+\.js$/, /^404\.html$/, /^ci\//, /^hd-pack\//];
const HD_DIR = 'hd-pack/v1/';
const HD_LIMIT = 15_000_000;

const files = readdirSync(DIST, { recursive: true })
  .map((file) => String(file).replaceAll('\\', '/'))
  .filter((file) => statSync(join(DIST, file)).isFile());
const worker = readFileSync(join(DIST, 'sw.js'), 'utf8');
const precached = new Set([...worker.matchAll(/url:"([^"]+)"/g)].map((match) => match[1]));
const size = (file) => statSync(join(DIST, file)).size;

const problems = [];
// Workbox only warns when it skips a large file, so check every one.
for (const file of files) {
  const skip = NOT_PRECACHED.some((pattern) => pattern.test(file));
  if (!skip && !precached.has(file)) problems.push(`${file} is not precached`);
  if (size(file) > FILE_LIMIT) problems.push(`${file} is larger than 8 MiB`);
}
if (!existsSync(join(DIST, '404.html'))) problems.push('404.html is missing');
// Without the packs the game stops at "The map could not be loaded".
for (const pack of PACKS) {
  if (!precached.has(pack)) problems.push(`${pack} is missing; run npm run map before the build`);
}

const total = [...precached].reduce((sum, file) => sum + size(file), 0);
const packs = PACK_LIMITS.map(([file, name, limit]) => {
  const bytes = existsSync(join(DIST, file)) ? size(file) : 0;
  return { name, bytes, limit };
});
const script = files
  .filter((file) => file.endsWith('.js'))
  .reduce((sum, file) => sum + gzipSync(readFileSync(join(DIST, file))).length, 0);
if (total > PRECACHE_LIMIT) problems.push('precache is over budget');
if (script > JS_GZIP_LIMIT) problems.push('JavaScript is over budget');
for (const { name, bytes, limit } of packs) if (bytes > limit) problems.push(`${name} is over budget`);

// Every HD Pack file must be listed in its manifest with its exact size, and nothing else may be there.
const hdFiles = files.filter((file) => file.startsWith('hd-pack/'));
if (existsSync(join(DIST, HD_DIR, 'manifest.json'))) {
  const manifest = JSON.parse(readFileSync(join(DIST, HD_DIR, 'manifest.json'), 'utf8'));
  const listed = new Map(manifest.files.map(({ path, bytes }) => [`${HD_DIR}${path}`, bytes]));
  for (const [file, bytes] of listed) {
    if (!hdFiles.includes(file)) problems.push(`${file} is listed in the HD Pack manifest but missing`);
    else if (size(file) !== bytes) problems.push(`${file} does not have the size its manifest lists`);
  }
  for (const file of hdFiles) {
    if (file !== `${HD_DIR}manifest.json` && !listed.has(file)) {
      problems.push(`${file} is not in the HD Pack manifest`);
    }
  }
} else {
  problems.push('the HD Pack manifest is missing; run npm run hd-pack before the build');
}
const hdTotal = hdFiles.reduce((sum, file) => sum + size(file), 0);
if (hdTotal > HD_LIMIT) problems.push('HD Pack is over budget');

const kb = (bytes) => `${(bytes / 1000).toFixed(1)} KB`;
const report = [
  '| Budget | Size | Limit |',
  '|---|---|---|',
  `| Precache total (${precached.size} files) | ${kb(total)} | ${kb(PRECACHE_LIMIT)} |`,
  `| JavaScript, gzip | ${kb(script)} | ${kb(JS_GZIP_LIMIT)} |`,
  ...packs.map(({ name, bytes, limit }) => `| ${name} | ${kb(bytes)} | ${kb(limit)} |`),
  `| HD Pack, not precached (${hdFiles.length} files) | ${kb(hdTotal)} | ${kb(HD_LIMIT)} |`,
  ...problems.map((problem) => `\n- **Fail:** ${problem}`),
].join('\n');
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
process.exit(problems.length ? 1 : 0);
