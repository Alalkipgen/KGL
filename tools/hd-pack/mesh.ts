/** Mesh helpers of the HD Pack builder: vectors, smooth normals, the figure primitive and thinning. */
import type { Document, Primitive } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';

export type Vec = [number, number, number];
export const sub = ([a, b, c]: Vec, [x, y, z]: Vec): Vec => [a - x, b - y, c - z];
export const dot = ([a, b, c]: Vec, [x, y, z]: Vec) => a * x + b * y + c * z;
export const cross = ([a, b, c]: Vec, [x, y, z]: Vec): Vec => [b * z - c * y, c * x - a * z, a * y - b * x];
export const unit = (v: Vec): Vec => {
  const length = Math.hypot(...v) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
};

/**
 * Normals smoothed across faces that meet at less than about 60°, so the figure reads rounded instead of
 * faceted while its hard edges stay.
 */
export function smooth(positions: Float32Array, normals: Float32Array, indices: Uint32Array) {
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

export interface Arrays {
  positions: Float32Array;
  normals: Float32Array;
  colour: Uint8Array;
  joints: Uint8Array | null;
  weights: Uint8Array;
  index: Uint32Array;
}

/** A primitive of those vertex arrays, in the game's one figure material. */
export function primitiveOf(doc: Document, { positions, normals, colour, joints, weights, index }: Arrays): Primitive {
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
export async function thin(doc: Document, primitive: Primitive, triangles: number): Promise<Primitive> {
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
export function prune(doc: Document) {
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

