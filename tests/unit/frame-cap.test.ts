import { describe, expect, it } from 'vitest';
import { createFrameCap } from '../../src/render/frame-cap';

/** Frames drawn per second when the screen offers `hz` vsyncs for ten seconds. */
function drawnPerSecond(hz: number, jitter = 0) {
  const draw = createFrameCap();
  let drawn = 0;
  for (let i = 0; i < hz * 10; i++) {
    if (draw((i * 1000) / hz + (i % 2 ? jitter : -jitter))) drawn++;
  }
  return drawn / 10;
}

describe('Frame Cap', () => {
  it.each([90, 120, 144])('holds a %i Hz screen at 60 fps', (hz) => {
    expect(drawnPerSecond(hz)).toBeCloseTo(60, 0);
  });

  it('draws every vsync on a 60 Hz screen, even with jitter', () => {
    expect(drawnPerSecond(60, 0.8)).toBe(60);
  });

  it('draws every frame of a slow phone, with no burst afterwards', () => {
    expect(drawnPerSecond(30)).toBe(30);
    const draw = createFrameCap();
    expect(draw(0)).toBe(true);
    expect(draw(500)).toBe(true);
    expect(draw(508)).toBe(false);
  });
});
