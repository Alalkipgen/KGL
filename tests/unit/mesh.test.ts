import { describe, expect, it } from 'vitest';
import type { Point } from '../../src/geo/projection.ts';
import type { Footprint } from '../../tools/map-builder/footprints.ts';
import { buildChunks, building, MAX_VERTICES, Mesh } from '../../tools/map-builder/mesh.ts';
import { linear } from '../../tools/map-builder/palette.ts';
import { roofPlan } from '../../tools/map-builder/roofs.ts';
import { box, footprint } from './support.ts';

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

/** Red channel of the lowest and highest vertex at a corner of the wall facing `facing`. */
function light(mesh: Mesh, [x, z]: Point, y: number): number[] {
  const found: number[] = [];
  for (let v = 0; v < mesh.vertices; v++) {
    const [px, py, pz] = mesh.positions.slice(v * 3, v * 3 + 3);
    if (px === x && pz === z && Math.abs(py - y) < 1e-9) found.push(mesh.colours[v * 3]);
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
