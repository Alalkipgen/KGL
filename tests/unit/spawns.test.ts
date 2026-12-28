import { describe, expect, it } from 'vitest';
import { blockedCells, placeSpawns, walkableRegions } from '../../tools/map-builder/spawns.ts';
import { buildRoadGraph, markBlocked, roadWays } from '../../tools/map-builder/roads.ts';
import { box, footprint, osmWay, worldOf } from './support.ts';

/** A street from west to east, a walled yard around part of it and a second street far away. */
function town(extraWays: ReturnType<typeof osmWay>[] = []) {
  const yard = [
    box(300, -30, 400, -28),
    box(300, 28, 400, 30),
    box(300, -28, 302, 28),
    box(398, -28, 400, 28),
  ];
  const world = worldOf(yard.map((ring, i) => footprint(ring, 3, i + 1)));
  const graph = buildRoadGraph(
    roadWays([
      osmWay(
        1,
        [
          [-200, 0],
          [200, 0],
        ],
        { highway: 'residential' },
      ),
      osmWay(
        2,
        [
          [320, 0],
          [380, 0],
        ],
        { highway: 'residential' },
      ),
      ...extraWays,
    ]),
  );
  markBlocked(graph, world.query.isBlocked);
  const region = walkableRegions(blockedCells(world.data));
  return { ...world, graph, region };
}

describe('walkable regions', () => {
  it('separates a closed yard from the town', () => {
    const { region } = town();
    expect(region.regions).toBe(2);
    expect(region.share).toBeGreaterThan(0.99);
    expect(region.inLargest(0, 0)).toBe(true);
    expect(region.inLargest(350, 0)).toBe(false);
  });

  it('agrees with isBlocked at the player radius', () => {
    const { data, query } = town();
    const blocked = blockedCells(data);
    for (let z = -40; z < 40; z += 3) {
      for (let x = 290; x < 410; x += 1) {
        const cell = (z + 1000) * 2000 + (x + 1000);
        expect(blocked[cell] === 1).toBe(query.isBlocked(x + 0.5, z + 0.5, 0.4));
      }
    }
  });
});

describe('placeSpawns', () => {
  const run = (near: (x: number, z: number) => boolean = () => false) => {
    const { graph, query, region } = town([
      osmWay(
        3,
        [
          [-700, 600],
          [-650, 600],
        ],
        { highway: 'path' },
      ),
    ]);
    return { graph, query, ...placeSpawns(graph, query.isBlocked, region.inLargest, near) };
  };

  it('spaces clear spawns about 40 m apart and covers every square with a road', () => {
    const { spawns, perSquare, query } = run();
    for (const spawn of spawns) {
      expect(query.isBlocked(spawn.x, spawn.z, 1.5)).toBe(false);
      expect(spawn.x > 302 && spawn.x < 398 && Math.abs(spawn.z) < 28).toBe(false);
    }
    const close = spawns.filter((a) => spawns.some((b) => a !== b && Math.hypot(a.x - b.x, a.z - b.z) < 40));
    // Only square coverage may break the spacing.
    expect(close.length).toBeLessThanOrEqual(2);
    expect(perSquare.reduce((sum, value) => sum + value, 0)).toBe(spawns.length);
    expect(perSquare[12]).toBeGreaterThan(0);
  });

  it('faces along the road towards the centre', () => {
    const { spawns } = run();
    for (const { x, z, heading } of spawns) {
      if (z !== 0 || Math.abs(x) < 30) continue;
      // −sin, −cos is the forward direction of a Three.js yaw.
      expect(Math.sign(-Math.sin(heading))).toBe(-Math.sign(x));
      expect(-Math.cos(heading)).toBeCloseTo(0);
    }
  });

  it('keeps away from Neutral Sites', () => {
    const { spawns } = run((x) => Math.abs(x) < 100);
    expect(spawns.length).toBeGreaterThan(0);
    expect(spawns.every((s) => Math.abs(s.x) >= 100)).toBe(true);
  });

  it('fails when a square with a road has no valid Spawn Point', () => {
    expect(() => run((x, z) => x < 0 && z > 0)).toThrow(/square 8|square 12/);
  });
});
