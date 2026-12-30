/**
 * Cover the map does not have: sandbag bunkers, checkpoints, barriers, oil drums, parked vehicles and a few
 * Tamu houses, set down off the roads by the same seeded draw on every phone and in both Graphics Modes.
 * Each blocks movement and bullets as a box the size of its model.
 */
import { EDGE_BUILDING, ROAD_CLASSES, ROAD_WIDTHS } from '../world/format.ts';
import type { WorldData } from '../world/world-pack.ts';
import type { WorldQuery } from '../world/world-query.ts';
import { NEUTRAL_GAP, seeded } from './combat.ts';

/**
 * Each kind's box in metres, front towards +x: `length` along x, `width` along z and the height the model
 * stands to; bullets pass over `top`.
 */
export const COVER = {
  stiltHouse: { model: 'TamuStiltHouse', length: 9.94, width: 7.5, height: 6.87, top: 6.87 },
  shophouse: { model: 'TamuShophouse', length: 6.77, width: 8, height: 6.86, top: 6.86 },
  bunker: { model: 'SandbagBunker', length: 4.2, width: 3.6, height: 1.66, top: 1.1 },
  checkpoint: { model: 'Checkpoint', length: 3.2, width: 2.06, height: 1.4, top: 1.2 },
  pickup: { model: 'Pickup', length: 5.1, width: 2.18, height: 1.91, top: 1.7 },
  htawlargyi: { model: 'HtawLarGyi', length: 4.2, width: 1.49, height: 1.44, top: 1.25 },
  motorbike: { model: 'Kenbo125', length: 2, width: 0.94, height: 1.27, top: 1 },
  barrier: { model: 'ConcreteBarrier', length: 2.4, width: 1.04, height: 1, top: 1 },
  drum: { model: 'OilDrum', length: 0.63, width: 0.63, height: 0.9, top: 0.9 },
} as const;

export type CoverKind = keyof typeof COVER;

export interface Cover {
  kind: CoverKind;
  x: number;
  z: number;
  /** Radians from +x towards +z. */
  turn: number;
}

interface Plan {
  kind: CoverKind;
  count: number;
  /** Where along the roads it is looked for. */
  near: 'junction' | 'outskirts' | 'road';
  /** How it stands: its front to the road, along the road, or either way round. */
  faces: 'road' | 'along' | 'any';
  /** Metres between the carriageway and the box, at least and at most. */
  back: [number, number];
  /** Metres between two of this kind. */
  apart: number;
  /** Placed end to end, this many in a row. */
  row?: number;
}

// Larger things first, so they find clear plots.
const PLANS: Plan[] = [
  { kind: 'stiltHouse', count: 40, near: 'road', faces: 'road', back: [1.5, 9], apart: 30 },
  { kind: 'shophouse', count: 30, near: 'junction', faces: 'road', back: [1, 3], apart: 30 },
  { kind: 'bunker', count: 18, near: 'junction', faces: 'any', back: [0.8, 3], apart: 45 },
  { kind: 'bunker', count: 18, near: 'outskirts', faces: 'any', back: [0.8, 6], apart: 60 },
  { kind: 'checkpoint', count: 30, near: 'junction', faces: 'along', back: [0.4, 1], apart: 40 },
  { kind: 'pickup', count: 45, near: 'road', faces: 'along', back: [0.4, 1], apart: 25 },
  { kind: 'htawlargyi', count: 30, near: 'outskirts', faces: 'along', back: [0.4, 2], apart: 30 },
  { kind: 'motorbike', count: 50, near: 'road', faces: 'along', back: [0.4, 0.8], apart: 20 },
  { kind: 'barrier', count: 120, near: 'junction', faces: 'along', back: [0.4, 0.8], apart: 12, row: 3 },
  { kind: 'drum', count: 120, near: 'road', faces: 'any', back: [0.4, 2], apart: 8, row: 2 },
];

const SEED = 1948;
/** Metres from the middle of the map beyond which a road is on the outskirts. */
const OUTSKIRTS = 450;
/** Metres kept clear around every spawn point. */
const SPAWN_CLEAR = 4;
const ROAD_CELL = 16;
const WIDEST = Math.max(...Object.values(ROAD_WIDTHS)) / 2;

type Query = Pick<WorldQuery, 'isBlocked'>;

/** Where the cover stands on `world`, whose walls, water and trunks `query` knows. */
export function placeCover(world: WorldData, query: Query): Cover[] {
  const { x: nodeX, z: nodeZ, a, b, roadClass } = world.roads;
  const random = seeded(SEED);
  const half = (edge: number) => ROAD_WIDTHS[ROAD_CLASSES[roadClass[edge]]] / 2;

  // Road edges by cell, to keep every box off every carriageway.
  const roads = new Map<number, number[]>();
  const key = (c: number, r: number) => c * 4096 + r;
  const cellOf = (v: number) => Math.floor(v / ROAD_CELL);
  const degree = new Uint8Array(nodeX.length);
  for (let e = 0; e < a.length; e++) {
    degree[a[e]]++;
    degree[b[e]]++;
    const [x0, x1] = [nodeX[a[e]], nodeX[b[e]]].sort((p, q) => p - q);
    const [z0, z1] = [nodeZ[a[e]], nodeZ[b[e]]].sort((p, q) => p - q);
    for (let c = cellOf(x0 - WIDEST - 1); c <= cellOf(x1 + WIDEST + 1); c++) {
      for (let r = cellOf(z0 - WIDEST - 1); r <= cellOf(z1 + WIDEST + 1); r++) {
        const list = roads.get(key(c, r));
        if (list) list.push(e);
        else roads.set(key(c, r), [e]);
      }
    }
  }
  const onRoad = (x: number, z: number, margin: number) =>
    (roads.get(key(cellOf(x), cellOf(z))) ?? []).some((e) => {
      const [ax, az, dx, dz] = [nodeX[a[e]], nodeZ[a[e]], nodeX[b[e]] - nodeX[a[e]], nodeZ[b[e]] - nodeZ[a[e]]];
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - ax - dx * t, z - az - dz * t) < half(e) + margin;
    });

  // Edges to draw from, a longer one more often.
  const all: number[] = [];
  const junction: number[] = [];
  const outer: number[] = [];
  for (let e = 0; e < a.length; e++) {
    const length = Math.hypot(nodeX[b[e]] - nodeX[a[e]], nodeZ[b[e]] - nodeZ[a[e]]);
    const away = Math.hypot(nodeX[a[e]] + nodeX[b[e]], nodeZ[a[e]] + nodeZ[b[e]]) / 2;
    for (let i = Math.ceil(length / 10); i > 0; i--) {
      all.push(e);
      if (away > OUTSKIRTS) outer.push(e);
    }
    if (degree[a[e]] > 2 || degree[b[e]] > 2) junction.push(e);
  }
  const pools = { road: all, junction, outskirts: outer };

  const neutral = [...world.sites.filter((s) => s.neutral), ...world.buildings.filter((s) => s.neutral)];
  const placed: Cover[] = [];
  const radius = (kind: CoverKind) => Math.hypot(COVER[kind].length, COVER[kind].width) / 2;

  /** Whether the box stands on open ground, away from the roads, Neutral Sites, spawns and other cover. */
  const clear = (kind: CoverKind, x: number, z: number, turn: number, apart: number, mates: number) => {
    const reach = radius(kind);
    if (neutral.some((n) => Math.hypot(n.x - x, n.z - z) < NEUTRAL_GAP + reach)) return false;
    if (world.spawns.some((s) => Math.hypot(s.x - x, s.z - z) < SPAWN_CLEAR + reach)) return false;
    for (let i = 0; i < placed.length - mates; i++) {
      const other = placed[i];
      const away = Math.hypot(other.x - x, other.z - z);
      if (away < reach + radius(other.kind) + 0.6 || (other.kind === kind && away < apart)) return false;
    }
    const { length, width, height } = COVER[kind];
    // Houses keep a wider margin, for their eaves and the neighbours.
    const margin = height > 3 ? 1.2 : 0.45;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const [across, along] = [Math.ceil(length), Math.ceil(width)];
    for (let i = 0; i <= across; i++) {
      for (let j = 0; j <= along; j++) {
        const [u, v] = [(i / across - 0.5) * length, (j / along - 0.5) * width];
        const [px, pz] = [x + u * cos - v * sin, z + u * sin + v * cos];
        if (onRoad(px, pz, 0.3) || query.isBlocked(px, pz, margin)) return false;
      }
    }
    return true;
  };

  for (const { kind, count, near, faces, back, apart, row = 1 } of PLANS) {
    const from = pools[near];
    const { length, width } = COVER[kind];
    let left = count;
    for (let tries = 0; left > 0 && from.length && tries < count * 80; tries++) {
      const e = from[Math.floor(random() * from.length)];
      let [start, end] = [a[e], b[e]];
      // Near a junction, measure from it.
      if (near === 'junction' && degree[end] > degree[start]) [start, end] = [end, start];
      const [dx, dz] = [nodeX[end] - nodeX[start], nodeZ[end] - nodeZ[start]];
      const size = Math.hypot(dx, dz);
      if (size < 1) continue;
      const [tx, tz] = [dx / size, dz / size];
      const t = near === 'junction' ? Math.min(size, 6 + random() * 10) : random() * size;
      const side = random() < 0.5 ? -1 : 1;
      const [nx, nz] = [-tz * side, tx * side];
      const tangent = Math.atan2(tz, tx) + (side > 0 ? 0 : Math.PI);
      const turn = faces === 'road' ? Math.atan2(-nz, -nx) : faces === 'along' ? tangent : random() * Math.PI * 2;
      const deep = faces === 'road' ? length : faces === 'along' ? width : Math.hypot(length, width);
      const out = half(e) + deep / 2 + back[0] + random() * (back[1] - back[0]);
      for (let k = 0; k < row && left > 0; k++) {
        const step = t + k * ((faces === 'any' ? Math.hypot(length, width) : length) + 0.2);
        const x = nodeX[start] + tx * step + nx * out;
        const z = nodeZ[start] + tz * step + nz * out;
        if (!clear(kind, x, z, turn, apart, k)) break;
        placed.push({ kind, x, z, turn });
        left--;
      }
    }
  }
  return placed;
}

/** `world` with each piece of cover added as a Collision Ring, so it stops movement and bullets. */
export function withCover(world: WorldData, cover: readonly Cover[]): WorldData {
  const first = world.next.length;
  const total = first + cover.length * 4;
  if (total > 0x10000) throw new Error('Too many Collision Ring edges for 16-bit indices');
  const grown = <T extends Float32Array | Uint32Array | Uint8Array>(from: T, size: number): T => {
    const to = new (from.constructor as new (length: number) => T)(size);
    to.set(from);
    return to;
  };
  const vertices = grown(world.vertices, total * 2);
  const next = grown(world.next, total);
  const edgeKind = grown(world.edgeKind, total);
  const edgeHeight = grown(world.edgeHeight, total);
  const edgeBuilding = grown(world.edgeBuilding, total);
  const rings = [...world.rings];
  cover.forEach(({ kind, x, z, turn }, n) => {
    const { length, width, top } = COVER[kind];
    const start = first + n * 4;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    // Wound as the map's buildings are, so each wall's normal points out.
    [
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
    ].forEach(([i, j], k) => {
      const [u, v] = [(i * length) / 2, (j * width) / 2];
      vertices[(start + k) * 2] = x + u * cos - v * sin;
      vertices[(start + k) * 2 + 1] = z + u * sin + v * cos;
      next[start + k] = start + ((k + 1) % 4);
      edgeKind[start + k] = EDGE_BUILDING;
      edgeHeight[start + k] = top;
    });
    rings.push({ start, count: 4, hole: false });
  });

  // Each new edge joins every grid cell its box touches.
  const { bounds } = world;
  const { cell, cols, rows, offsets, edges } = world.grid;
  const at = (v: number, min: number, count: number) =>
    Math.min(count - 1, Math.max(0, Math.floor((v - min) / cell)));
  const added = new Map<number, number[]>();
  for (let e = first; e < total; e++) {
    const [ax, az, bx, bz] = [...[e, next[e]].flatMap((v) => [vertices[v * 2], vertices[v * 2 + 1]])];
    for (let r = at(Math.min(az, bz) - 1e-3, bounds.minZ, rows); r <= at(Math.max(az, bz) + 1e-3, bounds.minZ, rows); r++) {
      for (let c = at(Math.min(ax, bx) - 1e-3, bounds.minX, cols); c <= at(Math.max(ax, bx) + 1e-3, bounds.minX, cols); c++) {
        const list = added.get(r * cols + c);
        if (list) list.push(e);
        else added.set(r * cols + c, [e]);
      }
    }
  }
  const grownOffsets = new Uint32Array(offsets.length);
  for (let i = 0; i < cols * rows; i++) {
    grownOffsets[i + 1] = grownOffsets[i] + offsets[i + 1] - offsets[i] + (added.get(i)?.length ?? 0);
  }
  const grownEdges = new Uint16Array(grownOffsets[cols * rows]);
  for (let i = 0; i < cols * rows; i++) {
    let k = grownOffsets[i];
    for (let j = offsets[i]; j < offsets[i + 1]; j++) grownEdges[k++] = edges[j];
    for (const e of added.get(i) ?? []) grownEdges[k++] = e;
  }

  return {
    ...world,
    vertices,
    next,
    edgeKind,
    edgeHeight,
    edgeBuilding,
    rings,
    grid: { cell, cols, rows, offsets: grownOffsets, edges: grownEdges },
  };
}