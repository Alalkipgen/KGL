/** The character models for Node tests, their images left out: Node cannot decode them. */
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export function characterModel(name: string) {
  const data = readFileSync(`public/hd-pack/v1/models/characters/${name}.glb`);
  const length = data.readUInt32LE(12);
  const json = JSON.parse(data.toString('utf8', 20, 20 + length));
  delete json.images;
  delete json.textures;
  delete json.samplers;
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
  return new GLTFLoader().parseAsync(new Uint8Array(file).buffer, '');
}
