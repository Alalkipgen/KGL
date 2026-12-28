/**
 * Render Pack geometry: the walls and roofs of every building, per chunk, with Baked Lighting in linear
 * vertex colours. Walls face outward and roofs face up (ARCHITECTURE.md › Coordinates and winding).
 */
import earcut from 'earcut';
import { chunkOf } from '../../src/geo/areas.ts';
import type { Point } from '../../src/geo/projection.ts';
import { orientRing, roofNormalY, wallNormal } from '../../src/geo/rings.ts';
import { decorate } from './details.ts';
import type { Footprint } from './footprints.ts';
import { linear, roofColour, STUPA_BASE, STUPA_TERRACE, WALL_COLOURS, type Rgb } from './palette.ts';
import { orientedBox, roofPlan, type RoofPlan } from './roofs.ts';

/** Walls start below the ground, so no seam shows. */
export const WALL_BASE = -0.3;
export const PARAPET = 0.3;
/** Fake ambient occlusion: walls darken from full light at this height to AO_GROUND at the ground. */
const AO_HEIGHT = 2.5;
const AO_GROUND = 0.6;
/** Walls up to this height get one row of triangles; taller ones a second row at AO_HEIGHT. */
const ONE_ROW = 3.6;
/** u16 indices; 65,535 itself restarts a primitive in WebGL 2. */
export const MAX_VERTICES = 65_535;

/** Sun high in the south-east: 0.95 on a wall facing it, 0.70 on the far side. */
export function wallShade(nx: number, nz: number): number {
  return 0.825 + 0.125 * (nx + nz) * Math.SQRT1_2;
}

export function ambientShade(y: number): number {
  return y >= AO_HEIGHT ? 1 : AO_GROUND + ((1 - AO_GROUND) * Math.max(0, y)) / AO_HEIGHT;
}

export class Mesh {
  /** x, y, z per vertex, in metres. */
  positions: number[] = [];
  /** r, g, b per vertex, linear, 0–255. */
  colours: number[] = [];
  indices: number[] = [];

  get vertices(): number {
    return this.positions.length / 3;
  }

  vertex([x, z]: Point, y: number, [r, g, b]: Rgb, shade = 1): number {
    this.positions.push(x, y, z);
    this.colours.push(Math.round(r * shade * 255), Math.round(g * shade * 255), Math.round(b * shade * 255));
    return this.vertices - 1;
  }

  triangle(a: number, b: number, c: number) {
    this.indices.push(a, b, c);
  }

  /** A roof or other top face, which must face up. */
  roof(a: number, b: number, c: number) {
    const at = (i: number): Point => [this.positions[i * 3], this.positions[i * 3 + 2]];
    if (!(roofNormalY(at(a), at(b), at(c)) > 0)) throw new Error('a roof triangle faces down');
    this.triangle(a, b, c);
  }

  append(other: Mesh) {
    const base = this.vertices;
    for (const value of other.positions) this.positions.push(value);
    for (const value of other.colours) this.colours.push(value);
    for (const index of other.indices) this.indices.push(base + index);
  }
}

/** Walls around a ring up to `top`; returns the two top vertices of every edge. */
function walls(out: Mesh, ring: readonly Point[], top: number, colour: Rgb, parapet = false) {
  const rows = top <= ONE_ROW ? [WALL_BASE, top] : [WALL_BASE, AO_HEIGHT, top];
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const shade = wallShade(...wallNormal(b[0] - a[0], b[1] - a[1]));
    let below: [number, number] | null = null;
    for (const y of rows) {
      const light = shade * ambientShade(y);
      const row: [number, number] = [out.vertex(a, y, colour, light), out.vertex(b, y, colour, light)];
      if (below) {
        out.triangle(below[0], below[1], row[1]);
        out.triangle(below[0], row[1], row[0]);
        // The top row is drawn from both sides, so a parapet has an inner face seen from above.
        if (parapet && y === top) {
          out.triangle(below[0], row[1], below[1]);
          out.triangle(below[0], row[0], row[1]);
        }
      }
      below = row;
    }
    return below!;
  });
}

function flatRoof(out: Mesh, ring: readonly Point[], y: number, colour: Rgb) {
  const base = out.vertices;
  for (const point of ring) out.vertex(point, y, colour);
  const triangles = earcut(ring.flat());
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = [triangles[i], triangles[i + 1], triangles[i + 2]];
    const up = roofNormalY(ring[a], ring[b], ring[c]);
    if (up > 0) out.roof(base + a, base + b, base + c);
    else if (up < 0) out.roof(base + a, base + c, base + b);
  }
}

const lerp = ([ax, az]: Point, [bx, bz]: Point, t: number): Point => [ax + (bx - ax) * t, az + (bz - az) * t];

/** A gable or hip roof over four eave corners; gable ends are wall triangles up to the ridge. */
function pitchedRoof(
  out: Mesh,
  plan: RoofPlan,
  height: number,
  colour: Rgb,
  wall: Rgb,
  tops: [number, number][],
) {
  const [c0, c1, c2, c3] = plan.corners!;
  let ridgeA = lerp(c1, c2, 0.5);
  let ridgeB = lerp(c3, c0, 0.5);
  const length = Math.hypot(ridgeB[0] - ridgeA[0], ridgeB[1] - ridgeA[1]);
  if (plan.shape === 'hip' && length) {
    const short = Math.min(
      Math.hypot(c2[0] - c1[0], c2[1] - c1[1]),
      Math.hypot(c0[0] - c3[0], c0[1] - c3[1]),
    );
    const t = Math.min(short / 2, Math.max(0, length / 2 - 0.05)) / length;
    [ridgeA, ridgeB] = [lerp(ridgeA, ridgeB, t), lerp(ridgeB, ridgeA, t)];
  }
  const top = height + plan.rise;
  const [e0, e1, e2, e3] = [c0, c1, c2, c3].map((c) => out.vertex(c, height, colour));
  const a = out.vertex(ridgeA, top, colour);
  const b = out.vertex(ridgeB, top, colour);
  out.roof(e0, e1, a);
  out.roof(e0, a, b);
  out.roof(e2, e3, b);
  out.roof(e2, b, a);
  if (plan.shape === 'hip') {
    out.roof(e1, e2, a);
    out.roof(e3, e0, b);
    return;
  }
  for (const [from, to, apex, index] of [
    [c1, c2, ridgeA, 1],
    [c3, c0, ridgeB, 3],
  ] as const) {
    const shade = wallShade(...wallNormal(to[0] - from[0], to[1] - from[1]));
    // On the footprint's own walls the gable end reuses their top vertices.
    const [start, end] =
      plan.offset === null
        ? [out.vertex(from, height, wall, shade), out.vertex(to, height, wall, shade)]
        : tops[(plan.offset + index) % 4];
    out.triangle(start, end, out.vertex(apex, top, wall, shade));
  }
}

/** [share of the height above the base, share of the radius] from the drum to the tip of a stupa. */
const STUPA_PROFILE: [number, number][] = [
  [0, 1],
  [0.1, 0.85],
  [0.1, 0.62],
  [0.2, 0.6],
  [0.42, 0.5],
  [0.55, 0.24],
  [0.6, 0.28],
  [0.8, 0.08],
  [1, 0],
];

/** A red-brown base on the footprint with an eight-sided gold stupa on top of it. */
function stupa(out: Mesh, { ring, x, z, height }: Footprint, gold: Rgb) {
  const base = Math.min(3, height / 3);
  walls(out, ring, base, linear(STUPA_BASE));
  flatRoof(out, ring, base, linear(STUPA_TERRACE));
  const radius = 0.3 * orientedBox(ring).short;
  const octagon = (r: number) =>
    orientRing(
      Array.from({ length: 8 }, (_, i): Point => {
        const angle = (i * Math.PI) / 4;
        return [x + r * Math.cos(angle), z - r * Math.sin(angle)];
      }),
    );
  for (let i = 0; i + 1 < STUPA_PROFILE.length; i++) {
    const [[h0, r0], [h1, r1]] = [STUPA_PROFILE[i], STUPA_PROFILE[i + 1]];
    const [y0, y1] = [base + h0 * (height - base), base + h1 * (height - base)];
    const [outer, inner] = [octagon(radius * r0), octagon(radius * r1)];
    for (let k = 0; k < 8; k++) {
      const [a, b] = [outer[k], outer[(k + 1) % 8]];
      const [c, d] = [inner[(k + 1) % 8], inner[k]];
      const shade = y0 === y1 ? 1 : wallShade(...wallNormal(b[0] - a[0], b[1] - a[1]));
      const corners = [out.vertex(a, y0, gold, shade), out.vertex(b, y0, gold, shade)];
      const upper = out.vertex(c, y1, gold, shade);
      if (y0 === y1) out.roof(corners[0], corners[1], upper);
      else out.triangle(corners[0], corners[1], upper);
      if (r1 === 0) continue;
      const last = out.vertex(d, y1, gold, shade);
      if (y0 === y1) out.roof(corners[0], upper, last);
      else out.triangle(corners[0], upper, last);
    }
  }
}

export function building(out: Mesh, footprint: Footprint) {
  const { ring, id, height, color, roofColor } = footprint;
  const wall = linear(color ?? WALL_COLOURS[(id >>> 3) % WALL_COLOURS.length]);
  const cover = linear(roofColor ?? roofColour(id));
  const plan = roofPlan(footprint);
  if (plan.shape === 'stupa') return stupa(out, footprint, wall);
  decorate(out, footprint);
  if (plan.shape === 'flat') {
    walls(out, ring, height + PARAPET, wall, true);
    flatRoof(out, ring, height, cover);
    return;
  }
  const tops = walls(out, ring, height, wall);
  pitchedRoof(out, plan, height, cover, wall, tops);
}

export interface Chunk {
  /** Row × 4 + column. */
  chunk: number;
  /** One primitive each, more than one only past MAX_VERTICES. */
  parts: Mesh[];
}

/** Buildings grouped by the chunk of their footprint centre, never clipped. */
export function buildChunks(footprints: readonly Footprint[]): Chunk[] {
  const chunks = new Map<number, Mesh[]>();
  for (const footprint of footprints) {
    const mesh = new Mesh();
    building(mesh, footprint);
    const chunk = chunkOf(footprint.x, footprint.z);
    const parts = chunks.get(chunk) ?? [new Mesh()];
    chunks.set(chunk, parts);
    if (parts.at(-1)!.vertices + mesh.vertices > MAX_VERTICES) parts.push(new Mesh());
    parts.at(-1)!.append(mesh);
  }
  return [...chunks].sort((a, b) => a[0] - b[0]).map(([chunk, parts]) => ({ chunk, parts }));
}
