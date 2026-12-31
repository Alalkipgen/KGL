import type { BufferAttribute, Mesh } from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createOutpostScenery } from '../../src/render/outpost.ts';
import { createPoliceScenery } from '../../src/render/police.ts';
import { FAR_COMPOUND } from '../../src/render/soup.ts';
import type { MissionStatus } from '../../src/sim/combat.ts';
import { FLAG } from '../../src/world/tamu-outpost.ts';
import { toWorld } from '../../src/world/tamu-police-compound.ts';

beforeAll(() => {
  // A canvas that takes every drawing call: the signs are not under test.
  const context = new Proxy({}, { get: () => () => {}, set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
});
afterAll(() => vi.unstubAllGlobals());

const options = { hd: true, station: true, tower: false, towers: false, crates: false, trees: false };
const uploads = (mesh: Mesh) => (mesh.geometry.getAttribute('position') as BufferAttribute).version;

describe.each([
  ['South Checkpoint', () => createOutpostScenery(options), FLAG, 'outpost'],
  ['Police Station', () => createPoliceScenery(options), toWorld(0, 0), 'rescue'],
])('the %s', (_, create, middle, story) => {
  it('moves its flag and casts its shadow only near the player', () => {
    const scenery = create();
    const mesh = scenery.meshes[0];
    scenery.update(null, middle.x, middle.z, 1 / 60);
    expect(mesh.castShadow).toBe(true);
    const near = uploads(mesh);
    scenery.update(null, middle.x, middle.z, 1 / 60);
    expect(uploads(mesh)).toBeGreaterThan(near);

    const far = middle.x + FAR_COMPOUND + 1;
    scenery.update(null, far, middle.z, 1 / 60);
    // Still in view, as in Classic it holds more than the compound.
    expect(mesh.visible).toBe(true);
    expect(mesh.castShadow).toBe(false);
    const still = uploads(mesh);
    for (let i = 0; i < 60; i++) scenery.update(null, far, middle.z, 1 / 60);
    expect(uploads(mesh)).toBe(still);

    // A story far off still paints its ring or zone.
    const mission = { story, phase: 'breach', progress: 0 } as unknown as MissionStatus;
    scenery.update(mission, far, middle.z, 1 / 60);
    expect(uploads(mesh)).toBeGreaterThan(still);
  });
});
