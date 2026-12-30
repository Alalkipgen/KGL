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
// which has its own budget and is downloaded into the Cache API when HD 3D first starts.
const NOT_PRECACHED = [/^sw\.js$/, /^workbox-[\w-]+\.js$/, /^404\.html$/, /^ci\//, /^hd-pack\//];
const HD_DIR = 'hd-pack/v1/';
const HD_LIMIT = 60_000_000;
// Cloudflare Pages Free refuses files of 25 MiB or more.
const HD_FILE_LIMIT = 25 * 1024 * 1024;
// Textures decoded on the GPU, four bytes a texel with mipmaps; shadow maps and HDR targets take the rest
// of the 250 MB that iPhone Safari can be trusted with.
const HD_TEXTURE_LIMIT = 215_000_000;
// Of the character models' textures, only the one Playable Character chosen is on the GPU.
const PLAYABLE = /\/(John|Peter|Samuel)\.glb$/;
// Of the Weapon models, only the one in the player's hands keeps its full textures on the GPU. The Bots'
// Weapons and the throwables are copies of SMALL_TEXTURE pixels (src/render/hd/arsenal.ts).
const WEAPON = /\/models\/weapons\//;
const THROWN = /\/(Frag|Molotov|Smoke)\.glb$/;
const COPIED = /\/(MA1|Type81|AK|LMG|Sniper|SMG|Frag|Molotov|Smoke)\.glb$/;
const SMALL_TEXTURE = 256;

const files = readdirSync(DIST, { recursive: true })
  .map((file) => String(file).replaceAll('\\', '/'))
  .filter((file) => statSync(join(DIST, file)).isFile());
const worker = readFileSync(join(DIST, 'sw.js'), 'utf8');
const precached = new Set([...worker.matchAll(/url:"([^"]+)"/g)].map((match) => match[1]));
const size = (file) => statSync(join(DIST, file)).size;

/** Width and height of a PNG, JPEG or WebP image. */
function dimensions(data) {
  if (data.toString('latin1', 1, 4) === 'PNG') return [data.readUInt32BE(16), data.readUInt32BE(20)];
  if (data.readUInt16BE(0) === 0xffd8) {
    // The size is in the frame header, after the other segments.
    let at = 2;
    while (data[at + 1] < 0xc0 || data[at + 1] > 0xc2) at += 2 + data.readUInt16BE(at + 2);
    return [data.readUInt16BE(at + 7), data.readUInt16BE(at + 5)];
  }
  const chunk = data.toString('latin1', 12, 16);
  if (chunk === 'VP8 ') return [data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff];
  if (chunk === 'VP8L') {
    const bits = data.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  return [data.readUIntLE(24, 3) + 1, data.readUIntLE(27, 3) + 1];
}

/** The images packed inside a binary glTF. */
function embedded(data) {
  const length = data.readUInt32LE(12);
  const { images = [], bufferViews = [] } = JSON.parse(data.toString('utf8', 20, 20 + length));
  const binary = 20 + length + 8;
  return images.map(({ bufferView }) => {
    const { byteOffset = 0, byteLength } = bufferViews[bufferView];
    return data.subarray(binary + byteOffset, binary + byteOffset + byteLength);
  });
}

/** Bytes an image takes on the GPU with its mipmaps. */
const texels = ([width, height]) => Math.round((width * height * 4 * 4) / 3);

const problems = [];
// Workbox only warns when it skips a large file, so check every one.
for (const file of files) {
  const skip = NOT_PRECACHED.some((pattern) => pattern.test(file));
  if (!skip && !precached.has(file)) problems.push(`${file} is not precached`);
  if (file.startsWith('hd-pack/')) {
    if (size(file) >= HD_FILE_LIMIT) problems.push(`${file} is 25 MiB or larger`);
  } else if (size(file) > FILE_LIMIT) problems.push(`${file} is larger than 8 MiB`);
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
const read = (file) => readFileSync(join(DIST, file));
const sum = (sizes) => sizes.reduce((total, bytes) => total + bytes, 0);
const models = hdFiles
  .filter((file) => file.endsWith('.glb'))
  .map((file) => {
    const images = embedded(read(file));
    return { file, images: images.length, bytes: sum(images.map((image) => texels(dimensions(image)))) };
  });
/** The most of `those` there can be at once, when only one is ever on the GPU. */
const largest = (those) => Math.max(0, ...those.map(({ bytes }) => bytes));
const decoded =
  sum(hdFiles.filter((file) => /\.(png|webp)$/.test(file)).map((file) => texels(dimensions(read(file))))) +
  sum(models.filter(({ file }) => !PLAYABLE.test(file) && !WEAPON.test(file)).map(({ bytes }) => bytes)) +
  largest(models.filter(({ file }) => PLAYABLE.test(file))) +
  largest(models.filter(({ file }) => WEAPON.test(file) && !THROWN.test(file))) +
  sum(
    models
      .filter(({ file }) => WEAPON.test(file) && COPIED.test(file))
      .map(({ images }) => images * texels([SMALL_TEXTURE, SMALL_TEXTURE])),
  );
if (decoded > HD_TEXTURE_LIMIT) problems.push('HD Pack textures are over budget once decoded');

const kb = (bytes) => `${(bytes / 1000).toFixed(1)} KB`;
const report = [
  '| Budget | Size | Limit |',
  '|---|---|---|',
  `| Precache total (${precached.size} files) | ${kb(total)} | ${kb(PRECACHE_LIMIT)} |`,
  `| JavaScript, gzip | ${kb(script)} | ${kb(JS_GZIP_LIMIT)} |`,
  ...packs.map(({ name, bytes, limit }) => `| ${name} | ${kb(bytes)} | ${kb(limit)} |`),
  `| HD Pack, not precached (${hdFiles.length} files) | ${kb(hdTotal)} | ${kb(HD_LIMIT)} |`,
  `| HD textures decoded on the GPU | ${kb(decoded)} | ${kb(HD_TEXTURE_LIMIT)} |`,
  ...problems.map((problem) => `\n- **Fail:** ${problem}`),
].join('\n');
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
process.exit(problems.length ? 1 : 0);
