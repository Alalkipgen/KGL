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

  it('flags every footprint within 25 m of a point, and those in an area', () => {
    const near = footprint(box(0, 30, 10, 40), 3, 5);
    const away = footprint(box(0, 40, 10, 50), 3, 6);
    const [compound] = flagNeutral([near, away], osmPlaces([osmNode(1, [5, 6], { amenity: 'monastery' })]));
    expect(compound.buildings).toEqual([5]);
    expect(away.neutral).toBe(false);
  });

  it('flags the footprint under a node, one beside a node, and all in an area', () => {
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
  const parse = (entry: object) => parseLandmarks(JSON.stringify({ overrides: [entry] }));

  it('reads entries and refuses mistakes', () => {
    expect(parseLandmarks('{"overrides": []}')).toEqual([]);
    const one = { name: 'Bank', lat: 24.2, lon: 94.3, height: 9, color: '#aabbcc' };
    const compound = { name: 'Market', outline: 'way/1', maxStoreys: 1, roof: 'gable', style: 'market' };
    for (const ok of [one, compound]) expect(parse(ok)).toEqual([ok]);
    for (const bad of [
      { ...one, name: '' },
      { ...one, lat: 'north' },
      { ...one, height: 2 },
      { ...one, color: 'red' },
      { ...one, roofColor: 'red' },
      { ...one, roof: 'dome' },
      { ...one, style: 'shop' },
      { ...one, heigth: 9 },
      { ...compound, lat: 24.2 },
      { ...compound, outline: 'market' },
      { ...compound, maxStoreys: 0 },
    ]) {
      expect(() => parse(bad)).toThrow(/Landmark Override/);
    }
    expect(() => parseLandmarks('{}')).toThrow(/overrides/);
  });

  it('applies to the one footprint under the point', () => {
    const house = footprint(box(0, 0, 10, 10), 3.2, 11);
    const [applied] = applyLandmarks([house], [{ name: 'Tower', ...at(5, 5), height: 12 }], []);
    expect(applied).toMatchObject({ name: 'Tower', ids: [11], heights: [12, 12] });
    expect(house.height).toBe(12);
  });

  it('applies to every footprint in an outline, and a single building inside wins', () => {
    const tall = footprint(box(0, 0, 10, 10), 9.2, 1);
    const low = footprint(box(20, 0, 30, 10), 3.2, 2);
    const outside = footprint(box(100, 0, 110, 10), 9.2, 3);
    const places = osmPlaces([
      osmWay(7, [...box(-5, -5, 40, 20), box(-5, -5, 40, 20)[0]], { amenity: 'school' }),
    ]);
    const [compound] = applyLandmarks(
      [tall, low, outside],
      [
        { name: 'Hall', ...at(25, 5), height: 8 },
        { name: 'School', outline: 'way/7', maxStoreys: 2, color: '#112233' },
      ],
      places,
    );
    expect(compound.ids).toEqual([1, 2]);
    expect(Math.floor(tall.height / 3)).toBe(2);
    expect(low).toMatchObject({ height: 8, color: '#112233' });
    expect(outside).toMatchObject({ height: 9.2, color: null });
  });

  it('fails when the point is under no footprint or under two, or the outline is unknown', () => {
    const houses = [footprint(box(0, 0, 10, 10)), footprint(box(5, 5, 15, 15))];
    expect(() => applyLandmarks(houses, [{ name: 'Nothing', ...at(50, 50) }], [])).toThrow(/matches 0/);
    expect(() => applyLandmarks(houses, [{ name: 'Both', ...at(7, 7) }], [])).toThrow(/matches 2/);
    expect(() => applyLandmarks(houses, [{ name: 'Gone', outline: 'way/9' }], [])).toThrow(/no outline/);
  });
});
