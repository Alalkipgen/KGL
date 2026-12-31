/**
 * WorldQuery: collision and rays against the Collision Rings and trunks, through the Spatial Grid. Pure
 * TypeScript for browser and Node; scratch buffers are reused, so calls allocate nothing.
 */
import { closestParam, segmentsCross } from '../geo/segments.ts';
import { EDGE_BOUNDS, EDGE_WATER, HIT_TRUNK } from './format.ts';
import type { CollisionData, Spawn } from './world-pack.ts';

const PASSES = 4;
const SKIN = 1e-4;
/** A resolved position may sit this far inside the radius; more means the move is refused. */
const TOLERANCE = 0.01;

export interface Position {
  x: number;
  z: number;
}

export interface Hit {
  distance: number;
  /** Unit normal of the wall, pointing to its walkable side. */
  nx: number;
  nz: number;
  kind: number;
  building: number;
}

export function createWorldQuery(world: CollisionData & { spawns?: Spawn[] }) {
  const { vertices, next, edgeKind, edgeHeight, edgeBuilding, bounds } = world;
  const { cell, cols, rows, offsets, edges } = world.grid;
  const seen = new Uint32Array(vertices.length / 2);
  const near = new Uint32Array(vertices.length / 2);
  let nearCount = 0;
  let mark = 0;
  const trunks = world.trunks ?? new Float32Array(0);
  const seenTrunk = new Uint32Array(trunks.length / 4);
  const nearTrunks = new Uint32Array(trunks.length / 4);
  let nearTrunkCount = 0;

  const col = (x: number) => Math.min(cols - 1, Math.max(0, Math.floor((x - bounds.minX) / cell)));
  const row = (z: number) => Math.min(rows - 1, Math.max(0, Math.floor((z - bounds.minZ) / cell)));

  // The trunks of each cell, a trunk in every cell its circle's box touches.
  const trunkStart = new Uint32Array(cols * rows + 1);
  const cellsOf = (t: number, visit: (i: number) => void) => {
    const x = trunks[t * 4];
    const z = trunks[t * 4 + 1];
    const r = trunks[t * 4 + 2];
    for (let j = row(z - r), lastRow = row(z + r); j <= lastRow; j++) {
      for (let c = col(x - r), lastCol = col(x + r); c <= lastCol; c++) visit(j * cols + c);
    }
  };
  for (let t = 0; t < seenTrunk.length; t++) cellsOf(t, (i) => trunkStart[i + 1]++);
  for (let i = 1; i <= cols * rows; i++) trunkStart[i] += trunkStart[i - 1];
  const trunkList = new Uint32Array(trunkStart[cols * rows]);
  const filled = trunkStart.slice();
  for (let t = 0; t < seenTrunk.length; t++) cellsOf(t, (i) => (trunkList[filled[i]++] = t));

  /** Fills `near` and `nearTrunks` with the edges and trunks of every cell the box touches. */
  function gather(minX: number, minZ: number, maxX: number, maxZ: number) {
    mark++;
    nearCount = nearTrunkCount = 0;
    for (let r = row(minZ), lastRow = row(maxZ); r <= lastRow; r++) {
      for (let c = col(minX), lastCol = col(maxX); c <= lastCol; c++) {
        const i = r * cols + c;
        for (let k = offsets[i]; k < offsets[i + 1]; k++) {
          const e = edges[k];
          if (seen[e] === mark) continue;
          seen[e] = mark;
          near[nearCount++] = e;
        }
        for (let k = trunkStart[i]; k < trunkStart[i + 1]; k++) {
          const t = trunkList[k];
          if (seenTrunk[t] === mark) continue;
          seenTrunk[t] = mark;
          nearTrunks[nearTrunkCount++] = t;
        }
      }
    }
  }

  /** Distance to the closest gathered edge or trunk, capped at `limit`; negative inside a trunk. */
  function clearance(x: number, z: number, limit: number): number {
    let best = limit;
    for (let k = 0; k < nearCount; k++) {
      const e = near[k];
      const ax = vertices[e * 2];
      const az = vertices[e * 2 + 1];
      const bx = vertices[next[e] * 2];
      const bz = vertices[next[e] * 2 + 1];
      const t = closestParam(x, z, ax, az, bx, bz);
      const d = Math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t));
      if (d < best) best = d;
    }
    for (let k = 0; k < nearTrunkCount; k++) {
      const t = nearTrunks[k] * 4;
      const d = Math.hypot(x - trunks[t], z - trunks[t + 1]) - trunks[t + 2];
      if (d < best) best = d;
    }
    return best;
  }

  /** Winding number of the obstacle rings around the point, counted along a ray to the East. */
  function winding(x: number, z: number): number {
    mark++;
    let turns = 0;
    const r = row(z);
    for (let c = col(x); c < cols; c++) {
      const i = r * cols + c;
      for (let k = offsets[i]; k < offsets[i + 1]; k++) {
        const e = edges[k];
        if (seen[e] === mark) continue;
        seen[e] = mark;
        if (edgeKind[e] === EDGE_BOUNDS) continue;
        const az = vertices[e * 2 + 1];
        const bz = vertices[next[e] * 2 + 1];
        if (az > z === bz > z) continue;
        const ax = vertices[e * 2];
        const bx = vertices[next[e] * 2];
        if (ax + ((z - az) / (bz - az)) * (bx - ax) > x) turns += bz > az ? 1 : -1;
      }
    }
    return turns;
  }

  const outside = (x: number, z: number) =>
    !(x > bounds.minX && x < bounds.maxX && z > bounds.minZ && z < bounds.maxZ);

  function isBlocked(x: number, z: number, radius: number): boolean {
    if (outside(x, z)) return true;
    gather(x - radius, z - radius, x + radius, z + radius);
    if (clearance(x, z, radius) < radius) return true;
    return winding(x, z) !== 0;
  }

  /** Pushes `p` out of every gathered edge and trunk closer than `radius`; returns false if none was. */
  const p = { x: 0, z: 0 };
  function pushOut(radius: number): boolean {
    let pushed = false;
    for (let k = 0; k < nearCount; k++) {
      const e = near[k];
      const ax = vertices[e * 2];
      const az = vertices[e * 2 + 1];
      const dx = vertices[next[e] * 2] - ax;
      const dz = vertices[next[e] * 2 + 1] - az;
      const t = closestParam(p.x, p.z, ax, az, ax + dx, az + dz);
      const qx = ax + dx * t;
      const qz = az + dz * t;
      let nx = p.x - qx;
      let nz = p.z - qz;
      let d = Math.hypot(nx, nz);
      if (d >= radius) continue;
      if (d < 1e-9) {
        // On the edge itself: leave along the wall normal.
        nx = -dz;
        nz = dx;
        d = Math.hypot(nx, nz) || 1;
      }
      p.x = qx + (nx / d) * (radius + SKIN);
      p.z = qz + (nz / d) * (radius + SKIN);
      pushed = true;
    }
    for (let k = 0; k < nearTrunkCount; k++) {
      const t = nearTrunks[k] * 4;
      const reach = radius + trunks[t + 2];
      const nx = p.x - trunks[t];
      const nz = p.z - trunks[t + 1];
      const d = Math.hypot(nx, nz);
      if (d >= reach) continue;
      p.x = trunks[t] + (d < 1e-9 ? reach + SKIN : (nx / d) * (reach + SKIN));
      p.z = trunks[t + 1] + (d < 1e-9 ? 0 : (nz / d) * (reach + SKIN));
      pushed = true;
    }
    return pushed;
  }

  function crosses(x0: number, z0: number, x1: number, z1: number): boolean {
    for (let k = 0; k < nearCount; k++) {
      const e = near[k];
      const n = next[e] * 2;
      if (segmentsCross(x0, z0, x1, z1, vertices[e * 2], vertices[e * 2 + 1], vertices[n], vertices[n + 1])) {
        return true;
      }
    }
    return false;
  }

  /**
   * Slides a circle from `from` by (dx, dz) in moves of at most half the radius and writes where it
   * ends into `out`. The result is never inside a ring and never further from `from` than asked.
   */
  function moveCircle(
    from: Position,
    dx: number,
    dz: number,
    radius: number,
    out: Position = { x: 0, z: 0 },
  ): Position {
    let x = from.x;
    let z = from.z;
    const length = Math.hypot(dx, dz);
    if (Number.isFinite(x + z + length) && length > 0) {
      const moves = Math.ceil(length / (radius / 2));
      const reach = length / moves;
      const margin = radius + reach;
      for (let i = 0; i < moves; i++) {
        p.x = x + dx / moves;
        p.z = z + dz / moves;
        gather(x - margin, z - margin, x + margin, z + margin);
        for (let pass = 0; pass < PASSES && pushOut(radius); pass++);
        const moved = Math.hypot(p.x - x, p.z - z);
        if (moved > reach) {
          p.x = x + ((p.x - x) * reach) / moved;
          p.z = z + ((p.z - z) * reach) / moved;
        }
        // Refuse a move that crosses a wall or ends deeper in one than it started.
        const needed = Math.min(radius - TOLERANCE, clearance(x, z, radius));
        const free = Number.isFinite(p.x + p.z) && !crosses(x, z, p.x, p.z);
        if (!free || clearance(p.x, p.z, radius) < needed - 1e-9) break;
        x = p.x;
        z = p.z;
      }
    }
    out.x = x;
    out.z = z;
    return out;
  }

  const hit: Hit = { distance: 0, nx: 0, nz: 0, kind: 0, building: 0 };

  /**
   * 2.5D ray: walks the grid in x/z and returns the nearest wall or trunk the ray meets below its top,
   * or null. Bounds stop rays and water does not; trunks thinner than `minTrunk` metres in radius let it
   * through, all of them with `Infinity`. The returned object is reused by the next call.
   */
  function raycast(
    ox: number,
    oy: number,
    oz: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    maxDistance: number,
    minTrunk = 0,
  ): Hit | null {
    const length = Math.hypot(dirX, dirY, dirZ);
    if (outside(ox, oz) || !Number.isFinite(length) || length === 0) return null;
    const dx = dirX / length;
    const dy = dirY / length;
    const dz = dirZ / length;
    if (Math.abs(dx) < 1e-12 && Math.abs(dz) < 1e-12) return null;
    let c = col(ox);
    let r = row(oz);
    const stepC = dx > 0 ? 1 : -1;
    const stepR = dz > 0 ? 1 : -1;
    const deltaX = dx !== 0 ? cell / Math.abs(dx) : Infinity;
    const deltaZ = dz !== 0 ? cell / Math.abs(dz) : Infinity;
    let nextX = dx !== 0 ? (bounds.minX + (c + (dx > 0 ? 1 : 0)) * cell - ox) / dx : Infinity;
    let nextZ = dz !== 0 ? (bounds.minZ + (r + (dz > 0 ? 1 : 0)) * cell - oz) / dz : Infinity;
    let best = Infinity;
    mark++;
    while (c >= 0 && c < cols && r >= 0 && r < rows) {
      const i = r * cols + c;
      for (let k = offsets[i]; k < offsets[i + 1]; k++) {
        const e = edges[k];
        if (seen[e] === mark || edgeKind[e] === EDGE_WATER) continue;
        seen[e] = mark;
        const ax = vertices[e * 2];
        const az = vertices[e * 2 + 1];
        const ex = vertices[next[e] * 2] - ax;
        const ez = vertices[next[e] * 2 + 1] - az;
        const denom = dx * ez - dz * ex;
        if (denom === 0) continue;
        const t = ((ax - ox) * ez - (az - oz) * ex) / denom;
        const s = ((ax - ox) * dz - (az - oz) * dx) / denom;
        if (t < 0 || t >= best || t > maxDistance || s < -1e-9 || s > 1 + 1e-9) continue;
        if (oy + dy * t >= edgeHeight[e]) continue;
        best = t;
        const normalLength = Math.hypot(ex, ez);
        hit.distance = t;
        hit.nx = -ez / normalLength;
        hit.nz = ex / normalLength;
        hit.kind = edgeKind[e];
        hit.building = edgeBuilding[e];
      }
      for (let k = trunkStart[i]; k < trunkStart[i + 1]; k++) {
        const n = trunkList[k];
        if (seenTrunk[n] === mark) continue;
        seenTrunk[n] = mark;
        const radius = trunks[n * 4 + 2];
        if (radius < minTrunk) continue;
        const fx = ox - trunks[n * 4];
        const fz = oz - trunks[n * 4 + 1];
        // Where the ray enters the circle; a ray from inside leaves freely.
        const a = dx * dx + dz * dz;
        const b = fx * dx + fz * dz;
        const c2 = fx * fx + fz * fz - radius * radius;
        const root = b * b - a * c2;
        if (c2 <= 0 || root < 0) continue;
        const t = (-b - Math.sqrt(root)) / a;
        if (t < 0 || t >= best || t > maxDistance || oy + dy * t >= trunks[n * 4 + 3]) continue;
        best = t;
        hit.distance = t;
        hit.nx = (fx + dx * t) / radius;
        hit.nz = (fz + dz * t) / radius;
        hit.kind = HIT_TRUNK;
        hit.building = 0;
      }
      const exit = Math.min(nextX, nextZ);
      // A hit beyond this cell may still be beaten by an edge in a nearer cell.
      if (best <= exit || exit > maxDistance) break;
      if (nextX < nextZ) {
        c += stepC;
        nextX += deltaX;
      } else {
        r += stepR;
        nextZ += deltaZ;
      }
    }
    return best <= maxDistance ? hit : null;
  }

  /** Whether a wall, fence or water lies between two points; trunks do not count. */
  function barred(x0: number, z0: number, x1: number, z1: number): boolean {
    gather(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1));
    return crosses(x0, z0, x1, z1);
  }

  return {
    moveCircle,
    raycast,
    isBlocked,
    barred,
    spawns: (): readonly Spawn[] => world.spawns ?? [],
  };
}

export type WorldQuery = ReturnType<typeof createWorldQuery>;
