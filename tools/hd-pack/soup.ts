/** Loose coloured triangles, for composing the HD Pack's weapons, street things and trees out of CC0 parts. */
import { NodeIO, type Document, type Material } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { cross, dot, sub, unit, type Vec } from './mesh.ts';

export type Rgba = [number, number, number, number];
export type Uv = [number, number];

/** What the painter is told about each source vertex; colours are linear. */
export interface Corner {
  material: string;
  node: string;
  rgb: Vec;
  position: Vec;
}

export const linear = (hex: number): Vec => {
  const channel = (shift: number) => {
    const c = ((hex >> shift) & 255) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [channel(16), channel(8), channel(0)];
};

/** Paint with how glossy it is, 0 matt to 254/255; 1 marks paint that takes the thing's own colour. */
export const gloss = (rgb: Vec, shine: number): Rgba => [...rgb, Math.min(shine, 254 / 255)];
export const TINT: Rgba = [1, 1, 1, 1];

export class Soup {
  positions: Vec[] = [];
  normals: Vec[] = [];
  colours: Rgba[] = [];
  uvs: Uv[] = [];
  indices: number[] = [];

  vertex(position: Vec, normal: Vec, colour: Rgba, uv: Uv = [0, 0]): number {
    this.positions.push(position);
    this.normals.push(normal);
    this.colours.push(colour);
    this.uvs.push(uv);
    return this.positions.length - 1;
  }

  triangles() {
    return this.indices.length / 3;
  }

  add(...others: Soup[]): this {
    for (const other of others) {
      const first = this.positions.length;
      other.positions.forEach((p, i) => this.vertex([...p], [...other.normals[i]], [...other.colours[i]], [...other.uvs[i]]));
      this.indices.push(...other.indices.map((i) => first + i));
    }
    return this;
  }

  bounds() {
    const min: Vec = [Infinity, Infinity, Infinity];
    const max: Vec = [-Infinity, -Infinity, -Infinity];
    for (const p of this.positions) {
      for (let c = 0; c < 3; c++) {
        min[c] = Math.min(min[c], p[c]);
        max[c] = Math.max(max[c], p[c]);
      }
    }
    return { min, max, size: sub(max, min) };
  }

  /** A turn or another map that keeps lengths, so normals turn with it. */
  turn(map: (v: Vec) => Vec): this {
    this.positions = this.positions.map(map);
    this.normals = this.normals.map((n) => unit(map(n)));
    return this;
  }

  scale([x, y, z]: Vec): this {
    this.positions = this.positions.map((p) => [p[0] * x, p[1] * y, p[2] * z]);
    this.normals = this.normals.map((n) => unit([n[0] / x, n[1] / y, n[2] / z]));
    return this;
  }

  move([x, y, z]: Vec): this {
    this.positions = this.positions.map((p) => [p[0] + x, p[1] + y, p[2] + z]);
    return this;
  }

  /** Stands on the ground, its footprint centred on the origin. */
  grounded(): this {
    const { min, max } = this.bounds();
    return this.move([-(min[0] + max[0]) / 2, -min[1], -(min[2] + max[2]) / 2]);
  }

  /** Grounded and stretched to `size` metres. */
  fit([x, y, z]: Vec): this {
    const { size } = this.grounded().bounds();
    return this.scale([x / size[0], y / size[1], z / size[2]]);
  }

  private corner(i: number) {
    const round = (values: number[], by: number) => values.map((v) => Math.round(v * by)).join(',');
    return `${round(this.positions[i], 1e4)}|${round(this.colours[i], 255)}|${round(this.uvs[i], 1e4)}`;
  }

  /** Corners at one place with one colour and texture point become one. */
  private welded() {
    const out = new Soup();
    const found = new Map<string, number>();
    const to = this.positions.map((p, i) => {
      const key = this.corner(i);
      let v = found.get(key);
      if (v === undefined) found.set(key, (v = out.vertex(p, this.normals[i], this.colours[i], this.uvs[i])));
      return v;
    });
    out.indices = this.indices.map((i) => to[i]);
    return out;
  }

  /** Welded and simplified to about `triangles`. */
  async simplify(triangles: number): Promise<Soup> {
    await MeshoptSimplifier.ready;
    const soup = this.welded();
    if (soup.triangles() <= triangles) return soup;
    const places = new Float32Array(soup.positions.flat());
    const attributes = new Float32Array(soup.colours.flatMap((c, i) => [c[0], c[1], c[2], ...soup.uvs[i]]));
    const [index] = MeshoptSimplifier.simplifyWithAttributes(
      new Uint32Array(soup.indices),
      places,
      3,
      attributes,
      5,
      [1, 1, 1, 0.5, 0.5],
      null,
      triangles * 3,
      1,
    );
    const out = new Soup();
    const used = new Map<number, number>();
    out.indices = Array.from(index, (v) => {
      let u = used.get(v);
      if (u === undefined) used.set(v, (u = out.vertex(soup.positions[v], soup.normals[v], soup.colours[v], soup.uvs[v])));
      return u;
    });
    return out;
  }

  /** Normals from the faces, shared across faces that meet within `cos`, so hard edges stay hard. */
  creased(cos = 0.6): Soup {
    const soup = this.welded();
    const out = new Soup();
    const groups = new Map<number, { facing: Vec; sum: Vec; vertex: number }[]>();
    for (let k = 0; k < soup.indices.length; k += 3) {
      const face = soup.indices.slice(k, k + 3);
      const [a, b, c] = face.map((v) => soup.positions[v]);
      const area = cross(sub(b, a), sub(c, a));
      const facing = unit(area);
      for (const v of face) {
        const list = groups.get(v) ?? [];
        groups.set(v, list);
        let group = list.find((g) => dot(g.facing, facing) > cos);
        if (!group) {
          group = { facing, sum: [0, 0, 0], vertex: out.vertex(soup.positions[v], facing, soup.colours[v], soup.uvs[v]) };
          list.push(group);
        }
        for (let axis = 0; axis < 3; axis++) group.sum[axis] += area[axis];
        out.indices.push(group.vertex);
      }
    }
    for (const list of groups.values()) for (const g of list) out.normals[g.vertex] = unit(g.sum);
    return out;
  }

  /** Adds this as a node named `name`, with texture points only for textured models. */
  write(doc: Document, name: string, material: Material, textured = false) {
    const buffer = doc.getRoot().listBuffers()[0];
    const accessor = (type: 'VEC2' | 'VEC3' | 'VEC4' | 'SCALAR', array: Float32Array | Uint8Array | Uint16Array | Uint32Array) =>
      doc.createAccessor().setType(type).setArray(array as Float32Array<ArrayBuffer>).setBuffer(buffer);
    const count = this.positions.length;
    const primitive = doc
      .createPrimitive()
      .setMaterial(material)
      .setAttribute('POSITION', accessor('VEC3', new Float32Array(this.positions.flat())))
      .setAttribute('NORMAL', accessor('VEC3', new Float32Array(this.normals.flat())))
      .setAttribute(
        'COLOR_0',
        accessor('VEC4', Uint8Array.from(this.colours.flat(), (c) => Math.round(Math.min(1, Math.max(0, c)) * 255))).setNormalized(true),
      )
      .setIndices(accessor('SCALAR', count < 65_535 ? new Uint16Array(this.indices) : new Uint32Array(this.indices)));
    if (textured) primitive.setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(this.uvs.flat())));
    const mesh = doc.createMesh(name).addPrimitive(primitive);
    doc.getRoot().listScenes()[0].addChild(doc.createNode(name).setMesh(mesh));
  }
}

/** The triangles of one source model, each vertex painted by `paint`, which may leave a primitive out. */
export async function read(path: string, paint: (corner: Corner) => Rgba | null): Promise<Soup> {
  const doc = await new NodeIO().read(path);
  const soup = new Soup();
  const images = new Map<object, { data: Buffer; width: number; height: number }>();
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    const world = ([x, y, z]: Vec, w: number): Vec => [
      m[0] * x + m[4] * y + m[8] * z + m[12] * w,
      m[1] * x + m[5] * y + m[9] * z + m[13] * w,
      m[2] * x + m[6] * y + m[10] * z + m[14] * w,
    ];
    for (const primitive of mesh.listPrimitives()) {
      const material = primitive.getMaterial()!;
      const texture = material.getBaseColorTexture();
      let image = texture ? images.get(texture) : undefined;
      if (texture && !image) {
        const { data, info } = await sharp(Buffer.from(texture.getImage()!)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        images.set(texture, (image = { data, width: info.width, height: info.height }));
      }
      const factor = material.getBaseColorFactor();
      const position = primitive.getAttribute('POSITION')!;
      const normal = primitive.getAttribute('NORMAL')!;
      const uv = primitive.getAttribute('TEXCOORD_0');
      const first = soup.positions.length;
      const corners: number[] = [];
      let skipped = false;
      for (let i = 0; i < position.getCount() && !skipped; i++) {
        const p = world(position.getElement(i, [0, 0, 0]) as Vec, 1);
        const at = (uv ? uv.getElement(i, [0, 0]) : [0, 0]) as Uv;
        let rgb: Vec = [factor[0], factor[1], factor[2]];
        if (image) {
          const clamp = (v: number, size: number) => Math.min(size - 1, Math.floor((v - Math.floor(v)) * size));
          const o = (clamp(at[1], image.height) * image.width + clamp(at[0], image.width)) * 4;
          const sample = linear((image.data[o] << 16) | (image.data[o + 1] << 8) | image.data[o + 2]);
          rgb = [rgb[0] * sample[0], rgb[1] * sample[1], rgb[2] * sample[2]];
        }
        const colour = paint({ material: material.getName(), node: node.getName(), rgb, position: p });
        if (colour) corners.push(soup.vertex(p, unit(world(normal.getElement(i, [0, 0, 0]) as Vec, 0)), colour, at));
        else skipped = true;
      }
      if (skipped) continue;
      const index = primitive.getIndices();
      const n = index ? index.getCount() : position.getCount();
      for (let i = 0; i < n; i++) soup.indices.push(first + (index ? index.getScalar(i) : i));
    }
  }
  return soup;
}
