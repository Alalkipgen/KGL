/** The Bench Walk: its loop on a synthetic street grid, and a full walk through the real World Pack. */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { placeCover, withCover } from '../../src/sim/cover.ts';
import { createIntent } from '../../src/sim/intent.ts';
import { createAutoWalk, planRoute } from '../../src/sim/route.ts';
import { createSim } from '../../src/sim/sim-loop.ts';
import { POSES } from '../../src/render/poses.ts';
import { parseWorldPack, type WorldData } from '../../src/world/world-pack.ts';
import { createWorldQuery } from '../../src/world/world-query.ts';

const PACK = 'public/packs/world-pack.bin';
const open = {
  moveCircle: (from: { x: number; z: number }, dx: number, dz: number, _: number, out = from) => {
    out.x = from.x + dx;
    out.z = from.z + dz;
    return out;
  },
};

/** A street every 10 m over and around the loop, with node 0 at the origin. */
function grid(blocked: (ax: number, az: number, bx: number, bz: number) => boolean = () => false) {
  const nodes: [number, number][] = [[0, 0]];
  const index = new Map([['0,0', 0]]);
  for (let x = -150; x <= 20; x += 10) {
    for (let z = -20; z <= 130; z += 10) {
      if (x || z) index.set(`${x},${z}`, nodes.push([x, z]) - 1);
    }
  }
  const edges: [number, number][] = [];
  for (const [i, [x, z]] of nodes.entries()) {
    for (const next of [index.get(`${x + 10},${z}`), index.get(`${x},${z + 10}`)]) {
      if (next !== undefined) edges.push([i, next]);
    }
  }
  return {
    x: Float32Array.from(nodes, (n) => n[0]),
    z: Float32Array.from(nodes, (n) => n[1]),
    a: Uint32Array.from(edges, (e) => e[0]),
    b: Uint32Array.from(edges, (e) => e[1]),
    length: Float32Array.from(edges, () => 10),
    blocked: Uint8Array.from(edges, ([a, b]) => Number(blocked(...nodes[a], ...nodes[b]))),
  } as unknown as WorldData['roads'];
}

const joined = (roads: WorldData['roads'], from: number, to: number) =>
  roads.a.some(
    (a, e) => !roads.blocked[e] && ((a === from && roads.b[e] === to) || (a === to && roads.b[e] === from)),
  );

describe('Bench Walk route', () => {
  it('is a closed loop of clear streets past the four corners', () => {
    // A wall across the first leg with one gap in the South.
    const roads = grid((ax, az, bx) => ax < -60 !== bx < -60 && az < 30);
    const route = planRoute(roads, 0);
    for (const [i, node] of route.entries()) {
      expect(joined(roads, node, route[(i + 1) % route.length])).toBe(true);
    }
    const passed = route.map((n) => `${roads.x[n]},${roads.z[n]}`);
    for (const corner of ['-130,0', '-130,110', '0,110']) expect(passed).toContain(corner);
  });

  it('steers an actor along the route', () => {
    const roads = grid();
    const route = planRoute(roads, 0);
    const walk = createAutoWalk(roads, route);
    const sim = createSim(open, { x: 0, z: 0, yaw: 0 });
    const intent = createIntent();
    let furthest = 0;
    let home = Infinity;
    // 150 s: once round the 480 m loop and a bit more.
    for (let frame = 0; frame < 150 * 60; frame++) {
      walk(sim.player, 1 / 60, intent);
      sim.run(1, intent);
      const away = Math.hypot(sim.player.x, sim.player.z);
      furthest = Math.max(furthest, away);
      if (frame > 100 * 60) home = Math.min(home, away);
    }
    expect(furthest).toBeGreaterThan(160);
    expect(home).toBeLessThan(2);
  });
});

describe('Bench Walk in Tamu', () => {
  if (!existsSync(PACK)) throw new Error(`${PACK} is missing: run \`npm run map\``);
  const file = readFileSync(PACK);
  const bare = parseWorldPack(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer,
  );
  // As the game walks it, with the cover set down.
  const world = withCover(bare, placeCover(bare, createWorldQuery(bare)));
  const query = createWorldQuery(world);
  const away = (s: { x: number; z: number }) => Math.hypot(s.x - POSES.spawn.x, s.z - POSES.spawn.z);
  const start = world.spawns.reduce((best, spawn) => (away(spawn) < away(best) ? spawn : best));

  it.each([60, 12])('walks 90 s from the Spawn Point at %i fps without getting stuck', (fps) => {
    const walk = createAutoWalk(world.roads, planRoute(world.roads, start.node));
    const sim = createSim(query, { x: start.x, z: start.z, yaw: start.heading });
    const intent = createIntent();
    let walked = 0;
    let blocked = 0;
    for (let frame = 0; frame < 90 * fps; frame++) {
      walk(sim.player, 1 / fps, intent);
      const { x, z } = sim.player;
      sim.run(60 / fps, intent);
      walked += Math.hypot(sim.player.x - x, sim.player.z - z);
      blocked += Number(query.isBlocked(sim.player.x, sim.player.z, 0.35));
    }
    console.log(`Bench Walk at ${fps} fps: ${walked.toFixed(0)} m`);
    expect(blocked).toBe(0);
    expect(walked).toBeGreaterThan(250);
  });
});
