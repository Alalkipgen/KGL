/** Spawn Points: clear Road Graph nodes in the largest walkable region, away from Neutral Sites. */
import { CORE_HALF, cellOf } from '../../src/geo/areas.ts';
import { closestParam } from '../../src/geo/segments.ts';
import { EDGE_BOUNDS } from '../../src/world/format.ts';
import type { CollisionData, Spawn } from '../../src/world/world-pack.ts';
import type { RoadGraph } from './roads.ts';

export const SPAWN_CLEARANCE = 1.5;
export const SPAWN_SPACING = 40;
const WALKER_RADIUS = 0.4;
const CELL = 1;
const SIDE = (CORE_HALF * 2) / CELL;

/** Marks each 1 m cell of the Tamu Core where a player circle cannot stand. */
export function blockedCells(world: Pick<CollisionData, 'vertices' | 'next' | 'edgeKind'>): Uint8Array {
  const { vertices, next, edgeKind } = world;
  const blocked = new Uint8Array(SIDE * SIDE);
  const centre = (i: number) => -CORE_HALF + (i + 0.5) * CELL;
  const first = (v: number) => Math.max(0, Math.ceil((v + CORE_HALF) / CELL - 0.5));
  const rows: [x: number, turn: number][][] = Array.from({ length: SIDE }, () => []);
  for (let e = 0; e < next.length; e++) {
    const ax = vertices[e * 2];
    const az = vertices[e * 2 + 1];
    const bx = vertices[next[e] * 2];
    const bz = vertices[next[e] * 2 + 1];
    // Inside: the same crossing rule as WorldQuery, one row at a time.
    if (edgeKind[e] !== EDGE_BOUNDS) {
      for (let r = first(Math.min(az, bz)); r < SIDE && centre(r) < Math.max(az, bz); r++) {
        const z = centre(r);
        if (az > z === bz > z) continue;
        rows[r].push([ax + ((z - az) / (bz - az)) * (bx - ax), bz > az ? 1 : -1]);
      }
    }
    // Too close: cells within the player radius of the wall.
    for (
      let r = first(Math.min(az, bz) - WALKER_RADIUS);
      r < SIDE && centre(r) <= Math.max(az, bz) + WALKER_RADIUS;
      r++
    ) {
      for (
        let c = first(Math.min(ax, bx) - WALKER_RADIUS);
        c < SIDE && centre(c) <= Math.max(ax, bx) + WALKER_RADIUS;
        c++
      ) {
        const t = closestParam(centre(c), centre(r), ax, az, bx, bz);
        if (Math.hypot(centre(c) - (ax + (bx - ax) * t), centre(r) - (az + (bz - az) * t)) < WALKER_RADIUS) {
          blocked[r * SIDE + c] = 1;
        }
      }
    }
  }
  rows.forEach((crossings, r) => {
    crossings.sort((a, b) => a[0] - b[0]);
    let turns = 0;
    for (let k = 0; k + 1 < crossings.length; k++) {
      turns += crossings[k][1];
      if (turns === 0) continue;
      for (let c = first(crossings[k][0]); c < SIDE && centre(c) < crossings[k + 1][0]; c++) {
        blocked[r * SIDE + c] = 1;
      }
    }
  });
  return blocked;
}

/** Labels 4-connected free cells and finds the largest region. */
export function walkableRegions(blocked: Uint8Array) {
  const label = new Int32Array(blocked.length);
  const queue = new Int32Array(blocked.length);
  const sizes = [0];
  let free = 0;
  for (let seed = 0; seed < blocked.length; seed++) {
    if (blocked[seed] || label[seed]) continue;
    const region = sizes.length;
    let head = 0;
    let tail = 0;
    const visit = (i: number) => {
      if (!blocked[i] && !label[i]) {
        label[i] = region;
        queue[tail++] = i;
      }
    };
    visit(seed);
    while (head < tail) {
      const i = queue[head++];
      const column = i % SIDE;
      if (column > 0) visit(i - 1);
      if (column < SIDE - 1) visit(i + 1);
      if (i >= SIDE) visit(i - SIDE);
      if (i < blocked.length - SIDE) visit(i + SIDE);
    }
    sizes.push(tail);
    free += tail;
  }
  const largest = sizes.indexOf(Math.max(...sizes));
  /** True when the point's cell, or one beside it, belongs to the largest region. */
  const inLargest = (x: number, z: number) => {
    const c = Math.floor((x + CORE_HALF) / CELL);
    const r = Math.floor((z + CORE_HALF) / CELL);
    for (const [dc, dr] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const [i, j] = [c + dc, r + dr];
      if (i >= 0 && i < SIDE && j >= 0 && j < SIDE && label[j * SIDE + i] === largest) return true;
    }
    return false;
  };
  return { inLargest, regions: sizes.length - 1, share: free ? sizes[largest] / free : 0 };
}

/** Every square of this size with a road gets a spawn, whatever size the Render Pack chunks are. */
export const COVER_SIZE = 500;
export const COVERS_PER_SIDE = (CORE_HALF * 2) / COVER_SIZE;
const squareOf = (x: number, z: number) => cellOf(x, z, COVER_SIZE);

export interface SpawnResult {
  spawns: Spawn[];
  perSquare: number[];
}

/**
 * Picks spawns about 40 m apart, then makes sure every 500 m square with a road has one. Heading follows
 * the clear road edge that looks most towards the town centre.
 */
export function placeSpawns(
  graph: RoadGraph,
  isBlocked: (x: number, z: number, radius: number) => boolean,
  inLargest: (x: number, z: number) => boolean,
  nearNeutral: (x: number, z: number) => boolean,
): SpawnResult {
  const clear: number[][] = graph.nodes.map(() => []);
  const squaresWithRoad = new Set<number>();
  for (const { a, b, blocked } of graph.edges) {
    squaresWithRoad.add(
      squareOf((graph.nodes[a].x + graph.nodes[b].x) / 2, (graph.nodes[a].z + graph.nodes[b].z) / 2),
    );
    if (blocked) continue;
    clear[a].push(b);
    clear[b].push(a);
  }
  const candidates = graph.nodes
    .map((node, index) => ({ ...node, index }))
    .filter(
      ({ x, z, index }) =>
        clear[index].length > 0 && !isBlocked(x, z, SPAWN_CLEARANCE) && inLargest(x, z) && !nearNeutral(x, z),
    )
    .sort((a, b) => a.id - b.id);

  const chosen: typeof candidates = [];
  const perSquare = new Array<number>(COVERS_PER_SIDE ** 2).fill(0);
  const take = (candidate: (typeof candidates)[number]) => {
    chosen.push(candidate);
    perSquare[squareOf(candidate.x, candidate.z)]++;
  };
  for (const candidate of candidates) {
    if (chosen.every((other) => Math.hypot(other.x - candidate.x, other.z - candidate.z) >= SPAWN_SPACING)) {
      take(candidate);
    }
  }
  const missing: number[] = [];
  for (const square of [...squaresWithRoad].sort((a, b) => a - b)) {
    if (perSquare[square]) continue;
    const candidate = candidates.find((c) => squareOf(c.x, c.z) === square);
    if (candidate) take(candidate);
    else missing.push(square);
  }
  if (missing.length) {
    throw new Error(`No valid Spawn Point in 500 m square ${missing.join(', ')}, which has a road`);
  }

  const spawns = chosen.map(({ x, z, index }) => {
    const toCentre = Math.hypot(x, z) || 1;
    const facing = (other: number) => {
      const dx = graph.nodes[other].x - x;
      const dz = graph.nodes[other].z - z;
      return -(dx * x + dz * z) / (Math.hypot(dx, dz) * toCentre);
    };
    const ahead = clear[index].reduce((best, other) => (facing(other) > facing(best) ? other : best));
    const heading = Math.atan2(x - graph.nodes[ahead].x, z - graph.nodes[ahead].z);
    return { x, z, heading, node: index };
  });
  return { spawns, perSquare };
}
