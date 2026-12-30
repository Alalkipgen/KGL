/**
 * The owner's Weapon and throwable models: static meshes, welded and simplified to a phone's triangle
 * budget, with their textures kept as JPEG. A model that has no file here is left out of the pack, and the
 * game draws its stand-in.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { NodeIO, type Document, type Primitive } from '@gltf-transform/core';
import sharp from 'sharp';
import { simplify } from './characters.ts';
import { hash, OUT, sources } from './sources.ts';

export const WEAPON_DIR = 'models/weapons';
/** Triangles of the sidearms, the long weapons and the throwables. */
const TRIANGLES = { sidearm: 2_500, long: 5_000, throwable: 1_400 };
/** Triangles of a model exported in parts: many texture seams, and it tears when simplified much further. */
const IN_PARTS = 12_000;
const SIDEARMS = ['Knife', 'Pistol', 'Magnum'];
const THROWABLES = ['Frag', 'Molotov', 'Smoke'];
/** Firearms fill the view in first person; a throwable never does. */
const TEXTURE = { firearm: 1024, throwable: 512 };
/** Atlas pixels around each part's tile that repeat its edge, so smaller mipmaps do not mix the tiles. */
const GUTTER = 4;

/** Corners for square tiles of `sides` pixels in a square of `size`, set in rows; undefined if they overflow. */
function place(sides: number[], size: number) {
  const corners: [number, number][] = [];
  let [x, y, row] = [0, 0, 0];
  for (const i of [...sides.keys()].sort((a, b) => sides[b] - sides[a])) {
    const tile = sides[i] + 2 * GUTTER;
    if (x + tile > size) [x, y, row] = [0, y + row, 0];
    if (x + tile > size || y + tile > size) return undefined;
    corners[i] = [x + GUTTER, y + GUTTER];
    x += tile;
    row = Math.max(row, tile);
  }
  return corners;
}

function area(primitive: Primitive) {
  const position = primitive.getAttribute('POSITION')!.getArray()!;
  const indices = primitive.getIndices()!.getArray()!;
  const corner = (i: number, axis: number) => position[indices[i] * 3 + axis];
  let sum = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b] = [1, 2].map((k) => [0, 1, 2].map((axis) => corner(i + k, axis) - corner(i, axis)));
    sum += Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) / 2;
  }
  return sum;
}

/**
 * Joins a model exported in parts, each with its own textures, into one mesh with one colour and one normal
 * atlas of `size` pixels, where each part's tile is as large as its surface asks.
 */
export async function joinParts(doc: Document, size: number) {
  const root = doc.getRoot();
  const parts = root.listNodes().flatMap((node) => {
    if (node.getWorldMatrix().some((value, i) => Math.abs(value - (i % 5 ? 0 : 1)) > 1e-6)) {
      throw new Error('a part is moved from the origin');
    }
    return node.getMesh()?.listPrimitives() ?? [];
  });
  const roots = parts.map((part) => Math.sqrt(area(part)));
  let sides: number[] = [];
  let corners: [number, number][] | undefined;
  for (let scale = (2 * size) / Math.max(...roots); !corners; scale *= 0.98) {
    sides = roots.map((side) => Math.max(8, Math.floor(side * scale)));
    corners = place(sides, size);
  }

  const atlas = async (image: (part: Primitive) => Uint8Array | null | undefined, background: string) => {
    const tiles = await Promise.all(
      parts.map(async (part, i) => {
        const source = image(part);
        if (!source) throw new Error('a part lacks a texture');
        const tile = sharp(source).removeAlpha().resize(sides[i], sides[i], { fit: 'fill' });
        const edged = tile.extend({ top: GUTTER, bottom: GUTTER, left: GUTTER, right: GUTTER, extendWith: 'copy' });
        const [left, top] = corners![i].map((at) => at - GUTTER);
        return { input: await edged.png().toBuffer(), left, top };
      }),
    );
    const canvas = sharp({ create: { width: size, height: size, channels: 3, background } });
    return new Uint8Array(await canvas.composite(tiles).png().toBuffer());
  };
  const colour = await atlas((part) => part.getMaterial()?.getBaseColorTexture()?.getImage(), '#000000');
  const normals = await atlas((part) => part.getMaterial()?.getNormalTexture()?.getImage(), '#8080ff');

  const joined: Record<string, number[]> = { POSITION: [], NORMAL: [], TEXCOORD_0: [] };
  const indices: number[] = [];
  parts.forEach((part, i) => {
    const first = joined.POSITION.length / 3;
    for (const semantic of ['POSITION', 'NORMAL']) {
      for (const value of part.getAttribute(semantic)!.getArray()!) joined[semantic].push(value);
    }
    part
      .getAttribute('TEXCOORD_0')!
      .getArray()!
      .forEach((value, at) => {
        if (value < -0.001 || value > 1.001) throw new Error('a part repeats its texture');
        joined.TEXCOORD_0.push((corners![i][at % 2] + value * sides[i]) / size);
      });
    for (const index of part.getIndices()!.getArray()!) indices.push(first + index);
  });

  const [kept] = parts;
  const material = kept.getMaterial()!;
  material.getBaseColorTexture()!.setImage(colour).setMimeType('image/png');
  material.getNormalTexture()!.setImage(normals).setMimeType('image/png');
  for (const [semantic, values] of Object.entries(joined)) {
    kept.getAttribute(semantic)!.setArray(new Float32Array(values));
  }
  kept.getIndices()!.setArray(new Uint32Array(indices));
  const node = root.listNodes().find((node) => node.getMesh()?.listPrimitives().includes(kept))!;
  root.listScenes()[0].addChild(node);
  for (const other of root.listNodes()) if (other !== node) other.dispose();
  for (const other of root.listMeshes()) if (other !== node.getMesh()) other.dispose();
  for (const other of root.listMaterials()) if (other !== material) other.dispose();
  for (const spare of [...root.listAccessors(), ...root.listTextures()]) {
    if (spare.listParents().every((parent) => parent === root)) spare.dispose();
  }
}

/** One vertex for each distinct position, normal and texture coordinate. */
export function weld(primitive: Primitive) {
  const attributes = primitive.listSemantics().map((semantic) => primitive.getAttribute(semantic)!);
  const count = attributes[0].getCount();
  const seen = new Map<string, number>();
  const to = new Uint32Array(count);
  const kept: number[] = [];
  const element: number[] = [];
  for (let v = 0; v < count; v++) {
    const key = attributes.map((a) => a.getElement(v, element).slice(0, a.getElementSize()).join()).join('|');
    let at = seen.get(key);
    if (at === undefined) {
      seen.set(key, (at = kept.length));
      kept.push(v);
    }
    to[v] = at;
  }
  for (const accessor of attributes) {
    const old = accessor.getArray()!;
    const size = accessor.getElementSize();
    const next = new (old.constructor as Float32ArrayConstructor)(kept.length * size);
    kept.forEach((from, i) => next.set(old.subarray(from * size, from * size + size), i * size));
    accessor.setArray(next);
  }
  const indices = primitive.getIndices()!;
  indices.setArray(Uint32Array.from(indices.getArray()!, (v) => to[v]));
}

async function optimise(path: string, data: Uint8Array): Promise<Uint8Array> {
  const name = basename(path, '.glb');
  const io = new NodeIO();
  const doc = await io.readBinary(data);
  const root = doc.getRoot();
  if (root.listSkins().length) throw new Error(`${path} is not a static mesh`);
  const thrown = THROWABLES.includes(name);
  const kind = thrown ? 'throwable' : SIDEARMS.includes(name) ? 'sidearm' : 'long';
  const size = thrown ? TEXTURE.throwable : TEXTURE.firearm;
  const parts = root.listMeshes().flatMap((mesh) => mesh.listPrimitives());
  const triangles = (part: Primitive) => part.getIndices()!.getCount() / 3;
  const target = parts.length > 1 ? IN_PARTS : TRIANGLES[kind];
  const share = target / parts.reduce((sum, part) => sum + triangles(part), 0);
  for (const part of parts) {
    weld(part);
    await simplify(part, parts.length > 1 ? Math.floor(triangles(part) * share) : target);
  }
  if (parts.length > 1) {
    await joinParts(doc, size);
    // Joined into one mesh with one atlas, it comes down as far as its texture seams allow. Collapsing across
    // them would reach a long Weapon's budget, but smears the texture.
    const [joined] = root.listMeshes().flatMap((mesh) => mesh.listPrimitives());
    weld(joined);
    await simplify(joined, TRIANGLES.long);
  }
  const colour = new Set(root.listMaterials().map((material) => material.getBaseColorTexture()));
  for (const texture of root.listTextures()) {
    // Full chroma keeps the two slopes of a normal map, and roughness from metalness, apart.
    const jpeg = sharp(texture.getImage()!)
      .resize(size, size, { fit: 'fill' })
      .jpeg({ quality: colour.has(texture) ? 80 : 86, chromaSubsampling: colour.has(texture) ? '4:2:0' : '4:4:4' });
    texture.setImage(new Uint8Array(await jpeg.toBuffer())).setMimeType('image/jpeg');
  }
  return io.writeBinary(doc);
}

export async function weapons() {
  mkdirSync(join(OUT, WEAPON_DIR), { recursive: true });
  for (const [path, sha256] of Object.entries(sources.weapons)) {
    const data = readFileSync(join('tools/hd-pack', path));
    if (hash(data) !== sha256) throw new Error(`${path} has SHA-256 ${hash(data)}, not ${sha256}`);
    writeFileSync(join(OUT, WEAPON_DIR, basename(path)), await optimise(path, data));
  }
}
