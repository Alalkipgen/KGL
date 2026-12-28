import { describe, expect, it } from 'vitest';
import { pointInRing } from '../../src/geo/rings.ts';
import { distanceToSegment } from '../../src/geo/segments.ts';
import { PROP } from '../../src/world/format.ts';
import { distanceToRing } from '../../tools/map-builder/places.ts';
import { along, PLANT_CLEARANCE, placeProps, type PropInput } from '../../tools/map-builder/props.ts';
import { roadWays } from '../../tools/map-builder/roads.ts';
import { box, footprint, osmWay } from './support.ts';

const houses = [-100, -75, -50, -25, 0, 25, 50, 75].flatMap((x, i) => [
  footprint(box(x, -20, x + 10, -12), 3.2, i * 2 + 1),
  footprint(box(x, 12, x + 10, 20), 3.2, i * 2 + 2),
]);
const ways = roadWays([
  osmWay(
    1,
    [
      [-150, 0],
      [150, 0],
    ],
    { highway: 'primary' },
  ),
  osmWay(
    2,
    [
      [110, -150],
      [110, 150],
    ],
    { highway: 'residential' },
  ),
]);
const pond = box(20, 40, 60, 80);
const market = box(-80, 40, -40, 80);
const spawn = { x: 15, z: 8 };
const input: PropInput = {
  footprints: houses,
  ways,
  water: { area: [[pond]] },
  places: [{ ref: 'm', x: -60, z: 60, ring: market, name: '', kind: 'market', neutral: null }],
  spawns: [spawn],
};

describe('placeProps', () => {
  const props = placeProps(input);

  it('always gives the same props', () => {
    expect(placeProps(input)).toEqual(props);
  });

  it('keeps props out of buildings, roads, water, the market and Spawn Points', () => {
    for (const { x, z, kind, scale } of props) {
      for (const { ring } of houses) {
        expect(distanceToRing(x, z, ring)).toBeGreaterThanOrEqual(PLANT_CLEARANCE[kind] * scale - 1e-9);
      }
      for (const { points, roadClass } of ways) {
        const [[ax, az], [bx, bz]] = points;
        const half = roadClass === 'primary' ? 4 : 2.5;
        expect(distanceToSegment(x, z, ax, az, bx, bz)).toBeGreaterThanOrEqual(half);
      }
      expect(pointInRing(x, z, pond)).toBe(false);
      expect(distanceToRing(x, z, market)).toBeGreaterThanOrEqual(2);
      expect(Math.hypot(x - spawn.x, z - spawn.z)).toBeGreaterThanOrEqual(3);
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeLessThan(1000);
    }
  });

  it('lines the streets with shade trees and wired utility poles', () => {
    const beside = props.filter(({ x, z }) => Math.abs(x - 110) < 9 && Math.abs(z) < 150);
    expect(beside.some(({ kind }) => kind === PROP.shade)).toBe(true);
    const wired = beside.flatMap((prop) => (prop.kind === PROP.pole && prop.wire?.length ? [prop.wire] : []));
    expect(wired.length).toBeGreaterThan(3);
    for (const { length } of wired) expect(length).toBeLessThanOrEqual(45);
  });
});

describe('along', () => {
  it('spaces points evenly along a line, half a step in from its start', () => {
    const found = along(
      [
        [0, 0],
        [10, 0],
      ],
      4,
    );
    expect(found.map(({ at }) => at[0])).toEqual([2, 6, 10]);
    expect(found[0].way).toEqual([1, 0]);
  });
});
