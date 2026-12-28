import { describe, expect, it } from 'vitest';
import {
  neutralSitePlaces,
  parseNeutralSites,
  parseUnplaced,
} from '../../tools/map-builder/neutral-sites.ts';

const site = { name: 'Church', lat: 24.2157, lon: 94.3041, source: 'owner' };
const file = (entry: object) => JSON.stringify({ sites: [entry] });

describe('Neutral Site list', () => {
  it('turns a site into a worship place', () => {
    const [place] = neutralSitePlaces(parseNeutralSites(file(site)));
    expect(place).toMatchObject({ ref: 'neutral-sites/1', name: 'Church', kind: 'worship', source: 'owner' });
    expect(place.neutral).not.toBeNull();
    expect(Math.hypot(place.x, place.z)).toBeLessThan(0.01);
  });

  it.each([
    [{ ...site, source: '' }, /needs a source/],
    [{ ...site, lat: undefined }, /needs lat and lon/],
    [{ ...site, height: 5 }, /unknown field height/],
  ])('rejects %o', (entry, message) => {
    expect(() => parseNeutralSites(file(entry))).toThrow(message);
  });

  it('reads the confirmed names that have no location yet', () => {
    expect(parseUnplaced('{"sites": [], "unplaced": ["A"]}')).toEqual(['A']);
    expect(parseUnplaced('{"sites": []}')).toEqual([]);
    expect(() => parseUnplaced('{"unplaced": [""]}')).toThrow(/list of names/);
  });

  it('fails on a site outside the Tamu Core', () => {
    expect(() => neutralSitePlaces([{ ...site, lat: 24.3 }])).toThrow(/outside the Tamu Core/);
  });
});
