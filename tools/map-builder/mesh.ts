/**
 * Render Pack geometry: the walls and roofs of every building, per chunk, with Baked Lighting in linear
 * vertex colours. Walls face outward and roofs face up (ARCHITECTURE.md › Coordinates and winding).
 */
import earcut from 'earcut';
import { chunkOf, inCore } from '../../src/geo/areas.ts';
import { distanceToSegment } from '../../src/geo/segments.ts';
import type { Point } from '../../src/geo/projection.ts';
import { orientRing, roofNormalY, wallNormal } from '../../src/geo/rings.ts';
import { MAX_BAYS, SURFACE, surfaceCode } from '../../src/world/format.ts';
import { decorate, door } from './details.ts';
import type { Footprint } from './footprints.ts';
import { along } from './props.ts';
import type { RoadWay } from './roads.ts';
import { boxOf, createSpatialHash } from './shapes.ts';
import {
  DETAILS,
  linear,
  roofColour,
  STUPA_BASE,
  STUPA_TERRACE,
  TIMBER,
  WALL_COLOURS,
  type Rgb,
} from './palette.ts';
import { orientedBox, roofPlan, type RoofPlan } from './roofs.ts';

/** Walls start below the ground, so no seam shows. */
export const WALL_BASE = -0.3;
export const PARAPET = 0.3;
/** Fake ambient occlusion: walls darken from full light at this height to AO_GROUND at the ground. */
const AO_HEIGHT = 2.5;
const AO_GROUND = 0.6;
/** Walls up to this height get one row of triangles; taller ones a second row at AO_HEIGHT. */
const ONE_ROW = 3.6;
/** Metres of paint and metres from dash to dash on the main road. */
const DASH = 3;
const DASH_STEP = 9;
/** A wall this far from every road has no street to face. */
const ROAD_REACH = 30;
/** u16 indices; 65,535 itself restarts a primitive in WebGL 2. */
export const MAX_VERTICES = 65_535;

/** Metres of wall per window bay. */
export const BAY = 3;
const PLAIN = surfaceCode(SURFACE.plain);
/** Warm light on the sun side and cool shade on the far side. */
const WARM: Rgb = [1.04, 1, 0.94];
const COOL: Rgb = [0.93, 0.97, 1.06];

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
  /** r, g, b per vertex, linear, 0–255, and the surface code. */
  colours: number[] = [];
  indices: number[] = [];

  get vertices(): number {
    return this.positions.length / 3;
  }

  vertex([x, z]: Point, y: number, [r, g, b]: Rgb, shade = 1, code = PLAIN): number {
    this.positions.push(x, y, z);
    const byte = (value: number) => Math.round(Math.min(1, value * shade) * 255);
    this.colours.push(byte(r), byte(g), byte(b), code);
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

const tinted = ([r, g, b]: Rgb, shade: number): Rgb => {
  const [x, y, z] = shade > 0.825 ? WARM : COOL;
  return [r * x, g * y, b * z];
};

/** Walls around a ring up to `top`. */
function walls(
  out: Mesh,
  ring: readonly Point[],
  top: number,
  colour: Rgb,
  surface: number = SURFACE.plain,
  parapet = false,
) {
  const rows = top <= ONE_ROW ? [WALL_BASE, top] : [WALL_BASE, AO_HEIGHT, top];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const shade = wallShade(...wallNormal(b[0] - a[0], b[1] - a[1]));
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const bays = length < 1.8 ? 0 : Math.min(MAX_BAYS, Math.max(1, Math.round(length / BAY)));
    const paint = tinted(colour, shade);
    let below: [number, number] | null = null;
    for (const y of rows) {
      const light = shade * ambientShade(y);
      const row: [number, number] = [
        out.vertex(a, y, paint, light, surfaceCode(surface)),
        out.vertex(b, y, paint, light, surfaceCode(surface, bays)),
      ];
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

/** How far the sheets reach past the eaves and past the gable ends, metres. */
const EAVE = 0.45;
const VERGE = 0.3;

/**
 * A gable or hip roof over four eave corners, reaching past the walls so it throws a lip of shade; gable
 * ends are wall triangles up to the ridge. The sheets keep their slope, so they still meet the wall tops.
 */
function pitchedRoof(out: Mesh, plan: RoofPlan, height: number, colour: Rgb, wall: Rgb, surface: number) {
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
  // Bays along the eaves, so the shader can corrugate the sheets down the slope.
  const n = Math.min(MAX_BAYS, Math.max(1, Math.round(Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) / BAY)));
  const metal = (p: Point, y: number, bay: number) =>
    out.vertex(p, y, colour, 1, surfaceCode(SURFACE.metal, bay));
  // u runs along the ridge towards the c1–c2 end, v across it towards c0–c1.
  const centre: Point = [(c0[0] + c1[0] + c2[0] + c3[0]) / 4, (c0[1] + c1[1] + c2[1] + c3[1]) / 4];
  const mid = lerp(c1, c2, 0.5);
  const run = Math.hypot(mid[0] - centre[0], mid[1] - centre[1]) || 1;
  const u: Point = [(mid[0] - centre[0]) / run, (mid[1] - centre[1]) / run];
  const across = (p: Point) => (p[0] - centre[0]) * -u[1] + (p[1] - centre[1]) * u[0];
  const half = (Math.abs(across(c0)) + Math.abs(across(c1))) / 2;
  const lip = Math.min(EAVE, half * 0.3);
  const drop = half ? (plan.rise * lip) / half : 0;
  // A hip's ends slope like its sides, so they reach out as far as the slope's run allows.
  const ridge = Math.hypot(ridgeA[0] - ridgeB[0], ridgeA[1] - ridgeB[1]);
  const hipRun = run - ridge / 2;
  const past = plan.shape === 'hip' ? (half ? (lip * hipRun) / half : 0) : VERGE;
  const shift = (p: Point, along: number, side: number): Point => [
    p[0] + u[0] * along - u[1] * side,
    p[1] + u[1] * along + u[0] * side,
  ];
  const [e0, e1, e2, e3] = [c0, c1, c2, c3].map((c, i) => {
    const eave = shift(c, i === 1 || i === 2 ? past : -past, Math.sign(across(c)) * lip);
    return metal(eave, height - drop, i === 1 || i === 2 ? n : 0);
  });
  const gable = plan.shape === 'gable' ? VERGE : 0;
  const a = metal(shift(ridgeA, gable, 0), top, n);
  const b = metal(shift(ridgeB, -gable, 0), top, 0);
  out.roof(e0, e1, a);
  out.roof(e0, a, b);
  out.roof(e2, e3, b);
  out.roof(e2, b, a);
  if (plan.shape === 'hip') {
    out.roof(e1, e2, a);
    out.roof(e3, e0, b);
    return;
  }
  for (const [from, to, apex] of [
    [c1, c2, ridgeA],
    [c3, c0, ridgeB],
  ]) {
    const shade = wallShade(...wallNormal(to[0] - from[0], to[1] - from[1]));
    const paint = tinted(wall, shade);
    // Bay 0 all over: the wall's surface without windows.
    const corner = (p: Point, y: number) => out.vertex(p, y, paint, shade, surfaceCode(surface));
    out.triangle(corner(from, height), corner(to, height), corner(apex, top));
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

/** Planks on timber and market walls, windows in two styles elsewhere; the hospital has its own. */
function wallSurface({ id, style }: Footprint, colour: string): number {
  if (style === 'market') return SURFACE.planks;
  if (style === 'hospital') return SURFACE.plain;
  if (colour === TIMBER) return SURFACE.timber;
  return (id >>> 7) % 3 === 0 ? SURFACE.shuttered : SURFACE.painted;
}

/** Metres to the nearest road centre line, or Infinity past ROAD_REACH. */
export function roadDistance(ways: readonly RoadWay[]): (point: Point) => number {
  const roads = createSpatialHash<[Point, Point]>(32);
  for (const { points } of ways) {
    for (let i = 0; i + 1 < points.length; i++) {
      roads.insert(boxOf([points[i], points[i + 1]], ROAD_REACH), [points[i], points[i + 1]]);
    }
  }
  return (point) => {
    let best = Infinity;
    for (const [a, b] of roads.query(boxOf([point]))) {
      best = Math.min(best, distanceToSegment(point[0], point[1], a[0], a[1], b[0], b[1]));
    }
    return best <= ROAD_REACH ? best : Infinity;
  };
}

export function building(out: Mesh, footprint: Footprint, distanceToRoad = roadDistance([])) {
  const { ring, id, height, color, roofColor } = footprint;
  const paint = color ?? WALL_COLOURS[(id >>> 3) % WALL_COLOURS.length];
  const wall = linear(paint);
  const cover = linear(roofColor ?? roofColour(id));
  const plan = roofPlan(footprint);
  if (plan.shape === 'stupa') return stupa(out, footprint, wall);
  const surface = wallSurface(footprint, paint);
  decorate(out, footprint);
  door(out, footprint, distanceToRoad);
  if (plan.shape === 'flat') {
    walls(out, ring, height + PARAPET, wall, surface, true);
    flatRoof(out, ring, height, cover);
    return;
  }
  walls(out, ring, height, wall, surface);
  pitchedRoof(out, plan, height, cover, wall, surface);
}

/** Dashed centre lines on the main road, raised just above the ground. */
function markings(ways: readonly RoadWay[], meshFor: (x: number, z: number) => Mesh) {
  const paint = linear(DETAILS.roadPaint);
  for (const { roadClass, points } of ways) {
    if (roadClass !== 'primary') continue;
    for (const {
      at: [x, z],
      way: [dx, dz],
    } of along(points, DASH_STEP)) {
      if (!inCore(x, z)) continue;
      const out = new Mesh();
      const corner = (s: number, side: number) =>
        out.vertex([x + dx * s - dz * side, z + dz * s + dx * side], 0.02, paint);
      const [p, q, r, t] = [
        corner(-DASH / 2, -0.07),
        corner(DASH / 2, -0.07),
        corner(DASH / 2, 0.07),
        corner(-DASH / 2, 0.07),
      ];
      out.roof(p, r, q);
      out.roof(p, t, r);
      meshFor(x, z).append(out);
    }
  }
}

export interface Chunk {
  /** Row × CHUNKS_PER_SIDE + column, as chunkOf gives it. */
  chunk: number;
  /** One primitive each, more than one only past MAX_VERTICES. */
  parts: Mesh[];
}

/** Buildings grouped by the chunk of their footprint centre, never clipped. */
export function buildChunks(footprints: readonly Footprint[], ways: readonly RoadWay[] = []): Chunk[] {
  const chunks = new Map<number, Mesh[]>();
  const distanceToRoad = roadDistance(ways);
  /** The part of the chunk of (x, z) with room for `vertices` more. */
  const partFor = (x: number, z: number, vertices: number): Mesh => {
    const chunk = chunkOf(x, z);
    const parts = chunks.get(chunk) ?? [new Mesh()];
    chunks.set(chunk, parts);
    if (parts.at(-1)!.vertices + vertices > MAX_VERTICES) parts.push(new Mesh());
    return parts.at(-1)!;
  };
  for (const footprint of footprints) {
    const mesh = new Mesh();
    building(mesh, footprint, distanceToRoad);
    partFor(footprint.x, footprint.z, mesh.vertices).append(mesh);
  }
  markings(ways, (x, z) => partFor(x, z, 4));
  return [...chunks].sort((a, b) => a[0] - b[0]).map(([chunk, parts]) => ({ chunk, parts }));
}
