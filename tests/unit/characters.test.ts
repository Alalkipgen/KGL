import { existsSync, readFileSync } from 'node:fs';
import { NodeIO, type Document } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../../src/render/characters.ts';
import { skinOf } from '../../src/render/hd/mixamo.ts';
import { rebindStrays } from '../../tools/hd-pack/characters.ts';
import { characterModel } from './models.ts';

const source = (name: string) => new NodeIO().readBinary(readFileSync(`tools/hd-pack/characters/${name}.glb`));
const triangles = (doc: Document) =>
  doc.getRoot().listMeshes()[0].listPrimitives()[0].getIndices()!.getCount() / 3;

describe('Playable Characters', () => {
  it('offers John first, as the default, and DeDee fourth', () => {
    expect(CHARACTERS.map(({ id }) => id)).toEqual(['john', 'peter', 'samuel', 'dedee']);
    expect(CHARACTERS[3]).toEqual({ id: 'dedee', name: 'DeDee', file: 'models/characters/DeDee.glb' });
  });

  it('gives each one a portrait and a model listed in the HD Pack', () => {
    const { files } = JSON.parse(readFileSync('public/hd-pack/v2/manifest.json', 'utf8'));
    for (const { id, file } of CHARACTERS) {
      expect(existsSync(`public/portraits/${id}.webp`), id).toBe(true);
      expect(files.map(({ path }: { path: string }) => path)).toContain(file);
    }
  });

  it('keeps every triangle of DeDee and puts her two stray vertices back on the skeleton', async () => {
    const doc = await source('DeDee');
    expect(triangles(doc)).toBe(19_676);
    expect(rebindStrays(doc)).toBe(2);
    expect(rebindStrays(doc)).toBe(0);
    expect(rebindStrays(await source('John'))).toBe(0);
  });

  it('weights no vertex of the shipped DeDee to a joint outside the Mixamo skeleton', async () => {
    const skin = skinOf((await characterModel('DeDee')).scene);
    const index = skin.geometry.getAttribute('skinIndex');
    const weight = skin.geometry.getAttribute('skinWeight');
    const stray = new Set<string>();
    for (let v = 0; v < index.count; v++) {
      for (let k = 0; k < 4; k++) {
        const bone = skin.skeleton.bones[index.getComponent(v, k)].name;
        if (weight.getComponent(v, k) > 0 && !bone.startsWith('mixamorig')) stray.add(bone);
      }
    }
    expect([...stray]).toEqual([]);
  });
});
