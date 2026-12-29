/**
 * Builds the HD Pack from its pinned CC0 sources: PBR texture sets as WebP, the rigged soldier and the
 * rifle merged into one primitive each, the licences and the manifest. `npm run hd-pack` runs it; the
 * "HD Pack" workflow commits what it writes under public/hd-pack/v1/.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NodeIO, type Document, type Primitive } from '@gltf-transform/core';
import sharp from 'sharp';

const VERSION = 1;
const OUT = 'public/hd-pack/v1';
const CACHE = join(tmpdir(), 'kgl-hd-sources');
const TEXTURE_SIZE = 512;
const AGENT = 'KGL-HD-Pack-Builder (+https://github.com/Alalkipgen/KGL)';

interface Source {
  name: string;
  page: string;
  /** Tried in order. */
  urls?: string[];
  /** Beside this builder, as base64. */
  file?: string;
  sha256: string;
}
interface Sources {
  character: Source;
  rifle: Source;
  textures: Record<string, { asset: string; sha256: string }>;
}

const sources = JSON.parse(readFileSync('tools/hd-pack/sources.json', 'utf8')) as Sources;
const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

/** A few tries, naming this builder, since asset hosts may turn an unnamed client away. */
async function download(url: string): Promise<Uint8Array> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { headers: { 'user-agent': AGENT } });
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 2_000));
    }
  }
}

/** The source named `name`, from its stored copy or the first URL that serves it, refused unless it matches. */
async function pinned({ urls = [], file, sha256 }: Pick<Source, 'urls' | 'file' | 'sha256'>, name: string) {
  const path = join(CACHE, name);
  if (existsSync(path) && hash(readFileSync(path)) === sha256) return path;
  const tried = file
    ? [async () => Buffer.from(readFileSync(new URL(file, import.meta.url), 'utf8'), 'base64')]
    : urls.map((url) => () => download(url));
  let failure: unknown = new Error(`${name} has no source`);
  for (const from of tried) {
    try {
      const data = await from();
      if (hash(data) !== sha256) throw new Error(`${name} has SHA-256 ${hash(data)}, not ${sha256}`);
      writeFileSync(path, data);
      return path;
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

/** albedo, normal and roughness of one ambientCG set, square so the game can stack them in an array. */
async function textureSet(name: string, asset: string, sha256: string) {
  const zip = await pinned({ urls: [`https://ambientcg.com/get?file=${asset}_1K-JPG.zip`], sha256 }, `${asset}.zip`);
  const jpg = (map: string) =>
    sharp(execFileSync('unzip', ['-p', zip, `${asset}_1K-JPG_${map}.jpg`], { maxBuffer: 64 << 20 })).resize(
      TEXTURE_SIZE,
      TEXTURE_SIZE,
      { fit: 'fill' },
    );
  const to = (map: string) => join(OUT, 'textures', `${name}-${map}.webp`);
  await jpg('Color').webp({ quality: 80, effort: 6 }).toFile(to('color'));
  // Smart subsampling keeps the two slopes of a normal map apart in lossy WebP.
  await jpg('NormalGL').webp({ quality: 90, smartSubsample: true, effort: 6 }).toFile(to('normal'));
  await jpg('Roughness').grayscale().webp({ quality: 75, effort: 6 }).toFile(to('roughness'));
}

type Vec = [number, number, number];
const sub = ([a, b, c]: Vec, [x, y, z]: Vec): Vec => [a - x, b - y, c - z];
const dot = ([a, b, c]: Vec, [x, y, z]: Vec) => a * x + b * y + c * z;
const cross = ([a, b, c]: Vec, [x, y, z]: Vec): Vec => [b * z - c * y, c * x - a * z, a * y - b * x];
const unit = (v: Vec): Vec => {
  const length = Math.hypot(...v) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
};

/**
 * Normals smoothed across faces that meet at less than about 60°, so the figure reads rounded instead of
 * faceted while its hard edges stay.
 */
function smooth(positions: Float32Array, normals: Float32Array, indices: Uint32Array) {
  const at = (i: number): Vec => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
  const keys = Array.from({ length: positions.length / 3 }, (_, i) =>
    at(i)
      .map((v) => Math.round(v * 1e7))
      .join(','),
  );
  const faces = new Map<string, { normal: Vec; angle: number }[]>();
  for (let k = 0; k < indices.length; k += 3) {
    const corners = [indices[k], indices[k + 1], indices[k + 2]];
    const [a, b, c] = corners.map(at);
    const normal = unit(cross(sub(b, a), sub(c, a)));
    corners.forEach((v, n) => {
      const here = at(v);
      const u = unit(sub(at(corners[(n + 1) % 3]), here));
      const w = unit(sub(at(corners[(n + 2) % 3]), here));
      const angle = Math.acos(Math.max(-1, Math.min(1, dot(u, w))));
      const list = faces.get(keys[v]) ?? [];
      list.push({ normal, angle });
      faces.set(keys[v], list);
    });
  }
  return new Float32Array(
    keys.flatMap((key, i) => {
      const own: Vec = [normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]];
      const sum: Vec = [0, 0, 0];
      for (const { normal, angle } of faces.get(key) ?? []) {
        if (dot(normal, own) < 0.5) continue;
        for (let c = 0; c < 3; c++) sum[c] += normal[c] * angle;
      }
      return Math.hypot(...sum) ? unit(sum) : own;
    }),
  );
}

/** One vertex-coloured primitive out of many colour-only ones; `place` moves each position and normal. */
interface Part {
  primitive: Primitive;
  place: (position: Vec, normal: Vec) => [Vec, Vec];
}

function merge(doc: Document, parts: Part[], colours: Record<string, Vec>, rounded: boolean): Primitive {
  const buffer = doc.getRoot().listBuffers()[0];
  const skinned = parts[0].primitive.getAttribute('JOINTS_0') !== null;
  const count = parts.reduce((sum, p) => sum + p.primitive.getAttribute('POSITION')!.getCount(), 0);
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const colour = new Uint8Array(count * 4);
  const joints = new Uint8Array(count * 4);
  const weights = new Uint8Array(count * 4);
  const indices: number[] = [];
  let v = 0;
  for (const { primitive, place } of parts) {
    const material = primitive.getMaterial()!.getName();
    const rgb = colours[material];
    if (!rgb) throw new Error(`no colour for material ${material}`);
    const position = primitive.getAttribute('POSITION')!;
    const normal = primitive.getAttribute('NORMAL')!;
    const first = v;
    for (let i = 0; i < position.getCount(); i++, v++) {
      const [p, n] = place(position.getElement(i, [0, 0, 0]) as Vec, normal.getElement(i, [0, 0, 0]) as Vec);
      positions.set(p, v * 3);
      normals.set(n, v * 3);
      colour.set([...rgb.map((c) => Math.round(c * 255)), 255], v * 4);
      if (!skinned) continue;
      joints.set(primitive.getAttribute('JOINTS_0')!.getElement(i, [0, 0, 0, 0]), v * 4);
      // Whole bytes that still add up to one: the rounding error goes to the largest weight.
      const share = primitive.getAttribute('WEIGHTS_0')!.getElement(i, [0, 0, 0, 0]);
      const bytes = share.map((w) => Math.round(w * 255));
      bytes[share.indexOf(Math.max(...share))] += 255 - bytes.reduce((sum, b) => sum + b, 0);
      weights.set(bytes, v * 4);
    }
    const index = primitive.getIndices()!;
    for (let i = 0; i < index.getCount(); i++) indices.push(first + index.getScalar(i));
  }
  const index = new Uint32Array(indices);
  const accessor = (name: string, array: ArrayBufferView, type: 'VEC3' | 'VEC4' | 'SCALAR') =>
    doc
      .createAccessor(name)
      .setType(type)
      .setArray(array as Float32Array<ArrayBuffer>)
      .setBuffer(buffer);
  const material = doc
    .createMaterial('hd')
    .setBaseColorFactor([1, 1, 1, 1])
    .setRoughnessFactor(0.72)
    .setMetallicFactor(0.05);
  const merged = doc
    .createPrimitive()
    .setMaterial(material)
    .setAttribute('POSITION', accessor('position', positions, 'VEC3'))
    .setAttribute('NORMAL', accessor('normal', rounded ? smooth(positions, normals, index) : normals, 'VEC3'))
    .setAttribute('COLOR_0', accessor('colour', colour, 'VEC4').setNormalized(true))
    .setIndices(accessor('index', count < 65_535 ? new Uint16Array(index) : index, 'SCALAR'));
  if (skinned) {
    merged
      .setAttribute('JOINTS_0', accessor('joints', joints, 'VEC4'))
      .setAttribute('WEIGHTS_0', accessor('weights', weights, 'VEC4').setNormalized(true));
  }
  return merged;
}

/** Drops whatever nothing but the document itself holds, so it is not written out. */
function prune(doc: Document) {
  const root = doc.getRoot();
  for (const list of [root.listMeshes(), root.listSkins()]) {
    for (const item of list) if (item.listParents().length <= 1) item.dispose();
  }
  for (const material of root.listMaterials()) if (material.listParents().length <= 1) material.dispose();
  for (const accessor of root.listAccessors()) if (accessor.listParents().length <= 1) accessor.dispose();
}

/** Linear colours: a teal field jacket unlike any Bot's, dark gear and a warm skin tone. */
const SOLDIER: Record<string, Vec> = {
  Swat: [0.035, 0.1, 0.1],
  Swat_Black: [0.022, 0.024, 0.022],
  Skin: [0.34, 0.17, 0.09],
  Visor: [0.02, 0.05, 0.08],
};
const RIFLE: Record<string, Vec> = {
  Wood: [0.17, 0.065, 0.022],
  DarkWood: [0.09, 0.035, 0.015],
  Black: [0.012, 0.012, 0.014],
  DarkMetal: [0.035, 0.037, 0.042],
  Metal: [0.11, 0.115, 0.12],
};
const ANIMATIONS = ['Idle', 'Idle_Gun', 'Idle_Gun_Pointing', 'Walk', 'Run', 'Run_Shoot', 'Death'];

async function soldier() {
  const io = new NodeIO();
  const doc = await io.read(await pinned(sources.character, 'soldier.glb'));
  const root = doc.getRoot();
  const nodes = root.listNodes().filter((node) => node.getMesh() && node.getSkin());
  // The merge keeps one skin, so all must bind the same joints the same way.
  const bind = (node: (typeof nodes)[number]) => {
    const skin = node.getSkin()!;
    return JSON.stringify([
      skin.listJoints().map((joint) => joint.getName()),
      Array.from(skin.getInverseBindMatrices()!.getArray()!),
    ]);
  };
  if (nodes.some((node) => bind(node) !== bind(nodes[0]))) throw new Error('the skins differ');
  const parts = nodes.flatMap((node) =>
    node
      .getMesh()!
      .listPrimitives()
      .map((primitive): Part => ({ primitive, place: (p, n) => [p, n] })),
  );
  const mesh = doc.createMesh('soldier').addPrimitive(merge(doc, parts, SOLDIER, true));
  nodes[0].setMesh(mesh).setName('soldier');
  for (const node of nodes.slice(1)) node.dispose();
  for (const animation of root.listAnimations()) {
    const name = animation.getName().split('|').at(-1)!;
    if (ANIMATIONS.includes(name)) animation.setName(name);
    else {
      for (const channel of animation.listChannels()) channel.dispose();
      for (const sampler of animation.listSamplers()) sampler.dispose();
      animation.dispose();
    }
  }
  const kept = root.listAnimations().map((animation) => animation.getName());
  const missing = ANIMATIONS.filter((name) => !kept.includes(name));
  if (missing.length) throw new Error(`the character lacks ${missing.join(', ')}`);
  prune(doc);
  await io.write(join(OUT, 'models/soldier.glb'), doc);
}

/** Metres from the butt to the muzzle. */
const RIFLE_LENGTH = 0.87;
/** Where the right hand holds the source model, in its own units: the pistol grip. */
const GRIP: Vec = [0.05, 0.1, 0];

/** The rifle in metres, its grip at the origin, its muzzle towards −z. */
async function rifle() {
  const io = new NodeIO();
  const doc = await io.read(await pinned(sources.rifle, 'rifle.glb'));
  const root = doc.getRoot();
  const nodes = root.listNodes().filter((node) => node.getMesh());
  const world = (m: readonly number[], [x, y, z]: Vec, w: number): Vec => [
    m[0] * x + m[4] * y + m[8] * z + m[12] * w,
    m[1] * x + m[5] * y + m[9] * z + m[13] * w,
    m[2] * x + m[6] * y + m[10] * z + m[14] * w,
  ];
  const xs = nodes.flatMap((node) => {
    const m = node.getWorldMatrix();
    return node
      .getMesh()!
      .listPrimitives()
      .flatMap((primitive) => {
        const position = primitive.getAttribute('POSITION')!;
        return Array.from({ length: position.getCount() }, (_, i) => world(m, position.getElement(i, [0, 0, 0]) as Vec, 1)[0]);
      });
  });
  const scale = RIFLE_LENGTH / (Math.max(...xs) - Math.min(...xs));
  // The barrel runs along +x in the source: turn it to −z, keeping the right side to the right.
  const turn = ([x, y, z]: Vec): Vec => [z, y, -x];
  const parts = nodes.flatMap((node) => {
    const m = node.getWorldMatrix();
    return node
      .getMesh()!
      .listPrimitives()
      .map((primitive): Part => ({
        primitive,
        place: (p, n) => [
          turn(sub(world(m, p, 1), GRIP)).map((v) => v * scale) as Vec,
          turn(unit(world(m, n, 0))),
        ],
      }));
  });
  const mesh = doc.createMesh('rifle').addPrimitive(merge(doc, parts, RIFLE, false));
  for (const node of root.listNodes()) node.dispose();
  const scene = root.listScenes()[0];
  scene.addChild(doc.createNode('rifle').setMesh(mesh));
  prune(doc);
  await io.write(join(OUT, 'models/rifle.glb'), doc);
}

function licences() {
  const { character, rifle: gun, textures } = sources;
  const lines = [
    'HD Pack assets. All are Creative Commons Zero (CC0 1.0): no rights reserved.',
    'https://creativecommons.org/publicdomain/zero/1.0/',
    '',
    `models/soldier.glb: ${character.name}. ${character.page}`,
    `models/rifle.glb: ${gun.name}. ${gun.page}`,
    ...Object.entries(textures).map(
      ([name, { asset }]) => `textures/${name}-*.webp: ${asset}, ambientCG. https://ambientcg.com/a/${asset}`,
    ),
  ];
  writeFileSync(join(OUT, 'LICENSES.txt'), `${lines.join('\n')}\n`);
}

function manifest() {
  const files = readdirSync(OUT, { recursive: true })
    .map((file) => String(file).replaceAll('\\', '/'))
    .filter((file) => file !== 'manifest.json' && statSync(join(OUT, file)).isFile())
    .sort()
    .map((path) => {
      const data = readFileSync(join(OUT, path));
      return { path, bytes: data.byteLength, sha256: hash(data) };
    });
  const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
  writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify({ version: VERSION, bytes, files }, null, 2)}\n`);
  console.log(`HD Pack: ${files.length} files, ${(bytes / 1000).toFixed(0)} KB`);
}

mkdirSync(CACHE, { recursive: true });
rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'textures'), { recursive: true });
mkdirSync(join(OUT, 'models'), { recursive: true });
for (const [name, { asset, sha256 }] of Object.entries(sources.textures)) {
  await textureSet(name, asset, sha256);
}
await soldier();
await rifle();
licences();
manifest();