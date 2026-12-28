import { describe, expect, it } from 'vitest';
import { pixelRatio, verticalFov } from '../../src/render/view-size';

describe('Pixel Cap', () => {
  it('keeps the device ratio while the canvas is under a megapixel', () => {
    expect(pixelRatio(915, 412, 1)).toBe(1);
  });

  it('holds a high-density phone at one megapixel', () => {
    const ratio = pixelRatio(915, 412, 2.625);
    expect(915 * 412 * ratio * ratio).toBeCloseTo(1_000_000, 0);
  });
});

describe('camera', () => {
  it('keeps the horizontal FOV at 95° on any aspect', () => {
    for (const aspect of [4 / 3, 16 / 9, 20 / 9]) {
      const half = Math.tan((verticalFov(aspect) * Math.PI) / 360) * aspect;
      expect((2 * Math.atan(half) * 180) / Math.PI).toBeCloseTo(95, 9);
    }
  });
});
