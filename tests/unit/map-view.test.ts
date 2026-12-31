import { describe, expect, test } from 'vitest';
import { CORE_HALF } from '../../src/geo/areas';
import {
  clampView,
  fitScale,
  held,
  MAX_SCALE,
  panBy,
  placeLabels,
  toScreen,
  toWorld,
  zoomAt,
  type MapView,
} from '../../src/ui/map-view';

const size = { w: 640, h: 340 };
const fitted = (): MapView => clampView({ x: 0, z: 0, scale: 0 }, size);

describe('Tactical Map view', () => {
  test('opens on the whole town, fitted to the shorter side', () => {
    const view = fitted();
    expect(view.scale).toBeCloseTo(fitScale(size));
    expect(toScreen(view, size, -CORE_HALF, -CORE_HALF).y).toBeCloseTo(0);
    expect(toScreen(view, size, CORE_HALF, CORE_HALF).y).toBeCloseTo(size.h);
    expect(toScreen(view, size, 0, 0)).toEqual({ x: 320, y: 170 });
  });

  test('keeps the point under the fingers while zooming, and stops at the closest zoom', () => {
    const view = zoomAt(fitted(), size, 4, 400, 100);
    const under = toWorld(fitted(), size, 400, 100);
    expect(toScreen(view, size, under.x, under.z).x).toBeCloseTo(400);
    expect(toScreen(view, size, under.x, under.z).y).toBeCloseTo(100);
    expect(zoomAt(view, size, 1000, 320, 170).scale).toBe(MAX_SCALE);
    expect(zoomAt(view, size, 0.001, 320, 170).scale).toBeCloseTo(fitScale(size));
  });

  test('drags no further than the edges of the town', () => {
    const view = zoomAt(fitted(), size, 8, 320, 170);
    panBy(view, size, 1e6, 1e6);
    const top = toScreen(view, size, -CORE_HALF, -CORE_HALF);
    expect(top.x).toBeCloseTo(0);
    expect(top.y).toBeCloseTo(0);
    panBy(view, size, -1e6, -1e6);
    const corner = toScreen(view, size, CORE_HALF, CORE_HALF);
    expect(corner.x).toBeCloseTo(size.w);
    expect(corner.y).toBeCloseTo(size.h);
    // Narrower than the view across, the town stays in the middle.
    const whole = fitted();
    panBy(whole, size, 200, 200);
    expect(whole.x).toBeCloseTo(0);
    expect(whole.z).toBeCloseTo(0);
  });
});

describe('a map not yet laid out', () => {
  const none = { w: 0, h: 0 };
  const still = { x: 10, z: -5, scale: 0 };

  test('keeps the view as it is, with nothing made NaN', () => {
    expect(clampView({ ...still }, none)).toEqual(still);
    expect(zoomAt({ ...still }, none, 2, 5, 5)).toEqual(still);
    expect(panBy({ ...still }, none, 5, 5)).toEqual(still);
  });

  test('leaves a view with no scale yet as it is, even on a laid-out map', () => {
    expect(zoomAt({ ...still }, size, 2, 5, 5)).toEqual(still);
    expect(panBy({ ...still }, size, 5, 5)).toEqual(still);
  });
});

describe('landmark names', () => {
  const name = (x: number, y: number) => ({ x, y, w: 90, h: 18 });

  test('never cover each other or another place', () => {
    // Police Station, hospital and school sit within a few metres of each other on the whole town.
    const names = [name(420, 138), name(418, 122), name(407, 127)];
    const placed = placeLabels(names, size);
    const boxes = placed.map((at, i) => ({
      ...at!,
      w: names[i].w,
      h: names[i].h,
    }));
    for (const [i, a] of boxes.entries()) {
      for (const [j, b] of boxes.entries()) {
        if (i === j) continue;
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart, `names ${i} and ${j}`).toBe(true);
      }
      for (const dot of names) {
        const covers = dot.x > a.x && dot.x < a.x + a.w && dot.y > a.y && dot.y < a.y + a.h;
        expect(covers, `name ${i} over a dot`).toBe(false);
      }
    }
  });

  test('keep off the buttons over the map', () => {
    const tools = { x: 580, y: 8, w: 52, h: 200 };
    const [at] = placeLabels([name(540, 100)], size, [tools]);
    expect(at!.x + 90).toBeLessThanOrEqual(tools.x);
  });

  test('with no clear spot, are still held inside the map', () => {
    const size = { w: 200, h: 100 };
    const full = { x: 0, y: 0, ...size };
    const [at] = placeLabels([name(195, 95)], size, [full]);
    expect(at).toEqual({ x: 108, y: 80, far: false });
    const [wide] = placeLabels([{ x: 5, y: 2, w: 300, h: 18 }], size, [full]);
    expect(wide).toEqual({ x: 2, y: 2, far: false });
  });

  test('stay inside the map, and a place off it gets none', () => {
    const [right, off] = placeLabels([name(630, 170), name(-20, 170)], size);
    expect(right!.x + 90).toBeLessThanOrEqual(size.w);
    expect(off).toBeNull();
  });
});

describe('marks beyond the corner map', () => {
  test('are held on its rim, in their direction', () => {
    expect(held(10, -10, 48)).toEqual({ x: 10, y: -10, out: false });
    const far = held(300, -400, 48);
    expect(far.out).toBe(true);
    expect(far.x).toBeCloseTo(28.8);
    expect(far.y).toBeCloseTo(-38.4);
  });
});
