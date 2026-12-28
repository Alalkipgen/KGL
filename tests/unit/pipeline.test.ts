import { describe, expect, it } from 'vitest';
import { xzToLonLat, type Point } from '../../src/geo/projection.ts';
import { parseWorldPack } from '../../src/world/world-pack.ts';
import { buildWorld, type BuildInput } from '../../tools/map-builder/pipeline.ts';
import { mapReport } from '../../tools/map-builder/report.ts';
import type { RawManifest } from '../../tools/map-builder/raw.ts';
import { box, osmNode, osmWay, rawFootprint } from './support.ts';

/** A street grid with houses, a stream and a pagoda. */
function input(): BuildInput {
  const footprints: [number, number][][] = [];
  for (let x = -180; x < 180; x += 20) {
    for (const z of [-20, 8]) footprints.push(rawFootprint(box(x, z, x + 12, z + 12)));
  }
  const line = (from: Point, to: Point) => [from, to];
  return {
    footprints,
    osm: [
      osmWay(1, line([-200, 0], [200, 0]), { highway: 'residential' }),
      osmWay(2, line([190, -100], [190, 100]), { highway: 'primary' }),
      osmWay(3, line([-100, 60], [200, 60]), { waterway: 'stream' }),
      osmNode(4, [-114, -14], { amenity: 'place_of_worship', 'name:en': 'Pagoda' }),
      osmNode(5, [6, 14], { amenity: 'restaurant', 'name:en': 'Tea shop' }),
      osmWay(6, [...box(-160, -20, -148, -8), box(-160, -20, -148, -8)[0]], { building: 'yes' }),
    ],
  };
}

const manifest = {
  fetchedAt: '2026-01-01',
  sources: { osm: { timestamp: '2026-01-01T00:00:00Z' }, footprints: { uploaded: '2025-01-01' } },
} as RawManifest;

describe('buildWorld', () => {
  const first = buildWorld(input(), []);

  it('gives the same bytes on every run', () => {
    expect(buildWorld(input(), []).bytes).toEqual(first.bytes);
  });

  it('writes what it built', () => {
    const world = parseWorldPack(first.bytes.slice().buffer);
    expect(world.buildings).toHaveLength(36);
    expect(world.spawns.length).toBeGreaterThan(5);
    expect(world.sites.map((s) => s.name)).toEqual(['Pagoda', 'Tea shop']);
    // The pagoda's compound: the house under it and three around it.
    expect(world.buildings.filter((b) => b.neutral)).toHaveLength(4);
  });

  it('keeps spawns clear of the pagoda', () => {
    for (const spawn of first.world.spawns) {
      expect(Math.hypot(spawn.x + 114, spawn.z + 14)).toBeGreaterThanOrEqual(25);
    }
  });

  it('applies Landmark Overrides and fails on a miss', () => {
    // The middle of the western-most house.
    const [lon, lat] = xzToLonLat(-174, -14);
    const at = { lat, lon };
    const built = buildWorld(input(), [{ name: 'Corner house', ...at, height: 12 }]);
    expect(built.landmarks[0]).toMatchObject({ name: 'Corner house', heights: [12, 12] });
    expect(built.world.buildings.some((b) => b.height === 12)).toBe(true);
    expect(() => buildWorld(input(), [{ name: 'Nowhere', lat: 24.2, lon: 94.3 }])).toThrow(/matches 0/);
  });

  it('treats a hand-listed Neutral Site like an OpenStreetMap one', () => {
    // Between the two eastern-most houses.
    const [lon, lat] = xzToLonLat(166, 0);
    const church = { name: 'Church', lat, lon, source: 'owner' };
    const built = buildWorld(input(), [], [church]);
    expect(built.world.sites.at(-1)).toMatchObject({ name: 'Church', kind: 'worship', neutral: true });
    // The pagoda's four and the four around the church.
    expect(built.world.buildings.filter((b) => b.neutral)).toHaveLength(8);
    for (const spawn of built.world.spawns) {
      expect(Math.hypot(spawn.x - 166, spawn.z)).toBeGreaterThanOrEqual(25);
    }
    expect(mapReport(built, manifest, { bytes: 1, sha256: 'abc' })).toContain('Church (owner)');
  });

  it('writes a Map Report with the Alignment Check, Neutral Sites and candidates', () => {
    const report = mapReport(first, manifest, { bytes: first.bytes.length, sha256: 'abc' });
    for (const heading of [
      'Alignment Check',
      'Footprints',
      'Road Graph',
      'Spawn Points',
      'Neutral Sites',
      'World Pack',
    ]) {
      expect(report).toContain(`### ${heading}`);
    }
    expect(report).toContain('**PASS:**');
    expect(report).toContain('Tea shop');
    expect(report).toContain('way/6');
    expect(report).not.toContain('NaN');
    expect(report).not.toContain('undefined');
  });
});
