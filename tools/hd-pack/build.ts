/**
 * Builds the HD Pack from its pinned CC0 sources: PBR texture sets as WebP, the rigged soldier and the
 * rifle merged into one primitive each, lighter copies of both for the Bots, the licences and the manifest.
 * `npm run hd-pack` runs it; the "HD Pack" workflow commits what it writes under public/hd-pack/v1/.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NodeIO, type Document, type Primitive } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';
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

interface Arrays {
  positions: Float32Array;
  normals: Float32Array;
  colour: Uint8Array;
  joints: Uint8Array | null;
  weights: Uint8Array;
  index: Uint32Array;
}

/** A primitive of those vertex arrays, in the game's one figure material. */
function primitiveOf(doc: Document, { positions, normals, colour, joints, weights, index }: Arrays): Primitive {
  const buffer = doc.getRoot().listBuffers()[0];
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
  const count = positions.length / 3;
  const primitive = doc
    .createPrimitive()
    .setMaterial(material)
    .setAttribute('POSITION', accessor('position', positions, 'VEC3'))
    .setAttribute('NORMAL', accessor('normal', normals, 'VEC3'))
    .setAttribute('COLOR_0', accessor('colour', colour, 'VEC4').setNormalized(true))
    .setIndices(accessor('index', count < 65_535 ? new Uint16Array(index) : index, 'SCALAR'));
  if (joints) {
    primitive
      .setAttribute('JOINTS_0', accessor('joints', joints, 'VEC4'))
      .setAttribute('WEIGHTS_0', accessor('weights', weights, 'VEC4').setNormalized(true));
  }
  return primitive;
}

/**
 * A lighter copy for the Bots: corners at the same place with the same colour are welded, the mesh is
 * simplified to about `triangles` and its normals are taken again from the faces. The two sides of a thin
 * shell, such as the visor, stay apart, or their normals would cancel and show black.
 */
async function thin(doc: Document, primitive: Primitive, triangles: number): Promise<Primitive> {
  await MeshoptSimplifier.ready;
  const from = (name: string) => primitive.getAttribute(name)?.getArray() ?? null;
  const position = from('POSITION') as Float32Array;
  const facing = from('NORMAL') as Float32Array;
  const colour = from('COLOR_0') as Uint8Array;
  const joints = from('JOINTS_0') as Uint8Array | null;
  const weights = from('WEIGHTS_0') as Uint8Array | null;
  const corners = primitive.getIndices()!.getArray()!;
  const welded = new Map<string, number[]>();
  const kept: number[] = [];
  const first = Array.from({ length: position.length / 3 }, (_, i) => {
    const key = [...position.subarray(i * 3, i * 3 + 3)].map((v) => Math.round(v * 1e5)).join(',');
    const painted = `${key}|${colour.subarray(i * 4, i * 4 + 4).join(',')}`;
    let group = welded.get(painted);
    if (!group) welded.set(painted, (group = []));
    const normal = (at: number) => [...facing.subarray(at * 3, at * 3 + 3)] as Vec;
    let v = group.find((k) => dot(normal(kept[k]), normal(i)) > 0);
    if (v === undefined) {
      group.push((v = kept.length));
      kept.push(i);
    }
    return v;
  });
  const places = new Float32Array(kept.flatMap((i) => [...position.subarray(i * 3, i * 3 + 3)]));
  const tones = new Float32Array(kept.flatMap((i) => [...colour.subarray(i * 4, i * 4 + 3)].map((c) => c / 255)));
  const all = Uint32Array.from(corners, (i) => first[i]);
  const [simple] = MeshoptSimplifier.simplifyWithAttributes(all, places, 3, tones, 3, [1, 1, 1], null, triangles * 3, 1);
  const used = new Map<number, number>();
  const index = Uint32Array.from(simple, (v) => {
    if (!used.has(v)) used.set(v, used.size);
    return used.get(v)!;
  });
  const source = [...used.keys()].map((v) => kept[v]);
  const pick = <T extends Float32Array | Uint8Array>(array: T, size: number, out: T) => {
    source.forEach((i, v) => out.set(array.subarray(i * size, i * size + size), v * size));
    return out;
  };
  const positions = pick(position, 3, new Float32Array(source.length * 3));
  const sums = Array.from({ length: source.length }, (): Vec => [0, 0, 0]);
  for (let k = 0; k < index.length; k += 3) {
    const face = [index[k], index[k + 1], index[k + 2]];
    const [a, b, c] = face.map((v) => [...positions.subarray(v * 3, v * 3 + 3)] as Vec);
    const normal = cross(sub(b, a), sub(c, a));
    for (const v of face) normal.forEach((n, axis) => (sums[v][axis] += n));
  }
  return primitiveOf(doc, {
    positions,
    normals: new Float32Array(sums.flatMap(unit)),
    colour: pick(colour, 4, new Uint8Array(source.length * 4)),
    joints: joints && pick(joints, 4, new Uint8Array(source.length * 4)),
    weights: weights ? pick(weights, 4, new Uint8Array(source.length * 4)) : new Uint8Array(0),
    index,
  });
}

/** Drops whatever nothing but the document itself holds, so it is not written out. */
function prune(doc: Document) {
  const root = doc.getRoot();
  for (const mesh of root.listMeshes()) {
    if (mesh.listParents().length > 1) continue;
    for (const primitive of mesh.listPrimitives()) primitive.dispose();
    mesh.dispose();
  }
  for (const skin of root.listSkins()) if (skin.listParents().length <= 1) skin.dispose();
  for (const material of root.listMaterials()) if (material.listParents().length <= 1) material.dispose();
  for (const accessor of root.listAccessors()) if (accessor.listParents().length <= 1) accessor.dispose();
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
/** Triangles of the lighter copies, so a full wave of 16 Bots stays within the triangle budget. */
const BOT_TRIANGLES = 1_800;
const BOT_RIFLE_TRIANGLES = 350;
const RIFLE: Record<string, Paint> = {
  Wood: [0.17, 0.065, 0.022],
  DarkWood: [0.09, 0.035, 0.015],
  Black: [0.012, 0.012, 0.014],
  DarkMetal: [0.035, 0.037, 0.042],
  Metal: [0.11, 0.115, 0.12],
};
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
  const [full] = mesh.listPrimitives();
  mesh.removePrimitive(full).addPrimitive(await thin(doc, full, BOT_RIFLE_TRIANGLES));
  full.dispose();
  prune(doc);
  await io.write(join(OUT, 'models/bot-rifle.glb'), doc);
}

function licences() {
  const { character: figure, rifle: gun, textures } = sources;
  const lines = [
    'HD Pack assets. All are Creative Commons Zero (CC0 1.0): no rights reserved.',
    'https://creativecommons.org/publicdomain/zero/1.0/',
    '',
    `models/soldier.glb, models/bot.glb: ${figure.name}. ${figure.page}`,
    `models/rifle.glb, models/bot-rifle.glb: ${gun.name}. ${gun.page}`,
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
await bot();
await rifle();
licences();
manifest();