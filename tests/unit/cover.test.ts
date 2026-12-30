/** Cover over the real town: the same on every run, on open ground, blocking movement and bullets. */
import { existsSync, readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';
import { POSES } from '../../src/render/poses.ts';
import { NEUTRAL_GAP } from '../../src/sim/combat.ts';
import { COVER, placeCover, withCover, type Cover, type CoverKind } from '../../src/sim/cover.ts';
import { ROAD_CLASSES, ROAD_WIDTHS } from '../../src/world/format.ts';
import { parseWorldPack } from '../../src/world/world-pack.ts';
import { createWorldQuery } from '../../src/world/world-query.ts';

const file = readFileSync('public/packs/world-pack.bin');
const world = parseWorldPack(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
const bare = createWorldQuery(world);
const cover = placeCover(world, bare);
const town = withCover(world, cover);
const query = createWorldQuery(town);

/** Points a metre or so apart over a piece's box. */
function points({ kind, x, z, turn }: Cover, shrink = 1) {
  const { length, width } = COVER[kind];
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  return [-0.5, -0.25, 0, 0.25, 0.5].flatMap((i) =>
    [-0.5, 0, 0.5].map((j) => {
      const [u, v] = [i * length * shrink, j * width * shrink];
      return [x + u * cos - v * sin, z + u * sin + v * cos] as const;
    }),
  );
}

describe('cover', () => {
  it('stands in the same places on every run', () => {
    expect(placeCover(world, createWorldQuery(world))).toEqual(cover);
    for (const kind of Object.keys(COVER)) expect(cover.filter((c) => c.kind === kind).length).toBeGreaterThan(5);
  });

  it('keeps off walls, water, roads and Neutral Sites', () => {
    const { x, z, a, b, roadClass } = world.roads;
    const neutral = [...world.sites.filter((s) => s.neutral), ...world.buildings.filter((s) => s.neutral)];
    for (const piece of cover) {
      expect(neutral.every((n) => Math.hypot(n.x - piece.x, n.z - piece.z) >= NEUTRAL_GAP)).toBe(true);
      for (const [px, pz] of points(piece)) expect(bare.isBlocked(px, pz, 0.4)).toBe(false);
    }
    for (let e = 0; e < a.length; e++) {
      const half = ROAD_WIDTHS[ROAD_CLASSES[roadClass[e]]] / 2;
      const [ax, az, dx, dz] = [x[a[e]], z[a[e]], x[b[e]] - x[a[e]], z[b[e]] - z[a[e]]];
      for (const piece of cover) {
        if (Math.hypot(piece.x - ax, piece.z - az) > 80) continue;
        for (const [px, pz] of points(piece)) {
          const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
          expect(Math.hypot(px - ax - dx * t, pz - az - dz * t)).toBeGreaterThanOrEqual(half);
        }
      }
    }
  });

  it('leaves every spawn point and CI Pose free', () => {
    for (const spawn of world.spawns) expect(query.isBlocked(spawn.x, spawn.z, 0.4)).toBe(bare.isBlocked(spawn.x, spawn.z, 0.4));
    for (const pose of Object.values(POSES)) expect(query.isBlocked(pose.x, pose.z, 0.4)).toBe(bare.isBlocked(pose.x, pose.z, 0.4));
  });

  it('blocks movement, and bullets below its top', () => {
    for (const piece of cover) {
      expect(query.isBlocked(piece.x, piece.z, 0.1)).toBe(true);
      const { top, width } = COVER[piece.kind];
      // Straight at its side from a hand's breadth out, nearer than any neighbour.
      const [nx, nz] = [-Math.sin(piece.turn), Math.cos(piece.turn)];
      const [ox, oz] = [piece.x + nx * (width / 2 + 0.1), piece.z + nz * (width / 2 + 0.1)];
      const low = query.raycast(ox, top - 0.2, oz, -nx, 0, -nz, 0.2);
      expect(low && low.distance).toBeCloseTo(0.1, 2);
      expect(query.raycast(ox, top + 0.2, oz, -nx, 0, -nz, 0.2)).toBeNull();
    }
  });
});

describe('cover models', () => {
  const folders = ['gear', 'air', 'props', 'vehicles', 'world'];
  it.each(Object.keys(COVER) as CoverKind[])('the %s box is the size of its model', async (kind) => {
    const { model, length, width, height } = COVER[kind];
    const path = folders.map((f) => `public/hd-pack/v1/models/${f}/${model}.glb`).find(existsSync);
    if (!path) return;
    const doc = await new NodeIO().read(path);
    const near = doc.getRoot().listNodes().find((node) => node.getName() === model)!;
    const position = near.getMesh()!.listPrimitives()[0].getAttribute('POSITION')!;
    const [min, max] = [position.getMin([0, 0, 0]), position.getMax([0, 0, 0])];
    expect(min[1]).toBeCloseTo(0, 3);
    expect(max[0] - min[0]).toBeCloseTo(length, 1);
    expect(max[1] - min[1]).toBeCloseTo(height, 1);
    expect(max[2] - min[2]).toBeCloseTo(width, 1);
  });
});
