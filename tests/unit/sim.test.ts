import { describe, expect, it } from 'vitest';
import { ACTION, createIntent, type Intent } from '../../src/sim/intent.ts';
import {
  createSim,
  EYE_HEIGHT,
  MAX_PITCH,
  MAX_STEPS,
  PLAYER_RADIUS,
  SPRINT_SPEED,
  STEP,
  WALK_SPEED,
} from '../../src/sim/sim-loop.ts';
import { box, footprint, worldOf } from './support.ts';

/** One building 5 m to 10 m North of the origin. */
const { query } = worldOf([footprint(box(-20, -10, 20, -5))]);
const intent = (part: Partial<Intent>) => ({ ...createIntent(), ...part });
const at = (yaw = 0) => createSim(query, { x: 0, z: 0, yaw });

describe('Sim Loop', () => {
  it('walks North at yaw 0, East when strafing right, and West at yaw 90°', () => {
    expect(at().run(60, intent({ forward: 1 })).z).toBeCloseTo(-WALK_SPEED, 6);
    expect(at().run(60, intent({ right: 1 })).x).toBeCloseTo(WALK_SPEED, 6);
    expect(at().run(60, intent({ forward: -1 })).z).toBeCloseTo(WALK_SPEED, 6);
    expect(at(Math.PI / 2).run(60, intent({ forward: 1 })).x).toBeCloseTo(-WALK_SPEED, 6);
  });

  it('sprints, walks slower on a half-pushed stick and never faster diagonally', () => {
    expect(at().run(30, intent({ forward: 1, sprint: true })).z).toBeCloseTo(-SPRINT_SPEED / 2, 6);
    expect(at().run(60, intent({ forward: 0.5 })).z).toBeCloseTo(-WALK_SPEED / 2, 6);
    const eye = at().run(30, intent({ forward: 1, right: 1 }));
    expect(Math.hypot(eye.x, eye.z)).toBeCloseTo(WALK_SPEED / 2, 6);
  });

  it('takes at most a few steps a frame and drops the rest of a stall', () => {
    const sim = at();
    const forward = intent({ forward: 1 });
    sim.advance(2, forward);
    expect(sim.player.z).toBeCloseTo(-WALK_SPEED * STEP * MAX_STEPS, 6);
    sim.advance(0, forward);
    expect(sim.player.z).toBeCloseTo(-WALK_SPEED * STEP * MAX_STEPS, 6);
  });

  it('draws the eye between the last two steps', () => {
    const eye = at().advance(STEP * 1.5, intent({ forward: 1 }));
    expect(eye.z).toBeCloseTo(-WALK_SPEED * STEP * 0.5, 6);
    expect(eye.y).toBe(1.7);
  });

  it('stops at a wall, and slides along it when pushing at a slant', () => {
    const sim = at();
    sim.run(600, intent({ forward: 1 }));
    expect(sim.player.z).toBeCloseTo(-5 + PLAYER_RADIUS, 2);
    sim.run(60, intent({ forward: 1, right: 1 }));
    expect(sim.player.x).toBeGreaterThan(2);
    expect(sim.player.z).toBeGreaterThanOrEqual(-5 + PLAYER_RADIUS - 0.02);
  });

  it('turns at once and keeps the look within 80° of level', () => {
    const sim = at();
    sim.advance(0, intent({ turn: 1, tilt: 9 }));
    expect(sim.player.yaw).toBeCloseTo(1, 9);
    expect(sim.player.pitch).toBe(MAX_PITCH);
    sim.advance(0, intent({ tilt: -9 }));
    expect(sim.player.pitch).toBe(-MAX_PITCH);
  });
});

describe('Free Walk jump', () => {
  const walker = () => createSim(query, { x: 0, z: 0, yaw: 0 }, undefined, () => true);
  const press = intent({ actions: ACTION.jump });
  const rest = intent({});

  it('rises about 0.80 m and lands within three quarters of a second', () => {
    const sim = walker();
    sim.run(1, press);
    let peak = sim.player.eye;
    for (let i = 1; i < 45; i++) {
      sim.run(1, rest);
      peak = Math.max(peak, sim.player.eye);
    }
    expect(peak).toBeGreaterThan(EYE_HEIGHT + 0.7);
    expect(peak).toBeLessThanOrEqual(EYE_HEIGHT + 0.81);
    expect(sim.player.eye).toBe(EYE_HEIGHT);
  });

  it('never jumps again in the air, nor keeps a press for the landing', () => {
    const [sim, other] = [walker(), walker()];
    for (const s of [sim, other]) s.run(10, press);
    sim.run(5, press);
    other.run(5, rest);
    expect(sim.player.eye).toBe(other.player.eye);
    sim.run(40, rest);
    expect(sim.player.eye).toBe(EYE_HEIGHT);
  });

  it('keeps a press from a fast screen’s frame with no step', () => {
    const sim = walker();
    sim.advance(0.008, press);
    sim.advance(0.008, rest);
    expect(sim.player.eye).toBe(EYE_HEIGHT);
    sim.advance(0.008, rest);
    expect(sim.player.eye).toBeGreaterThan(EYE_HEIGHT);
  });

  it('draws the eye between the last two steps of a jump', () => {
    const sim = walker();
    sim.run(5, press);
    const before = sim.player.eye;
    sim.run(1, rest);
    expect(sim.eye(0.5).y).toBeCloseTo((before + sim.player.eye) / 2, 9);
    expect(sim.player.eye).toBeGreaterThan(before);
  });

  it('lands and forgets the press when placed', () => {
    const sim = walker();
    sim.run(10, press);
    sim.advance(0.008, press);
    sim.place({ x: 0, z: 0, yaw: 0 });
    expect(sim.eye().y).toBe(EYE_HEIGHT);
    sim.run(5, rest);
    expect(sim.player.eye).toBe(EYE_HEIGHT);
  });

  it('leaves the jump to a fight', () => {
    const sim = createSim(query, { x: 0, z: 0, yaw: 0 }, undefined, () => false);
    sim.run(5, press);
    expect(sim.player.eye).toBe(EYE_HEIGHT);
  });
});
