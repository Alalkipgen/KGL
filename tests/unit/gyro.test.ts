import { describe, expect, it } from 'vitest';
import { addGyro } from '../../src/input/gyro.ts';

const DEGREE = Math.PI / 180;

/** One tenth of a second of the phone turning, as camera radians. */
function turned(alpha: number, beta: number, angle: number, scale = 1) {
  const out = { turn: 0, tilt: 0 };
  addGyro(out, alpha, beta, angle, 0.1, scale);
  return out;
}

describe('Gyro Look', () => {
  // The phone's X axis points up its screen when its top is to the left (90°), down when to the right.
  it('turns left when the phone does, whichever way round it is held', () => {
    expect(turned(60, 0, 90).turn).toBeCloseTo(6 * DEGREE, 9);
    expect(turned(-60, 0, 270).turn).toBeCloseTo(6 * DEGREE, 9);
    expect(turned(0, 60, 0).turn).toBeCloseTo(6 * DEGREE, 9);
    expect(turned(60, 0, 90).tilt).toBeCloseTo(0, 9);
  });

  it('looks up when the top of the screen comes towards the player', () => {
    expect(turned(0, -60, 90).tilt).toBeCloseTo(6 * DEGREE, 9);
    expect(turned(0, 60, 270).tilt).toBeCloseTo(6 * DEGREE, 9);
    expect(turned(60, 0, 0).tilt).toBeCloseTo(6 * DEGREE, 9);
    expect(turned(0, -60, 90).turn).toBeCloseTo(0, 9);
  });

  it('turns further at a higher sensitivity and hardly at all with a resting hand', () => {
    expect(turned(60, 0, 90, 3).turn).toBeCloseTo(18 * DEGREE, 9);
    expect(turned(0.3, 0, 90).turn).toBeCloseTo(0.3 * 0.2 * 0.1 * DEGREE, 9);
    expect(turned(0, 0, 90)).toEqual({ turn: 0, tilt: 0 });
  });
});
