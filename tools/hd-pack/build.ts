/**
 * Builds the HD Pack from its pinned sources: PBR texture sets as KTX2, the rigged soldier and its
 * lighter copy for the Bots, the owner's characters and Weapon models, the stand-in weapons, street things and
 * trees, the licences and the manifest. Every model is meshopt-compressed (compress.ts).
 * `npm run hd-pack` runs it; the "HD Pack" workflow commits what it writes under public/hd-pack/v2/.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { NodeIO, type Document, type Primitive } from '@gltf-transform/core';
import sharp from 'sharp';
import { BOTS, CHARACTER_DIR, characters, PLAYABLE } from './characters.ts';
import { compress } from './compress.ts';
import { closeKtx2, encodeKtx2 } from './ktx2.ts';
import { cross, dot, primitiveOf, prune, smooth, sub, thin, unit, type Vec } from './mesh.ts';
import { composedModels, MODEL_CREDITS } from './models.ts';
import { hash, OUT, pinned, sources } from './sources.ts';
import { props, PROPS } from './props.ts';
import { weapons } from './weapons.ts';

const VERSION = 2;
const TEXTURE_SIZE = 1024;

const linear = (byte: number) => {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/**
 * The colour of one ambientCG set, and its detail: the tangent-space normal x and y in red and green and the
 * roughness in blue. Both are square, so the game can stack them in an array, and bottom row first, since
 * texture v runs up the image as the normal map expects. Returns the mean linear albedo.
 */
async function textureSet(name: string, asset: string, sha256: string): Promise<number[]> {
  const zip = await pinned({ urls: [`https://ambientcg.com/get?file=${asset}_1K-JPG.zip`], sha256 }, `${asset}.zip`);
  const pixels = (map: string) =>
    sharp(execFileSync('unzip', ['-p', zip, `${asset}_1K-JPG_${map}.jpg`], { maxBuffer: 64 << 20 }))
      .resize(TEXTURE_SIZE, TEXTURE_SIZE, { fit: 'fill' })
      .flip()
      .ensureAlpha()
      .raw()
      .toBuffer();
  const [colour, normal, roughness] = await Promise.all(['Color', 'NormalGL', 'Roughness'].map(pixels));
  const detail = Buffer.from(normal);
  const sum = [0, 0, 0];
  for (let k = 0; k < detail.length; k += 4) {
    detail[k + 2] = roughness[k];
    for (let c = 0; c < 3; c++) sum[c] += linear(colour[k + c]);
  }
  const square = { width: TEXTURE_SIZE, height: TEXTURE_SIZE };
  await Promise.all(
    [
      ['color', colour, true] as const,
      ['detail', detail, false] as const,
    ].map(async ([map, data, srgb]) => {
      writeFileSync(join(OUT, 'textures', `${name}-${map}.ktx2`), await encodeKtx2({ data, srgb, ...square }));
    }),
  );
  return sum.map((total) => total / (TEXTURE_SIZE * TEXTURE_SIZE));
}

/** One vertex-coloured primitive out of many colour-only ones; `place` moves each position and normal. */
interface Part {
  primitive: Primitive;
  place: (position: Vec, normal: Vec) => [Vec, Vec];
}

function merge(doc: Document, parts: Part[], colours: Record<string, Paint>, rounded: boolean): Primitive {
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
      const [r, g, b, a = 1] = rgb;
      colour.set([r, g, b, a].map((c) => Math.round(c * 255)), v * 4);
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
  const smoothed = rounded ? smooth(positions, normals, index) : normals;
  return primitiveOf(doc, { positions, normals: smoothed, colour, joints: skinned ? joints : null, weights, index });
}

/** Linear red, green and blue, and for the Bots how much of their kind's tint the part takes. */
type Paint = readonly number[];
/** A teal field jacket unlike any Bot's, dark gear and a warm skin tone. */
const SOLDIER: Record<string, Paint> = {
  Swat: [0.035, 0.1, 0.1],
  Swat_Black: [0.022, 0.024, 0.022],
  Skin: [0.34, 0.17, 0.09],
  Visor: [0.02, 0.05, 0.08],
};
/** A khaki jacket, which takes each kind's tint, and black gear. */
const BOT: Record<string, Paint> = {
  Swat: [0.13, 0.11, 0.07, 1],
  Swat_Black: [0.02, 0.021, 0.025, 0],
  Skin: [0.3, 0.15, 0.08, 0],
  // The visor shows as a face, so a Bot reads as a person.
  Visor: [0.3, 0.15, 0.08, 0],
};
/**
 * Orange like Classic Bots' head band, so a Bot is picked out: round each upper arm, as a share of the way
 * from shoulder to elbow, and round the helmet, as a share of the head's height.
 */
const ACCENT: Paint = [0.69, 0.117, 0.014, 0];
const ARMBAND = { from: 0.15, to: 0.8 };
const HELMET_BAND = { from: 0.5, to: 0.72 };
/** Triangles of the Bots' lighter copy, so a full wave of 16 stays within the triangle budget. */
const BOT_TRIANGLES = 1_800;
const ANIMATIONS = ['Idle', 'Idle_Gun', 'Idle_Gun_Pointing', 'Walk', 'Run', 'Run_Shoot', 'Death'];

/** The character as one skinned mesh painted in `colours`. */
async function character(colours: Record<string, Paint>): Promise<Document> {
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
  const mesh = doc.createMesh('soldier').addPrimitive(merge(doc, parts, colours, true));
  nodes[0].setMesh(mesh).setName('soldier');
  for (const node of nodes.slice(1)) node.dispose();
  return doc;
}

/** Keeps the animations in `names`, under those names. */
function keep(doc: Document, names: string[]) {
  const root = doc.getRoot();
  for (const animation of root.listAnimations()) {
    const name = animation.getName().split('|').at(-1)!;
    if (names.includes(name)) animation.setName(name);
    else {
      for (const channel of animation.listChannels()) channel.dispose();
      for (const sampler of animation.listSamplers()) sampler.dispose();
      animation.dispose();
    }
  }
  const kept = root.listAnimations().map((animation) => animation.getName());
  const missing = names.filter((name) => !kept.includes(name));
  if (missing.length) throw new Error(`the character lacks ${missing.join(', ')}`);
}

async function soldier() {
  const doc = await character(SOLDIER);
  keep(doc, ANIMATIONS);
  prune(doc);
  await new NodeIO().write(join(OUT, 'models/soldier.glb'), doc);
}

/** Where a joint sits in the bind pose, from its inverse bind matrix. */
function jointAt(inverse: ArrayLike<number>, joint: number): Vec {
  const m = Array.from({ length: 16 }, (_, k) => inverse[joint * 16 + k]);
  const [a, b, c]: Vec[] = [0, 4, 8].map((k) => [m[k], m[k + 1], m[k + 2]]);
  const moved: Vec = [-m[12], -m[13], -m[14]];
  const det = dot(a, cross(b, c));
  return [dot(moved, cross(b, c)) / det, dot(a, cross(moved, c)) / det, dot(a, cross(b, moved)) / det];
}

/** Paints the bands round the upper arms and the helmet. */
function bands(doc: Document, primitive: Primitive) {
  const skin = doc.getRoot().listSkins()[0];
  const names = skin.listJoints().map((joint) => joint.getName());
  const inverse = skin.getInverseBindMatrices()!.getArray()!;
  const joint = (name: string) => {
    const at = names.indexOf(name);
    if (at < 0) throw new Error(`the character has no ${name} joint`);
    return { at, place: jointAt(inverse, at) };
  };
  const position = primitive.getAttribute('POSITION')!;
  const joints = primitive.getAttribute('JOINTS_0')!;
  const weights = primitive.getAttribute('WEIGHTS_0')!;
  const colour = primitive.getAttribute('COLOR_0')!;
  /** The vertices that follow `bone` more than any other. */
  const on = (bone: number) =>
    Array.from({ length: position.getCount() }, (_, i) => i).filter((i) => {
      const share = weights.getElement(i, [0, 0, 0, 0]);
      return joints.getElement(i, [0, 0, 0, 0])[share.indexOf(Math.max(...share))] === bone;
    });
  const along = (i: number, from: Vec, way: Vec) =>
    dot(sub(position.getElement(i, [0, 0, 0]) as Vec, from), way) / dot(way, way);
  for (const side of ['L', 'R']) {
    const upper = joint(`UpperArm.${side}`);
    const way = sub(joint(`LowerArm.${side}`).place, upper.place);
    for (const i of on(upper.at)) {
      const t = along(i, upper.place, way);
      if (t > ARMBAND.from && t < ARMBAND.to) colour.setElement(i, [...ACCENT]);
    }
  }
  const head = joint('Head');
  const up = sub(head.place, joint('Hips').place);
  const skull = on(head.at);
  const heights = skull.map((i) => along(i, head.place, up));
  const [low, high] = [Math.min(...heights), Math.max(...heights)];
  const gear = BOT.Swat_Black.slice(0, 3).map((c) => Math.round(c * 255));
  skull.forEach((i, n) => {
    const t = (heights[n] - low) / (high - low);
    const painted = colour.getElement(i, [0, 0, 0, 0]).slice(0, 3).map((c) => Math.round(c * 255));
    if (t > HELMET_BAND.from && t < HELMET_BAND.to && painted.join() === gear.join()) {
      colour.setElement(i, [...ACCENT]);
    }
  });
}

/** The Bots' soldier: lighter, without clips of its own, since it moves on the soldier's. */
async function bot() {
  const doc = await character(BOT);
  keep(doc, []);
  const mesh = doc.getRoot().listMeshes().find((m) => m.getName() === 'soldier')!;
  const [full] = mesh.listPrimitives();
  bands(doc, full);
  const light = await thin(doc, full, BOT_TRIANGLES);
  features(doc, light);
  mesh.removePrimitive(full).addPrimitive(light);
  full.dispose();
  prune(doc);
  await new NodeIO().write(join(OUT, 'models/bot.glb'), doc);
}

/**
 * Brows, eyes and a mouth on the face, added after thinning, which would take them away. Each is
 * [across, up, half width, half height] as shares of the face, then its colour.
 */
const FEATURES: [number, number, number, number, Paint][] = [
  [-0.4, 0.38, 0.2, 0.045, [0.02, 0.012, 0.008, 0]],
  [0.4, 0.38, 0.2, 0.045, [0.02, 0.012, 0.008, 0]],
  [-0.4, 0.14, 0.11, 0.09, [0.012, 0.008, 0.006, 0]],
  [0.4, 0.14, 0.11, 0.09, [0.012, 0.008, 0.006, 0]],
  [0, -0.45, 0.24, 0.045, [0.13, 0.045, 0.03, 0]],
];

function features(doc: Document, primitive: Primitive) {
  const skin = doc.getRoot().listSkins()[0];
  const names = skin.listJoints().map((joint) => joint.getName());
  const inverse = skin.getInverseBindMatrices()!.getArray()!;
  const head = names.indexOf('Head');
  const neck = jointAt(inverse, head);
  const up = unit(sub(neck, jointAt(inverse, names.indexOf('Hips'))));
  const position = primitive.getAttribute('POSITION')!;
  const joints = primitive.getAttribute('JOINTS_0')!;
  const colour = primitive.getAttribute('COLOR_0')!;
  const bytes = (rgb: Paint) => rgb.slice(0, 3).map((c) => Math.round(c * 255)).join();
  const face = Array.from({ length: position.getCount() }, (_, i) => i)
    .filter((i) => joints.getElement(i, [0, 0, 0, 0])[0] === head)
    .filter((i) => bytes(colour.getElement(i, [0, 0, 0, 0])) === bytes(BOT.Skin))
    .map((i) => position.getElement(i, [0, 0, 0]) as Vec);
  if (!face.length) throw new Error('the Bot has no face');
  const middle = face[0].map((_, k) => face.reduce((sum, p) => sum + p[k], 0) / face.length) as Vec;
  // Forward is where the face sits from the neck, less any height.
  const out = sub(middle, neck);
  const front = unit(sub(out, up.map((c) => c * dot(out, up)) as Vec));
  const side = cross(up, front);
  const reach = (way: Vec) => face.map((p) => dot(sub(p, middle), way));
  const [width, height] = [Math.max(...reach(side)), Math.max(...reach(up))];
  const depth = Math.max(...reach(front)) + width * 0.05;
  const at = (s: number, u: number): Vec =>
    middle.map((c, k) => c + side[k] * s * width + up[k] * u * height + front[k] * depth) as Vec;
  const corners = FEATURES.flatMap(([s, u, w, h]) =>
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => at(s + x * w, u + y * h)),
  );
  const count = position.getCount();
  const append = (name: string, values: (i: number) => number[]) => {
    const accessor = primitive.getAttribute(name)!;
    const old = accessor.getArray() as Float32Array;
    const grown = new (old.constructor as Float32ArrayConstructor)(old.length + corners.length * accessor.getElementSize());
    grown.set(old);
    accessor.setArray(grown);
    corners.forEach((_, i) => accessor.setElement(count + i, values(i)));
  };
  append('POSITION', (i) => corners[i]);
  append('NORMAL', () => front);
  append('COLOR_0', (i) => [...FEATURES[Math.floor(i / 4)][4]]);
  append('JOINTS_0', () => [head, 0, 0, 0]);
  append('WEIGHTS_0', () => [1, 0, 0, 0]);
  const indices = primitive.getIndices()!;
  const quads = FEATURES.flatMap((_, q) => [0, 1, 2, 0, 2, 3].map((k) => count + q * 4 + k));
  indices.setArray(new Uint16Array([...indices.getArray()!, ...quads]));
}

const modelPath = (source: string) => {
  const name = source.slice('props/'.length, -'.glb'.length);
  return `models/${PROPS[name].dir}/${name}.glb`;
};

function licences() {
  const { character: figure, textures } = sources;
  const lines = [
    'HD Pack assets.',
    '',
    `${[...PLAYABLE, ...BOTS].map((name) => `${CHARACTER_DIR}/${name}.glb`).join(', ')}: characters supplied by`,
    'the game owner, made with Tripo3D and rigged with a Mixamo skeleton. Not CC0.',
    '',
    `${Object.keys(sources.weapons).map((path) => `models/${path}`).join(', ')}:`,
    'weapon and throwable models supplied by the game owner, made with Tripo3D. Not CC0.',
    '',
    `${Object.keys(sources.props).map((path) => modelPath(path)).join(', ')}:`,
    'gear, air support, cover, vehicle, house, station, tree and tower models supplied by the game owner, made with Tripo3D.',
    'Not CC0.',
    '',
    'Everything else is Creative Commons Zero (CC0 1.0): no rights reserved.',
    'https://creativecommons.org/publicdomain/zero/1.0/',
    '',
    `models/soldier.glb, models/bot.glb: ${figure.name}. ${figure.page}`,
    ...MODEL_CREDITS.map(
      ([file, names]) => `${file}: ${names.map((name) => `${sources.models[name].name}. ${sources.models[name].page}`).join('; ')}`,
    ),
    ...Object.entries(textures).map(
      ([name, { asset }]) => `textures/${name}-*.ktx2: ${asset}, ambientCG. https://ambientcg.com/a/${asset}`,
    ),
  ];
  writeFileSync(join(OUT, 'LICENSES.txt'), `${lines.join('\n')}\n`);
}

/** Folders of models whose textures become KTX2. The Weapons keep JPEG: as KTX2 they would double the download. */
const KTX2 = ['characters', 'gear', 'air', 'props', 'vehicles', 'world'];

async function compressModels() {
  const models = readdirSync(join(OUT, 'models'), { recursive: true })
    .map((file) => String(file).replaceAll('\\', '/'))
    .filter((file) => file.endsWith('.glb'));
  await Promise.all(
    models.map((file) => {
      const [folder, name] = [file.split('/')[0], basename(file, '.glb')];
      return compress(join(OUT, 'models', file), { ktx2: KTX2.includes(folder), etc1s: PROPS[name]?.etc1s });
    }),
  );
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

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'textures'), { recursive: true });
mkdirSync(join(OUT, 'models'), { recursive: true });
const means: Record<string, number[]> = {};
for (const [name, { asset, sha256 }] of Object.entries(sources.textures)) {
  means[name] = await textureSet(name, asset, sha256);
}
writeFileSync(join(OUT, 'textures', 'means.json'), `${JSON.stringify(means)}\n`);
await soldier();
await bot();
await composedModels();
await characters();
await weapons();
await props();
await compressModels();
await closeKtx2();
licences();
manifest();
