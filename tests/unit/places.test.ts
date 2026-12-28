import { describe, expect, it } from 'vitest';
import { applyLandmarks, parseLandmarks } from '../../tools/map-builder/landmarks.ts';
import {
  flagNeutral,
  nearNeutral,
  neutralReason,
  osmPlaces,
  siteKind,
} from '../../tools/map-builder/places.ts';
import { xzToLonLat } from '../../src/geo/projection.ts';
import { box, footprint, osmNode, osmWay } from './support.ts';

describe('neutralReason', () => {
  it.each([
    [{ amenity: 'place_of_worship' }],
    [{ amenity: 'monastery' }],
    [{ building: 'pagoda' }],
    [{ building: 'mosque' }],
    [{ man_made: 'stupa' }],
    [{ man_made: 'tower', 'tower:type': 'pagoda' }],
    [{ historic: 'temple' }],
    [{ landuse: 'religious' }],
    [{ name: 'ရွှေဘုရား' }],
    [{ 'name:en': 'Golden Pagoda' }],
    [{ name: 'ဘုန်းကြီးကျောင်း' }],
  ])('flags %o', (tags) => {
    expect(neutralReason(tags)).not.toBeNull();
    expect(siteKind(tags)).toBe('worship');
  });

  it.each([
    [{ amenity: 'school', name: 'ကျောင်း' }],
    [{ highway: 'residential', name: 'Pagoda Road' }],
    [{ waterway: 'stream', name: 'Temple Creek' }],
    [{ building: 'yes' }],
    [{ historic: 'boundary_stone' }],
  ])('does not flag %o', (tags) => {
    expect(neutralReason(tags)).toBeNull();
  });
});

describe('osmPlaces', () => {
  const market = [...box(100, 100, 140, 140), box(100, 100, 140, 140)[0]];
  const places = osmPlaces([
    osmNode(1, [10, 10], { amenity: 'bank', 'name:en': 'Bank', name: 'ဘဏ်' }),
    osmNode(2, [1500, 0], { amenity: 'bank' }),
    osmNode(3, [20, 20], { name: 'just a name' }),
    osmWay(4, market, { amenity: 'marketplace', name: 'Market' }),
    osmWay(5, market, { highway: 'service', amenity: 'parking' }),
    { ...osmWay(6, market, { leisure: 'park' }), geometry: [] },
  ]);

  it('keeps POIs in the Tamu Core with kind, name and outline', () => {
    expect(places.map((p) => p.ref)).toEqual(['node/1', 'way/4']);
    expect(places[0]).toMatchObject({ kind: 'bank', name: 'Bank', ring: null });
    expect(places[1]).toMatchObject({ kind: 'market', name: 'Market' });
    expect(places[1].ring).toHaveLength(4);
    expect(places[1].x).toBeCloseTo(120, 3);
  });
});

describe('Neutral Sites', () => {
  const inside = footprint(box(0, 0, 10, 10), 3, 1);
  const beside = footprint(box(100, 0, 110, 10), 3, 2);
  const inArea = footprint(box(200, 0, 210, 10), 3, 3);
  const far = footprint(box(300, 0, 310, 10), 3, 4);
  const footprints = [inside, beside, inArea, far];
  const compound = [...box(190, -20, 230, 30), box(190, -20, 230, 30)[0]];
  const places = osmPlaces([
    osmNode(1, [5, 5], { amenity: 'place_of_worship' }),
    osmNode(2, [118, 5], { man_made: 'pagoda' }),
    osmWay(3, compound, { landuse: 'religious' }),
  ]);
  const matches = flagNeutral(footprints, places);

  it('flags the footprint under a node, the nearest one beside it, and all in an area', () => {
    expect(matches.map((m) => m.buildings)).toEqual([[1], [2], [3]]);
    expect(footprints.map((f) => f.neutral)).toEqual([true, true, true, false]);
  });

  it('keeps 25 m clear around nodes, areas and flagged buildings', () => {
    expect(nearNeutral(5, 29, footprints, places)).toBe(true);
    expect(nearNeutral(5, 36, footprints, places)).toBe(false);
    expect(nearNeutral(200, 50, footprints, places)).toBe(true);
    expect(nearNeutral(80, 5, footprints, places)).toBe(true);
    expect(nearNeutral(305, 5, footprints, places)).toBe(false);
  });
});

describe('Landmark Overrides', () => {
  const at = (x: number, z: number) => {
    const [lon, lat] = xzToLonLat(x, z);
    return { lat, lon };
  };

  it('reads entries and refuses mistakes', () => {
    expect(parseLandmarks('{"overrides": []}')).toEqual([]);
    const ok = { name: 'Market', lat: 24.2, lon: 94.3, height: 9, color: '#aabbcc', neutral: false };
    expect(parseLandmarks(JSON.stringify({ overrides: [ok] }))).toEqual([ok]);
    for (const bad of [
      { ...ok, name: '' },
      { ...ok, lat: 'north' },
      { ...ok, height: 2 },
      { ...ok, color: 'red' },
      { ...ok, neutral: 'yes' },
      { ...ok, heigth: 9 },
    ]) {
      expect(() => parseLandmarks(JSON.stringify({ overrides: [bad] }))).toThrow(/Landmark Override/);
    }
    expect(() => parseLandmarks('{}')).toThrow(/overrides/);
  });

  it('applies to the one footprint under the point', () => {
    const house = footprint(box(0, 0, 10, 10), 3.2, 11);
    const [applied] = applyLandmarks([house], [{ name: 'Shrine', ...at(5, 5), height: 12, neutral: true }]);
    expect(applied).toEqual({ name: 'Shrine', id: 11, height: 12, neutral: true });
    expect(house).toMatchObject({ height: 12, neutral: true });
  });

  it('fails when the point is under no footprint or under two', () => {
    const houses = [footprint(box(0, 0, 10, 10)), footprint(box(5, 5, 15, 15))];
    expect(() => applyLandmarks(houses, [{ name: 'Nothing', ...at(50, 50) }])).toThrow(/matches 0/);
    expect(() => applyLandmarks(houses, [{ name: 'Both', ...at(7, 7) }])).toThrow(/matches 2/);
  });
});
