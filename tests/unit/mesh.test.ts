import { describe, expect, it } from 'vitest';
import type { Point } from '../../src/geo/projection.ts';
import { SURFACE, SURFACE_SPAN } from '../../src/world/format.ts';
import type { Footprint } from '../../tools/map-builder/footprints.ts';
import { buildChunks, building, MAX_VERTICES, Mesh } from '../../tools/map-builder/mesh.ts';
import { linear } from '../../tools/map-builder/palette.ts';
import { roadWays } from '../../tools/map-builder/roads.ts';
import { roofPlan } from '../../tools/map-builder/roofs.ts';
import { box, footprint, osmWay } from './support.ts';

const house = (): Footprint => ({ ...footprint(box(0, 0, 10, 8), 3.2, 1), color: '#ffffff' });

function meshOf(f = house()) {
  const mesh = new Mesh();
  building(mesh, f);
  return mesh;
}

/** The unit normal of triangle i by its winding, as Three.js sees the front face. */
function normal(mesh: Mesh, i: number): [number, number, number] {
  const [a, b, c] = [0, 1, 2].map((k) => {
    const v = mesh.indices[i * 3 + k] * 3;
    return mesh.positions.slice(v, v + 3);
  });
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const length = Math.hypot(...n);
  return [n[0] / length, n[1] / length, n[2] / length];
}

const triangles = (mesh: Mesh) => mesh.indices.length / 3;

/** The surface and bay coordinate a vertex tells the shader. */
function code(mesh: Mesh, v: number) {
  const value = mesh.colours[v * 4 + 3] - 1;
  return { surface: Math.floor(value / SURFACE_SPAN), bay: value % SURFACE_SPAN };
}

/** Red channel of every vertex at one corner and height. */
function light(mesh: Mesh, [x, z]: Point, y: number): number[] {
  const found: number[] = [];
  for (let v = 0; v < mesh.vertices; v++) {
    const [px, py, pz] = mesh.positions.slice(v * 3, v * 3 + 3);
    if (px === x && pz === z && Math.abs(py - y) < 1e-9) found.push(mesh.colours[v * 4]);
  }
  return found;
}

describe('building', () => {
  it('faces its walls outward and its roof up', () => {
    const mesh = meshOf();
    expect(roofPlan(house()).shape).toMatch(/gable|hip/);
    for (let i = 0; i < triangles(mesh); i++) {
      const [nx, ny, nz] = normal(mesh, i);
      const a = mesh.indices[i * 3];
      const [x, z] = [mesh.positions[a * 3], mesh.positions[a * 3 + 2]];
      if (ny > 0.1) continue; // a roof slope
      expect(Math.abs(ny)).toBeLessThan(1e-9);
      // Outward: away from the middle of the house.
      expect(nx * (x - 5) + nz * (z - 4)).toBeGreaterThan(0);
    }
  });

  it('lights the south-east walls more than the north-west ones and darkens the ground', () => {
    const mesh = meshOf();
    // (10, 8) is the south-east corner and (0, 0) the north-west one.
    const [top] = light(mesh, [10, 8], 3.2);
    const [dim] = light(mesh, [0, 0], 3.2);
    const [ground] = light(mesh, [10, 8], -0.3);
    expect(top).toBeGreaterThan(dim);
    expect(ground).toBeLessThan(top);
  });

  it('writes linear colours', () => {
    expect(linear('#808080')[0]).toBeCloseTo(0.216, 3);
    expect(linear('#ffffff')).toEqual([1, 1, 1]);
  });

  it('counts window bays along the walls and marks the pitched roof as metal sheets', () => {
    const mesh = meshOf();
    const wallBays = new Set<number>();
    const surfaces = new Set<number>();
    for (let v = 0; v < mesh.vertices; v++) {
      const { surface, bay } = code(mesh, v);
      surfaces.add(surface);
      if (mesh.positions[v * 3 + 1] === -0.3) wallBays.add(bay);
    }
    // Walls of 10 m and 8 m both hold three 3 m bays.
    expect([...wallBays]).toEqual(expect.arrayContaining([0, 3]));
    expect(surfaces).toContain(SURFACE.metal);
    expect(surfaces).toContain(SURFACE.door);
  });

  it('keeps flat roofs for large or irregular footprints and pitched ones for long narrow ones', () => {
    expect(roofPlan(footprint(box(0, 0, 30, 30))).shape).toBe('flat');
    expect(roofPlan(footprint(box(0, 0, 60, 10))).shape).toMatch(/gable|hip/);
    const corner: Point[] = [
      [0, 0],
      [0, 10],
      [4, 10],
      [4, 4],
      [10, 4],
      [10, 0],
    ];
    expect(roofPlan(footprint(corner)).shape).toBe('flat');
    expect(roofPlan({ ...footprint(corner), roof: 'gable' }).shape).toBe('flat');
    const flat = meshOf({ ...house(), ...footprint(corner) });
    expect(Math.max(...flat.positions.filter((_, i) => i % 3 === 1))).toBeCloseTo(3.5);
  });

  it('draws a stupa inside its footprint up to the landmark height', () => {
    const mesh = meshOf({ ...footprint(box(0, 0, 20, 20), 18), roof: 'stupa' });
    expect(Math.max(...mesh.positions.filter((_, i) => i % 3 === 1))).toBeCloseTo(18);
    for (let v = 0; v < mesh.vertices; v++) {
      expect(mesh.positions[v * 3]).toBeGreaterThanOrEqual(0);
      expect(mesh.positions[v * 3]).toBeLessThanOrEqual(20);
      expect(mesh.positions[v * 3 + 2]).toBeGreaterThanOrEqual(0);
      expect(mesh.positions[v * 3 + 2]).toBeLessThanOrEqual(20);
    }
  });

  it('keeps market and hospital details close to the walls', () => {
    for (const style of ['market', 'hospital'] as const) {
      const plain = meshOf();
      const dressed = meshOf({ ...house(), id: 0xffffff, style });
      expect(dressed.vertices).toBeGreaterThan(plain.vertices);
      for (let v = 0; v < dressed.vertices; v++) {
        expect(dressed.positions[v * 3]).toBeGreaterThanOrEqual(-1.25);
        expect(dressed.positions[v * 3]).toBeLessThanOrEqual(11.25);
      }
    }
  });
});

describe('buildChunks', () => {
  const road = (highway: string) =>
    roadWays([
      osmWay(
        1,
        [
          [-40, -6],
          [50, -6],
        ],
        { highway },
      ),
    ]);
  const vertices = (chunks: ReturnType<typeof buildChunks>) =>
    chunks.flatMap(({ parts }) =>
      parts.flatMap((part) =>
        Array.from({ length: part.vertices }, (_, v) => ({
          at: part.positions.slice(v * 3, v * 3 + 3),
          ...code(part, v),
        })),
      ),
    );

  it('puts the door on the wall that faces the road', () => {
    const doors = vertices(buildChunks([house()], road('residential'))).filter(
      ({ surface }) => surface === SURFACE.door,
    );
    expect(doors).toHaveLength(4);
    // The road runs north of the house, so the door sits just outside its z = 0 wall.
    for (const { at } of doors) expect(at[2]).toBeCloseTo(-0.04);
  });

  it('paints dashes on the main road only', () => {
    const paint = vertices(buildChunks([], road('primary')));
    expect(paint.length).toBeGreaterThan(0);
    for (const { at } of paint) {
      expect(at[1]).toBeCloseTo(0.02);
      expect(Math.abs(at[2] + 6)).toBeCloseTo(0.07);
    }
    expect(buildChunks([], road('residential'))).toEqual([]);
  });

  it('groups buildings by chunk and splits a chunk before u16 indices run out', () => {
    const many = Array.from({ length: 3000 }, (_, i) => footprint(box(1, 1, 9, 9), 3.2, i + 1));
    const chunks = buildChunks([...many, footprint(box(-900, -900, -890, -890))]);
    expect(chunks.map((c) => c.chunk)).toEqual([0, 10]);
    expect(chunks[1].parts.length).toBeGreaterThan(1);
    for (const { parts } of chunks) {
      for (const part of parts) {
        expect(part.vertices).toBeLessThanOrEqual(MAX_VERTICES);
        expect(part.indices.reduce((high, i) => Math.max(high, i), 0)).toBe(part.vertices - 1);
      }
    }
  });
});
