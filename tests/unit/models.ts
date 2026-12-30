/** The pack's models for Node tests, read as the game reads them but for their images, which Node cannot decode. */
import { readFileSync } from 'node:fs';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { parseModel, type Loaders } from '../../src/render/hd/loader.ts';

const loaders = { models: new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), anisotropy: 1 } as Loaders;

/** `path` is under the pack's models folder. */
export function packModel(path: string) {
  const data = readFileSync(`public/hd-pack/v2/models/${path}`);
  const length = data.readUInt32LE(12);
  const json = JSON.parse(data.toString('utf8', 20, 20 + length));
  delete json.images;
  delete json.textures;
  delete json.samplers;
  for (const key of ['extensionsUsed', 'extensionsRequired']) {
    json[key] = json[key]?.filter((name: string) => name !== 'KHR_texture_basisu');
  }
  for (const material of json.materials ?? []) {
    delete material.normalTexture;
    delete material.pbrMetallicRoughness?.baseColorTexture;
    delete material.pbrMetallicRoughness?.metallicRoughnessTexture;
  }
  // The same file with the new JSON chunk, padded to four bytes, ahead of the same binary chunk.
  const text = Buffer.from(JSON.stringify(json));
  const chunk = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
  const binary = data.subarray(20 + length);
  const head = Buffer.from(data.subarray(0, 20));
  head.writeUInt32LE(20 + chunk.length + binary.length, 8);
  head.writeUInt32LE(chunk.length, 12);
  const file = Buffer.concat([head, chunk, binary]);
  return parseModel(loaders, new Uint8Array(file).buffer);
}

export const characterModel = (name: string) => packModel(`characters/${name}.glb`);
