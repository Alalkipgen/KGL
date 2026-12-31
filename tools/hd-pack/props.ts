/**
 * The owner's gear, air support, cover, vehicle, house, station, tree and tower models: one static mesh and one
 * material each, welded and simplified to a phone's triangle budget, turned so the front faces +x, sized in
 * metres and standing on y = 0. Only the colour map is kept, small, as these fill little of the screen; a
 * `pbr` model keeps its normal and metallic-roughness maps too. Models that have no file here are left out of
 * the pack, and the game draws its stand-ins.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO, type Document, type Primitive } from '@gltf-transform/core';
import sharp from 'sharp';
import { simplify } from './characters.ts';
import { hash, OUT, sources } from './sources.ts';
import { joinParts, weld } from './weapons.ts';

interface Spec {
  dir: 'gear' | 'air' | 'props' | 'vehicles' | 'world';
  triangles: number;
  texture: 256 | 512 | 1024;
  /** Keeps the normal and metallic-roughness maps, for a landmark seen up close. */
  pbr?: boolean;
  /** Packs the textures as ETC1S, a much smaller download at full size. */
  etc1s?: boolean;
  /** Quarter turns anticlockwise, seen from above, that bring the front to +x. */
  turns?: -1 | 0 | 1 | 2;
  /** Metres along x (front to back), y and z after the turn; the axes not given scale with x, else y, z. */
  size: { x?: number; y?: number; z?: number };
  /** Triangles of a lighter copy seen from afar, kept as a second node. */
  far?: number;
  /** Lets the simplifier merge across seams, for meshes made of too many pieces to reach the budget. */
  seams?: boolean;
  /** Repaints the colour map in this colour's hue, keeping its light and dark, and rounds the shading. */
  leaf?: { r: number; g: number; b: number };
}

export const PROPS: Record<string, Spec> = {
  Medkit: { dir: 'gear', triangles: 2000, texture: 256, size: { x: 0.4 } },
  Armor: { dir: 'gear', triangles: 2000, texture: 256, size: { y: 0.55 } },
  AmmoCrate: { dir: 'gear', triangles: 2000, texture: 256, size: { x: 0.5 } },
  CoverWall: { dir: 'gear', triangles: 3000, texture: 512, size: { x: 2.8, y: 1.95 } },
  FighterJet: { dir: 'air', triangles: 7000, texture: 512, turns: 2, size: { x: 14 }, seams: true },
  UAV: { dir: 'air', triangles: 4000, texture: 256, size: { z: 1.6 } },
  SandbagBunker: { dir: 'props', triangles: 4500, texture: 512, turns: 1, size: { x: 4.2 } },
  Checkpoint: { dir: 'props', triangles: 4000, texture: 512, size: { x: 3.2 } },
  ConcreteBarrier: { dir: 'props', triangles: 1600, texture: 256, turns: 1, size: { x: 2.4, y: 1 } },
  OilDrum: { dir: 'props', triangles: 1400, texture: 256, size: { y: 0.9 } },
  Pickup: { dir: 'vehicles', triangles: 5000, texture: 512, turns: 1, size: { x: 5.1 }, far: 2200 },
  Kenbo125: { dir: 'vehicles', triangles: 4500, texture: 512, size: { x: 2 }, far: 2000 },
  HtawLarGyi: { dir: 'vehicles', triangles: 5000, texture: 512, turns: 2, size: { x: 4.2 }, far: 2200 },
  TamuStiltHouse: { dir: 'world', triangles: 7000, texture: 512, turns: 1, size: { z: 7.5 }, far: 3000 },
  TamuShophouse: { dir: 'world', triangles: 7000, texture: 512, turns: 1, size: { z: 8 }, far: 3000 },
  BananaTree: {
    dir: 'world',
    triangles: 3500,
    texture: 512,
    far: 700,
    size: { y: 3.8 },
    seams: true,
    leaf: { r: 105, g: 150, b: 45 },
  },
  TropicalTree: { dir: 'world', triangles: 4000, texture: 512, far: 2600, size: { y: 9.5 } },
  Watchtower: { dir: 'props', triangles: 20_806, texture: 1024, pbr: true, etc1s: true, far: 5000, size: { y: 7.2 } },
  TamuPoliceStation: {
    dir: 'world',
    triangles: 20_510,
    texture: 1024,
    pbr: true,
    etc1s: true,
    turns: 1,
    far: 6000,
    size: { z: 17 },
  },
};

/** Turns, sizes and stands the mesh: x and z centred on the origin, the lowest point at y = 0. */
function stand(primitive: Primitive, { turns = 0, size }: Spec) {
  const position = primitive.getAttribute('POSITION')!.getArray() as Float32Array;
  const normal = primitive.getAttribute('NORMAL')!.getArray() as Float32Array;
  const angle = (turns * Math.PI) / 2;
  const [cos, sin] = [Math.round(Math.cos(angle)), Math.round(Math.sin(angle))];
  for (const array of [position, normal]) {
    for (let i = 0; i < array.length; i += 3) {
      const [x, z] = [array[i], array[i + 2]];
      array[i] = x * cos + z * sin;
      array[i + 2] = z * cos - x * sin;
    }
  }
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  position.forEach((value, i) => {
    min[i % 3] = Math.min(min[i % 3], value);
    max[i % 3] = Math.max(max[i % 3], value);
  });
  const metres = [size.x, size.y, size.z];
  const given = metres.map((value, axis) => (value === undefined ? 0 : value / (max[axis] - min[axis])));
  const scale = given.map((own) => own || given[0] || given[1] || given[2]);
  const centre = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
  for (let i = 0; i < position.length; i += 3) {
    for (let k = 0; k < 3; k++) position[i + k] = (position[i + k] - centre[k]) * scale[k];
    const length = Math.hypot(normal[i] / scale[0], normal[i + 1] / scale[1], normal[i + 2] / scale[2]) || 1;
    for (let k = 0; k < 3; k++) normal[i + k] /= scale[k] * length;
  }
}

/** Gives every corner the average direction of the faces meeting there, so a crumpled leaf shades as one. */
function smooth(primitive: Primitive) {
  const position = primitive.getAttribute('POSITION')!.getArray()!;
  const normal = primitive.getAttribute('NORMAL')!.getArray() as Float32Array;
  const indices = primitive.getIndices()!.getArray()!;
  const key = (v: number) => `${position[v * 3]},${position[v * 3 + 1]},${position[v * 3 + 2]}`;
  const sums = new Map<string, number[]>();
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
    const edge = (to: number) => [0, 1, 2].map((k) => position[to * 3 + k] - position[a * 3 + k]);
    const [u, w] = [edge(b), edge(c)];
    const face = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const v of [a, b, c]) {
      const sum = sums.get(key(v)) ?? [0, 0, 0];
      // Faces wound the other way count too, turned to agree with those already summed.
      const sign = sum[0] * face[0] + sum[1] * face[1] + sum[2] * face[2] < 0 ? -1 : 1;
      sums.set(key(v), sum.map((value, k) => value + sign * face[k]));
    }
  }
  for (let v = 0; v < position.length / 3; v++) {
    const sum = sums.get(key(v));
    if (!sum) continue;
    const length = Math.hypot(...sum) || 1;
    for (let k = 0; k < 3; k++) normal[v * 3 + k] = sum[k] / length;
  }
}

/** A second node with the same material and fewer triangles, for when the model is far away. */
async function lighten(doc: Document, primitive: Primitive, name: string, { far, seams }: Spec) {
  const buffer = doc.getRoot().listBuffers()[0];
  const copy = doc.createPrimitive().setMaterial(primitive.getMaterial());
  const clone = (semantic: string) => primitive.getAttribute(semantic)!.clone().setBuffer(buffer);
  for (const semantic of primitive.listSemantics()) copy.setAttribute(semantic, clone(semantic));
  copy.setIndices(primitive.getIndices()!.clone().setBuffer(buffer));
  // Merging across seams tears flat walls and body panels, so only the models that need it use it.
  await simplify(copy, far!, seams ? ['Permissive'] : []);
  // Set back on the ground, should simplifying have taken the lowest points.
  const position = copy.getAttribute('POSITION')!.getArray() as Float32Array;
  let floor = Infinity;
  for (let i = 1; i < position.length; i += 3) floor = Math.min(floor, position[i]);
  for (let i = 1; i < position.length; i += 3) position[i] -= floor;
  const mesh = doc.createMesh(name).addPrimitive(copy);
  doc.getRoot().listScenes()[0].addChild(doc.createNode(name).setMesh(mesh));
}

async function optimise(name: string, data: Uint8Array): Promise<Uint8Array> {
  const spec = PROPS[name];
  const io = new NodeIO();
  const doc = await io.readBinary(data);
  const root = doc.getRoot();
  if (root.listSkins().length) throw new Error(`${name} is not a static mesh`);
  const parts = () => root.listMeshes().flatMap((mesh) => mesh.listPrimitives());
  if (parts().length > 1) await joinParts(doc, 1024);
  const [primitive] = parts();
  weld(primitive);
  await simplify(primitive, spec.triangles, spec.seams ? ['Permissive'] : []);
  stand(primitive, spec);
  if (spec.leaf) smooth(primitive);
  const material = primitive.getMaterial()!;
  material.setOcclusionTexture(null);
  if (!spec.pbr) {
    material.setNormalTexture(null).setMetallicRoughnessTexture(null);
    material.setMetallicFactor(0).setRoughnessFactor(0.85);
  }
  const maps = [material.getBaseColorTexture(), material.getNormalTexture(), material.getMetallicRoughnessTexture()];
  const node = root.listNodes().find((node) => node.getMesh()?.listPrimitives().includes(primitive))!;
  node.setName(name).getMesh()!.setName(name);
  if (spec.far) await lighten(doc, primitive, `${name}_far`, spec);
  for (const texture of root.listTextures()) {
    if (!maps.includes(texture)) {
      texture.dispose();
      continue;
    }
    // Lossless here; compress.ts makes it KTX2 once.
    const image = sharp(texture.getImage()!).resize(spec.texture, spec.texture, { fit: 'fill' });
    if (spec.leaf) image.blur(2).linear(0.45, 62).tint(spec.leaf);
    const bytes = await image.removeAlpha().png().toBuffer();
    texture.setImage(new Uint8Array(bytes)).setMimeType('image/png');
  }
  return io.writeBinary(doc);
}

export async function props() {
  for (const [path, sha256] of Object.entries(sources.props)) {
    const name = path.slice('props/'.length, -'.glb'.length);
    const data = readFileSync(join('tools/hd-pack', path));
    if (hash(data) !== sha256) throw new Error(`${path} has SHA-256 ${hash(data)}, not ${sha256}`);
    const folder = join(OUT, 'models', PROPS[name].dir);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, `${name}.glb`), await optimise(name, data));
  }
}
