/**
 * Collision Fuzz: a long random walk through the real World Pack. Every move is checked against all
 * edges by brute force, without the Spatial Grid. Build the pack first with `npm run map`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { closestParam, segmentsCross } from '../../src/geo/segments.ts';
import { EDGE_BOUNDS } from '../../src/world/format.ts';
import { parseWorldPack } from '../../src/world/world-pack.ts';
import { createWorldQuery } from '../../src/world/world-query.ts';

const PACK = 'public/packs/world-pack.bin';
const RADIUS = 0.4;
const MOVES = 10_000;

function load() {
  if (!existsSync(PACK)) throw new Error(`${PACK} is missing: run \`npm run map\``);
  const file = readFileSync(PACK);
  return parseWorldPack(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
}

/** Mulberry32: the same moves for the same seed. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Collision Fuzz', () => {
  const world = load();
  const query = createWorldQuery(world);
  const { vertices, next, edgeKind } = world;

  /** Clearance, winding number and whether the chord crosses a wall, over every edge. */
  function examine(x: number, z: number, fromX: number, fromZ: number) {
    let clearance = Infinity;
    let winding = 0;
    let crossed = false;
    for (let e = 0; e < next.length; e++) {
      const ax = vertices[e * 2];
      const az = vertices[e * 2 + 1];
      const bx = vertices[next[e] * 2];
      const bz = vertices[next[e] * 2 + 1];
      if (edgeKind[e] !== EDGE_BOUNDS && az > z !== bz > z && ax + ((z - az) / (bz - az)) * (bx - ax) > x) {
        winding += bz > az ? 1 : -1;
      }
      // Skip the distance work for edges whose box is clearly out of reach.
      if (Math.min(ax, bx) - x > 8 || x - Math.max(ax, bx) > 8) continue;
      if (Math.min(az, bz) - z > 8 || z - Math.max(az, bz) > 8) continue;
      const t = closestParam(x, z, ax, az, bx, bz);
      clearance = Math.min(clearance, Math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t)));
      crossed ||= segmentsCross(fromX, fromZ, x, z, ax, az, bx, bz);
    }
    const { trunks } = world;
    for (let t = 0; t < trunks.length; t += 4) {
      clearance = Math.min(clearance, Math.hypot(x - trunks[t], z - trunks[t + 1]) - trunks[t + 2]);
    }
    return { clearance, winding, crossed };
  }

  const randomSeed = Math.floor(Math.random() * 0x7fffffff);
  it.each([1, randomSeed])('holds over 10k moves with seed %i', { timeout: 120_000 }, (seed) => {
    console.log(`Collision Fuzz seed ${seed}`);
    const next01 = random(seed);
    const spawns = query.spawns();
    let at = { x: spawns[0].x, z: spawns[0].z };
    let angle = 0;
    const failures: string[] = [];
    let hits = 0;
    for (let i = 0; i < MOVES && failures.length < 5; i++) {
      // Jump to another spawn now and then, to cover the whole town.
      if (i % 100 === 0) {
        const spawn = spawns[Math.floor(next01() * spawns.length)];
        at = { x: spawn.x, z: spawn.z };
        angle = next01() * Math.PI * 2;
      }
      angle += (next01() - 0.5) * 1.5;
      // Half are single steps of a frame or two, half long lunges.
      const short = next01() < 0.5;
      const length = short ? next01() * (RADIUS / 2) : next01() * 6;
      const dx = Math.cos(angle) * length;
      const dz = Math.sin(angle) * length;
      const end = query.moveCircle(at, dx, dz, RADIUS);
      const moved = Math.hypot(end.x - at.x, end.z - at.z);
      const { clearance, winding, crossed } = examine(end.x, end.z, at.x, at.z);
      const problem =
        (!Number.isFinite(end.x + end.z) && 'not finite') ||
        (moved > length + 1e-6 && `moved ${moved} of ${length}`) ||
        (winding !== 0 && 'inside a ring') ||
        (clearance < RADIUS - 0.011 && `clearance ${clearance}`) ||
        (short && crossed && 'crossed a wall') ||
        (Math.max(Math.abs(end.x), Math.abs(end.z)) >= 1000 && 'left the Core');
      if (problem) failures.push(`seed ${seed} move ${i}: from ${at.x}, ${at.z} by ${dx}, ${dz}: ${problem}`);
      if (moved < length - 0.01) hits++;
      at = end;
    }
    expect(failures).toEqual([]);
    // The walk has to have met walls, or it proved nothing.
    expect(hits).toBeGreaterThan(MOVES / 50);
  });
});
