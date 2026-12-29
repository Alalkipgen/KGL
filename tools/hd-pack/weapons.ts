/**
 * The owner's Weapon and throwable models: static meshes, welded and simplified to a phone's triangle
 * budget, with their textures kept as JPEG. A model that has no file here is left out of the pack, and the
 * game draws its stand-in.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { NodeIO, type Primitive } from '@gltf-transform/core';
import sharp from 'sharp';
import { simplify } from './characters.ts';
import { hash, OUT, sources } from './sources.ts';

export const WEAPON_DIR = 'models/weapons';
/** Triangles of the sidearms, the long weapons and the throwables. */
const TRIANGLES = { sidearm: 2_500, long: 5_000, throwable: 1_400 };
const SIDEARMS = ['Knife', 'Pistol', 'Magnum'];
const THROWABLES = ['Frag', 'Molotov', 'Smoke'];
/** Firearms fill the view in first person; a throwable never does. */
const TEXTURE = { firearm: 1024, throwable: 512 };

/** One vertex for each distinct position, normal and texture coordinate. */
function weld(primitive: Primitive) {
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
  const primitives = root.listMeshes().flatMap((mesh) => mesh.listPrimitives());
  if (primitives.length !== 1 || root.listSkins().length) throw new Error(`${path} is not one static mesh`);
  weld(primitives[0]);
  const thrown = THROWABLES.includes(name);
  const kind = thrown ? 'throwable' : SIDEARMS.includes(name) ? 'sidearm' : 'long';
  await simplify(primitives[0], TRIANGLES[kind]);
  const size = thrown ? TEXTURE.throwable : TEXTURE.firearm;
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
