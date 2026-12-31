import { describe, expect, it } from 'vitest';
import { createFrameCap } from '../../src/render/frame-cap';

/**
 * Ten seconds of a screen offering `hz` vsyncs: the frames drawn per second, and the gaps between drawn
 * frames after the first second, once the screen is known.
 */
function run(hz: number, { fps = 60, jitter = 0 } = {}) {
  const draw = createFrameCap(fps);
  const times: number[] = [];
  for (let i = 0; i < hz * 10; i++) {
    const now = (i * 1000) / hz + (i % 2 ? jitter : -jitter);
    if (draw(now)) times.push(now);
  }
  const later = times.filter((t) => t >= 1000);
  const gaps = later.slice(1).map((t, i) => Math.round(t - later[i]));
  return { perSecond: (times.length / 10) | 0, gaps: new Set(gaps) };
}

describe('Frame Cap', () => {
  it('draws every vsync on a 60 Hz screen, even with jitter', () => {
    expect(run(60, { jitter: 0.8 }).perSecond).toBe(60);
    expect([...run(59.94).gaps]).toEqual([17]);
  });

  it('draws 45 evenly on a 90 Hz screen, never one vsync then two', () => {
    const { perSecond, gaps } = run(90);
    expect(perSecond).toBe(45);
    expect([...gaps]).toEqual([22]);
  });

  it('holds a 120 Hz screen at 60, not above it', () => {
    const { perSecond, gaps } = run(120);
    expect(perSecond).toBe(60);
    expect([...gaps]).toEqual([17]);
  });

  it('draws every third vsync of a 144 Hz screen', () => {
    const { perSecond, gaps } = run(144);
    expect(perSecond).toBe(48);
    expect([...gaps]).toEqual([21]);
  });

  it.each([
    [60, 33],
    [90, 33],
    [120, 33],
  ])('holds the Home Lobby at 30 fps on a %i Hz screen', (hz, gap) => {
    const { perSecond, gaps } = run(hz, { fps: 30 });
    expect(perSecond).toBe(30);
    expect([...gaps]).toEqual([gap]);
  });

  it('keeps an even pace while some frames run a vsync late', () => {
    const draw = createFrameCap();
    let now = 0;
    const gaps: number[] = [];
    let last = 0;
    for (let i = 0; i < 900; i++) {
      // A 120 Hz screen where every fifth callback comes late by one vsync.
      now += i % 5 === 4 ? 2000 / 120 : 1000 / 120;
      if (!draw(now)) continue;
      if (now > 1000) gaps.push(Math.round(now - last));
      last = now;
    }
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(16);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(25);
  });

  it('draws every frame of a slow phone, with no burst afterwards', () => {
    expect(run(30).perSecond).toBe(30);
    const draw = createFrameCap();
    expect(draw(0)).toBe(true);
    expect(draw(500)).toBe(true);
    expect(draw(508)).toBe(false);
  });
});
