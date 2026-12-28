/** Writes the Render Pack: one node per chunk, one unlit material, positions and linear vertex colours. */
import { Document, Extension, NodeIO, type WriterContext } from '@gltf-transform/core';
import { CHUNKS_PER_SIDE } from '../../src/geo/areas.ts';
import type { Chunk } from './mesh.ts';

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

export async function encodeRenderPack(chunks: readonly Chunk[]): Promise<Uint8Array> {
  const document = new Document();
  document.createExtension(Unlit);
  const buffer = document.createBuffer();
  const material = document.createMaterial('city');
  const scene = document.createScene();
  const accessor = () => document.createAccessor().setBuffer(buffer);
  for (const { chunk, parts } of chunks) {
    const name = `chunk-${chunk % CHUNKS_PER_SIDE}-${Math.floor(chunk / CHUNKS_PER_SIDE)}`;
    const mesh = document.createMesh(name);
    for (const part of parts) {
      mesh.addPrimitive(
        document
          .createPrimitive()
          .setMaterial(material)
          .setAttribute('POSITION', accessor().setType('VEC3').setArray(new Float32Array(part.positions)))
          .setAttribute(
            'COLOR_0',
            accessor().setType('VEC3').setNormalized(true).setArray(new Uint8Array(part.colours)),
          )
          .setIndices(accessor().setType('SCALAR').setArray(new Uint16Array(part.indices))),
      );
    }
    scene.addChild(document.createNode(name).setMesh(mesh));
  }
  return new NodeIO().registerExtensions([Unlit]).writeBinary(document);
}
