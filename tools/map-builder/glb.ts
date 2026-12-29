/**
 * Writes the Render Pack: one mesh node per chunk with one unlit material, positions and linear vertex
 * colours, and one points node per chunk with its props.
 */
import { Document, Extension, NodeIO, type WriterContext } from '@gltf-transform/core';
import { chunkOf, CHUNKS_PER_SIDE } from '../../src/geo/areas.ts';
import { FIRST_STREET_THING, PROP } from '../../src/world/format.ts';
import type { Chunk } from './mesh.ts';
import type { Prop } from './props.ts';

const UNLIT = 'KHR_materials_unlit';

/** Marks every material unlit: Baked Lighting supplies all shading. */
class Unlit extends Extension {
  static override readonly EXTENSION_NAME = UNLIT;
  readonly extensionName = UNLIT;
  read() {
    return this;
  }
  write(context: WriterContext) {
    for (const material of context.jsonDoc.json.materials ?? []) material.extensions = { [UNLIT]: {} };
    return this;
  }
}

const chunkName = (prefix: string, chunk: number) =>
  `${prefix}-${chunk % CHUNKS_PER_SIDE}-${Math.floor(chunk / CHUNKS_PER_SIDE)}`;

/** The four bytes of a prop, as PROP describes them. */
export function propBytes({ kind, scale, tint, wire, heading = 0, variant = 0 }: Prop): number[] {
  const turn = (angle: number) => {
    const value = Math.round((angle / (Math.PI * 2)) * 65536) & 0xffff;
    return [value >> 8, value & 0xff];
  };
  if (kind >= FIRST_STREET_THING) return [kind, variant, ...turn(heading)];
  if (kind !== PROP.pole) return [kind, Math.round(scale * 100), tint, 0];
  if (!wire) return [kind, 0, 0, 0];
  return [kind, Math.round(wire.length * 4), ...turn(wire.angle)];
}

export async function encodeRenderPack(
  chunks: readonly Chunk[],
  props: readonly Prop[] = [],
): Promise<Uint8Array> {
  const document = new Document();
  document.createExtension(Unlit);
  const buffer = document.createBuffer();
  const material = document.createMaterial('city');
  const scene = document.createScene();
  const accessor = () => document.createAccessor().setBuffer(buffer);
  for (const { chunk, parts } of chunks) {
    const name = chunkName('chunk', chunk);
    const mesh = document.createMesh(name);
    for (const part of parts) {
      mesh.addPrimitive(
        document
          .createPrimitive()
          .setMaterial(material)
          .setAttribute('POSITION', accessor().setType('VEC3').setArray(new Float32Array(part.positions)))
          .setAttribute(
            'COLOR_0',
            // The 4th byte carries the surface code; the vertex is padded to 4 bytes either way.
            accessor().setType('VEC4').setNormalized(true).setArray(new Uint8Array(part.colours)),
          )
          .setIndices(accessor().setType('SCALAR').setArray(new Uint16Array(part.indices))),
      );
    }
    scene.addChild(document.createNode(name).setMesh(mesh));
  }
  const groups = new Map<number, Prop[]>();
  for (const prop of props) {
    const chunk = chunkOf(prop.x, prop.z);
    const group = groups.get(chunk) ?? [];
    groups.set(chunk, group);
    group.push(prop);
  }
  for (const [chunk, group] of [...groups].sort((a, b) => a[0] - b[0])) {
    const name = chunkName('props', chunk);
    const points = document
      .createPrimitive()
      .setMode(0)
      .setAttribute(
        'POSITION',
        accessor()
          .setType('VEC3')
          .setArray(new Float32Array(group.flatMap(({ x, z }) => [x, 0, z]))),
      )
      .setAttribute(
        '_PROP',
        accessor()
          .setType('VEC4')
          .setArray(new Uint8Array(group.flatMap(propBytes))),
      );
    scene.addChild(document.createNode(name).setMesh(document.createMesh(name).addPrimitive(points)));
  }
  return new NodeIO().registerExtensions([Unlit]).writeBinary(document);
}
