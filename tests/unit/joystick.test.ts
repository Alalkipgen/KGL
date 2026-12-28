import { describe, expect, it } from 'vitest';
import { readStick, STICK_RADIUS, type Stick } from '../../src/input/joystick.ts';

const read = (dx: number, dy: number, sprinting = false): Stick =>
  readStick(dx * STICK_RADIUS, dy * STICK_RADIUS, { right: 0, forward: 0, sprint: sprinting });

describe('Floating Joystick', () => {
  it('ignores a resting thumb', () => {
    expect(read(0.1, 0.05)).toEqual({ right: 0, forward: 0, sprint: false });
    expect(read(0, 0, true)).toEqual({ right: 0, forward: 0, sprint: false });
  });

  it('is linear beyond the dead zone and no stronger beyond the rim', () => {
    expect(read(0, -0.56).forward).toBeCloseTo(0.5, 9);
    expect(read(0.56, 0).right).toBeCloseTo(0.5, 9);
    expect(read(0, 0.56).forward).toBeCloseTo(-0.5, 9);
    expect(read(3, 0).right).toBeCloseTo(1, 9);
  });

  it('sprints only when pushed to the rim, forwards', () => {
    expect(read(0, -1).sprint).toBe(true);
    expect(read(0.6, -0.8).sprint).toBe(true);
    expect(read(1, 0).sprint).toBe(false);
    expect(read(0, 1).sprint).toBe(false);
    expect(read(0, -0.85).sprint).toBe(false);
  });

  it('keeps sprinting until the thumb eases off', () => {
    expect(read(0, -0.85, true).sprint).toBe(true);
    expect(read(0, -0.75, true).sprint).toBe(false);
  });
});
