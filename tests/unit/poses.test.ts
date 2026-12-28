import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { POSES } from '../../src/render/poses.ts';
import { createLookProbe } from '../../src/ui/look-probe.ts';
import { parseWorldPack } from '../../src/world/world-pack.ts';
import { createWorldQuery } from '../../src/world/world-query.ts';
import { box, footprint, worldOf } from './support.ts';

describe('CI Poses', () => {
  it('stand clear of every wall in the real World Pack', () => {
    const bytes = readFileSync('public/packs/world-pack.bin');
    const query = createWorldQuery(parseWorldPack(new Uint8Array(bytes).buffer));
    for (const [name, pose] of Object.entries(POSES)) {
      if (pose.y < 3) expect(query.isBlocked(pose.x, pose.z, 0.4), name).toBe(false);
    }
  });
});

describe('Look Probe', () => {
  const { data } = worldOf([footprint(box(5, -2, 9, 2), 3.2, 42)]);
  const world = { ...data, buildings: [{ id: 42, height: 3.2 }] } as Parameters<typeof createLookProbe>[0];
  const facing = (dx: number) =>
    createLookProbe(world, (out) => Object.assign(out, { x: 0, y: 1.7, z: 0, dx, dy: 0, dz: 0 }))();

  it('names the building in the crosshair', () => {
    expect(facing(1)).toBe('look: building 42, 3.2 m tall, 5 m away');
    expect(facing(-1)).toBe('look: nothing');
  });
});
