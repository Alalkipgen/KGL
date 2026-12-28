import { describe, expect, it } from 'vitest';
import { EDGE_BOUNDS, EDGE_BUILDING, HIT_TRUNK } from '../../src/world/format.ts';
import { createWorldQuery } from '../../src/world/world-query.ts';
import { box, footprint, worldOf } from './support.ts';

const R = 0.4;
/** A house, a 10 cm fence, a corner of two walls, a courtyard and a pond. */
const { query } = worldOf(
  [
    footprint(box(10, -5, 20, 5), 3.2, 1),
    footprint(box(30, -20, 30.1, 20), 3.2, 2),
    footprint(box(-30, -10, -10, -9), 6.5, 3),
    footprint(box(-11, -9, -10, 10), 6.5, 4),
    footprint(box(100, 100, 130, 103), 3, 5),
    footprint(box(100, 127, 130, 130), 3, 6),
    footprint(box(100, 103, 103, 127), 3, 7),
    footprint(box(127, 103, 130, 127), 3, 8),
  ],
  [[box(-10, 30, 10, 50)]],
);

describe('moveCircle', () => {
  it('moves freely in the open', () => {
    const end = query.moveCircle({ x: 0, z: 0 }, 3, -2, R);
    expect(end.x).toBeCloseTo(3);
    expect(end.z).toBeCloseTo(-2);
  });

  it('stops at a wall and slides along it', () => {
    const head = query.moveCircle({ x: 5, z: 0 }, 10, 0, R);
    expect(head.x).toBeGreaterThan(9.5);
    expect(head.x).toBeLessThan(9.61);
    const slide = query.moveCircle({ x: 9, z: 0 }, 2, 3, R);
    expect(slide.x).toBeLessThanOrEqual(9.61);
    expect(slide.z).toBeGreaterThan(2);
  });

  it('never tunnels through a thin fence, however long the move', () => {
    for (const dx of [5, 50, 500]) {
      const end = query.moveCircle({ x: 25, z: 1 }, dx, 0.3, R);
      expect(end.x).toBeLessThan(30 - R + 0.011);
    }
  });

  it('stops in a concave corner instead of passing it', () => {
    const end = query.moveCircle({ x: -15, z: -5 }, 20, -20, R);
    expect(end.x).toBeLessThan(-11 - R + 0.011);
    expect(end.z).toBeGreaterThan(-9 + R - 0.011);
    expect(query.isBlocked(end.x, end.z, R - 0.01)).toBe(false);
  });

  it('rounds a convex corner', () => {
    const end = query.moveCircle({ x: 8, z: 5.2 }, 8, -0.1, R);
    expect(end.x).toBeGreaterThan(12);
    expect(end.z).toBeGreaterThanOrEqual(5 + R - 0.011);
  });

  it('stays inside a courtyard and inside the Tamu Core', () => {
    const inYard = query.moveCircle({ x: 115, z: 115 }, 100, 40, R);
    expect(inYard.x).toBeLessThan(127);
    expect(inYard.z).toBeLessThan(127);
    const atEdge = query.moveCircle({ x: 990, z: 990 }, 100, 100, R);
    expect(atEdge.x).toBeLessThanOrEqual(1000 - R + 0.011);
    expect(atEdge.z).toBeLessThanOrEqual(1000 - R + 0.011);
  });

  it('keeps the start for impossible input and writes into the given object', () => {
    const out = { x: 0, z: 0 };
    expect(query.moveCircle({ x: 1, z: 2 }, NaN, 1, R, out)).toBe(out);
    expect(out).toEqual({ x: 1, z: 2 });
    expect(query.moveCircle({ x: 1, z: 2 }, Infinity, 0, R)).toEqual({ x: 1, z: 2 });
    expect(query.moveCircle({ x: 1, z: 2 }, 0, 0, R)).toEqual({ x: 1, z: 2 });
  });
});

describe('isBlocked', () => {
  it('is true inside, near a wall and outside the Core, false in the open', () => {
    expect(query.isBlocked(15, 0, 0)).toBe(true);
    expect(query.isBlocked(9.7, 0, R)).toBe(true);
    expect(query.isBlocked(9.5, 0, R)).toBe(false);
    expect(query.isBlocked(0, 40, R)).toBe(true);
    expect(query.isBlocked(115, 115, R)).toBe(false);
    expect(query.isBlocked(101, 115, R)).toBe(true);
    expect(query.isBlocked(-999, 0, R)).toBe(false);
    expect(query.isBlocked(-1000, 0, R)).toBe(true);
    expect(query.isBlocked(5000, 0, R)).toBe(true);
  });
});

describe('raycast', () => {
  it('returns the nearest wall with its normal and building', () => {
    const hit = query.raycast(0, 1.7, 0, 1, 0, 0, 100)!;
    expect(hit.distance).toBeCloseTo(10);
    expect([hit.nx, hit.nz]).toEqual([-1, expect.closeTo(0)]);
    expect(hit).toMatchObject({ kind: EDGE_BUILDING, building: 1 });
  });

  it('passes over walls lower than the ray', () => {
    // Climbing from the eye: 3.2 m is cleared before the house, so only the far fence or nothing is hit.
    expect(query.raycast(0, 1.7, 0, 1, 0.2, 0, 100)).toBeNull();
    const tall = query.raycast(0, 1.7, 0, -1, 0.3, 0, 100)!;
    expect(tall.building).toBe(4);
  });

  it('passes over water and stops at the Core bounds', () => {
    const over = query.raycast(0, 1.7, 20, 0, 0, 1, 2000)!;
    expect(over.kind).toBe(EDGE_BOUNDS);
    expect(over.distance).toBeCloseTo(980);
    expect(query.raycast(0, 1.7, 0, 0, 0.5, -1, 5000)!.kind).toBe(EDGE_BOUNDS);
  });

  it('returns null beyond the range, from outside and for a vertical ray', () => {
    expect(query.raycast(0, 1.7, 0, 1, 0, 0, 9)).toBeNull();
    expect(query.raycast(2000, 1.7, 0, -1, 0, 0, 100)).toBeNull();
    expect(query.raycast(0, 1.7, 0, 0, 1, 0, 100)).toBeNull();
    expect(query.raycast(0, 1.7, 0, 0, 0, 0, 100)).toBeNull();
  });
});

describe('tree trunks and poles', () => {
  // A 3 m tree beside an 8 m pole that stands on a cell corner.
  const { data } = worldOf([footprint(box(10, -5, 20, 5), 3.2, 1)]);
  const trunks = createWorldQuery({ ...data, trunks: Float32Array.of(5, 0, 0.3, 3, -8, 8, 0.15, 8) });

  it('stop a walk into them and let it slide past', () => {
    const head = trunks.moveCircle({ x: 0, z: 0 }, 9, 0, R);
    expect(head.x).toBeCloseTo(5 - 0.3 - R, 2);
    const glance = trunks.moveCircle({ x: 3, z: 0.3 }, 5, 0, R);
    expect(glance.x).toBeGreaterThan(6);
    expect(Math.hypot(glance.x - 5, glance.z)).toBeGreaterThanOrEqual(0.3 + R - 0.011);
  });

  it('are blocked places, in every cell they touch', () => {
    expect(trunks.isBlocked(5.5, 0, R)).toBe(true);
    expect(trunks.isBlocked(5.8, 0, R)).toBe(false);
    for (const [dx, dz] of [
      [0.5, 0.1],
      [-0.5, 0.1],
      [0.1, 0.5],
      [0.1, -0.5],
    ])
      expect(trunks.isBlocked(-8 + dx, 8 + dz, R)).toBe(true);
  });

  it('stop rays below their top and let higher ones over', () => {
    const hit = trunks.raycast(0, 1.7, 0, 1, 0, 0, 100)!;
    expect(hit.distance).toBeCloseTo(4.7);
    expect([hit.nx, hit.nz]).toEqual([expect.closeTo(-1), expect.closeTo(0)]);
    expect(hit).toMatchObject({ kind: HIT_TRUNK, building: 0 });
    // Aimed over the 3 m tree, the house behind it is below the ray too.
    expect(trunks.raycast(0, 1.7, 0, 1, 0.4, 0, 100)).toBeNull();
    expect(trunks.raycast(-8, 7, 0, 0, 0, 1, 100)!.kind).toBe(HIT_TRUNK);
    // The camera looks straight past them.
    expect(trunks.raycast(0, 1.7, 0, 1, 0, 0, 100, Infinity)!.distance).toBeCloseTo(10);
  });
});
