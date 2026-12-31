/**
 * The owner's Mixamo-rigged characters. The four playable ones keep every triangle, since only one is on
 * screen at a time. The three Bot ones are simplified so a full wave stays cheap to draw: whole vertices are
 * dropped, so the joints and weights that remain are the authored ones. compress.ts then turns every
 * character's textures into KTX2 from these originals.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO, type Document, type Primitive, type TypedArray } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';
import { hash, OUT, sources } from './sources.ts';

const FROM = 'tools/hd-pack/characters';
export const CHARACTER_DIR = 'models/characters';
export const PLAYABLE = ['John', 'Peter', 'Samuel', 'DeDee'];
export const BOTS = ['BotA', 'BotB', 'BotC'];
/** Triangles of a Bot's copy. */
const BOT_TRIANGLES = 7_000;
/** How much a turned normal or a slid texture counts against moving a surface. */
const NORMAL_WEIGHT = 0.5;
const UV_WEIGHT = 1;

function source(name: string): Uint8Array {
  const data = readFileSync(join(FROM, `${name}.glb`));
  const sha256 = sources.characters[name];
  if (hash(data) !== sha256) throw new Error(`${name}.glb has SHA-256 ${hash(data)}, not ${sha256}`);
  return data;
}

/** Simplifies `primitive` in place to about `triangles` and drops the vertices left unused. */
export async function simplify(
  primitive: Primitive,
  triangles: number,
  flags?: Parameters<typeof MeshoptSimplifier.simplifyWithAttributes>[9],
) {
  await MeshoptSimplifier.ready;
  const array = (name: string) => primitive.getAttribute(name)!.getArray()!;
  const position = array('POSITION') as Float32Array;
  const normal = array('NORMAL');
  const uv = array('TEXCOORD_0');
  const count = position.length / 3;
  const attributes = new Float32Array(count * 5);
  for (let i = 0; i < count; i++) {
    attributes.set(normal.subarray(i * 3, i * 3 + 3), i * 5);
    attributes.set(uv.subarray(i * 2, i * 2 + 2), i * 5 + 3);
  }
  const weights = [NORMAL_WEIGHT, NORMAL_WEIGHT, NORMAL_WEIGHT, UV_WEIGHT, UV_WEIGHT];
  const indices = Uint32Array.from(primitive.getIndices()!.getArray()!);
  const [simple] = MeshoptSimplifier.simplifyWithAttributes(
    indices,
    position,
    3,
    attributes,
    5,
    weights,
    null,
    Math.min(triangles * 3, indices.length),
    1,
    flags,
  );
  const used = new Map<number, number>();
  const index = Uint16Array.from(simple, (v) => {
    if (!used.has(v)) used.set(v, used.size);
    return used.get(v)!;
  });
  for (const semantic of primitive.listSemantics()) {
    const accessor = primitive.getAttribute(semantic)!;
    const old = accessor.getArray()!;
    const size = accessor.getElementSize();
    const kept = new (old.constructor as new (length: number) => TypedArray)(used.size * size);
    for (const [from, to] of used) kept.set(old.subarray(from * size, from * size + size), to * size);
    accessor.setArray(kept);
  }
  primitive.getIndices()!.setArray(index);
}

/**
 * A joint outside the Mixamo skeleton, such as an auto-rigger's `neutral_bone`, is never posed, so a vertex
 * weighted to it would stay behind as a spike. Gives each such vertex the joints and weights of a vertex at
 * the same place that has none, and returns how many it moved.
 */
export function rebindStrays(doc: Document): number {
  let moved = 0;
  for (const node of doc.getRoot().listNodes()) {
    const skin = node.getSkin();
    if (!skin) continue;
    const posed = skin.listJoints().map((joint) => joint.getName().startsWith('mixamorig'));
    for (const primitive of node.getMesh()!.listPrimitives()) {
      const position = primitive.getAttribute('POSITION')!;
      const joints = primitive.getAttribute('JOINTS_0')!;
      const weights = primitive.getAttribute('WEIGHTS_0')!;
      const stray = (v: number) =>
        weights.getElement(v, []).some((weight, k) => weight > 0 && !posed[joints.getElement(v, [])[k]]);
      const at = (v: number) => position.getElement(v, []).join();
      const strays = Array.from({ length: position.getCount() }, (_, v) => v).filter(stray);
      if (!strays.length) continue;
      const sound = new Map<string, number>();
      for (let v = 0; v < position.getCount(); v++) if (!stray(v)) sound.set(at(v), v);
      for (const v of strays) {
        const twin = sound.get(at(v));
        if (twin === undefined) throw new Error(`Vertex ${v} is weighted only to unposed joints`);
        joints.setElement(v, joints.getElement(twin, []));
        weights.setElement(v, weights.getElement(twin, []));
        moved++;
      }
    }
  }
  return moved;
}

export async function characters() {
  mkdirSync(join(OUT, CHARACTER_DIR), { recursive: true });
  const to = (name: string) => join(OUT, CHARACTER_DIR, `${name}.glb`);
  const io = new NodeIO();
  for (const name of PLAYABLE) {
    const data = source(name);
    const doc = await io.readBinary(data);
    // Kept byte for byte unless a stray vertex has to move.
    writeFileSync(to(name), rebindStrays(doc) ? await io.writeBinary(doc) : data);
  }
  for (const name of BOTS) {
    const doc = await io.readBinary(source(name));
    const [primitive] = doc.getRoot().listMeshes()[0].listPrimitives();
    await simplify(primitive, BOT_TRIANGLES);
    writeFileSync(to(name), await io.writeBinary(doc));
  }
}
