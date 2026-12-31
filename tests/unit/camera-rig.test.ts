import { describe, expect, it } from 'vitest';
import {
  ARM,
  createCameraRig,
  FREE_PITCH,
  LIFT,
  SHOULDER,
  TREE_NEAR,
  type Eye,
  type Stance,
} from '../../src/sim/camera-rig.ts';
import { EYE_HEIGHT, LEAN, PRONE_EYE } from '../../src/sim/sim-loop.ts';
import { createWorldQuery } from '../../src/world/world-query.ts';
import type { Footprint } from '../../tools/map-builder/footprints.ts';
import { box, footprint, worldOf } from './support.ts';

const standing: Stance = { scoped: false, prone: false, sprint: false };

/** The eye looking East, so behind is West (−x) and right is South (+z). */
const eye = (part: Partial<Eye> = {}): Eye => ({
  x: 0,
  y: EYE_HEIGHT,
  z: 0,
  yaw: -Math.PI / 2,
  pitch: 0,
  roll: 0,
  lean: 0,
  ...part,
});

const rigIn = (footprints: Footprint[] = [footprint(box(40, 40, 50, 50))]) =>
  createCameraRig(worldOf(footprints).query);

describe('the Camera Rig', () => {
  it('sits behind the right shoulder, a little above the eye', () => {
    const pose = rigIn().frame(eye(), standing, 0);
    expect(pose.x).toBeCloseTo(-ARM.stand);
    expect(pose.z).toBeCloseTo(SHOULDER);
    expect(pose.y).toBeCloseTo(EYE_HEIGHT + LIFT.stand);
  });

  it('moves over the left shoulder while peeking left, and stays on the right peeking right', () => {
    expect(rigIn().frame(eye({ lean: -LEAN }), standing, 0).z).toBeCloseTo(-SHOULDER);
    expect(rigIn().frame(eye({ lean: LEAN }), standing, 0).z).toBeCloseTo(SHOULDER);
  });

  it('looks through the eyes when scoped, or when first person is chosen', () => {
    const rig = rigIn();
    const head = eye();
    expect(rig.frame(head, { ...standing, scoped: true }, 0)).toBe(head);
    expect(rig.third).toBe(false);
    rig.firstPerson = true;
    expect(rig.frame(head, standing, 0)).toBe(head);
    rig.firstPerson = false;
    rig.frame(head, standing, 0);
    expect(rig.third).toBe(true);
  });

  it('keeps the camera and its shoulder out of walls', () => {
    // A wall behind, and one close on the right.
    const rig = rigIn([footprint(box(-3, -5, -1.5, 5)), footprint(box(-5, 0.45, 3, 1.5), 3.2, 2)]);
    const pose = rig.frame(eye(), standing, 0);
    expect(pose.x).toBeGreaterThan(-1.3);
    expect(pose.z).toBeLessThan(0.25);
  });

  it('comes in at once and goes out again gently', () => {
    const rig = rigIn([footprint(box(-3, -5, -1.5, 5))]);
    const open = rig.frame(eye({ x: 6 }), standing, 0);
    expect(open.x).toBeCloseTo(6 - ARM.stand);
    expect(rig.frame(eye(), standing, 1 / 60).x).toBeGreaterThan(-1.3);
    const out = rig.frame(eye({ x: 6 }), standing, 1 / 60);
    expect(6 - out.x).toBeLessThan(ARM.stand - 0.5);
  });

  it('turns first person when too close, until there is room again', () => {
    const rig = rigIn([footprint(box(-3, -5, -1.5, 5))]);
    for (const [x, third] of [
      [-0.7, false],
      [-0.4, false],
      [0, true],
      [-0.4, true],
      [-0.7, false],
    ] as const) {
      rig.frame(eye({ x }), standing, 1 / 60);
      expect([x, rig.third]).toEqual([x, third]);
    }
  });

  it('stays above the ground looking up', () => {
    const lying = rigIn().frame(eye({ y: PRONE_EYE, pitch: 0.5 }), { ...standing, prone: true }, 0);
    expect(lying.y).toBeGreaterThanOrEqual(0.25 - 1e-9);
  });

  it('eases in for a tree behind, but never very close, and ignores thin poles', () => {
    const { data } = worldOf([footprint(box(40, 40, 50, 50))]);
    const behind = (x: number, radius: number) => {
      const trunks = Float32Array.of(x, SHOULDER, radius, 6);
      const rig = createCameraRig(createWorldQuery({ ...data, trunks }));
      rig.frame(eye(), standing, 0);
      let pose = rig.frame(eye(), standing, 1 / 60);
      const first = -pose.x;
      for (let i = 0; i < 60; i++) pose = rig.frame(eye(), standing, 1 / 60);
      return [first, -pose.x, rig.third] as const;
    };
    const [first, settled, third] = behind(-2, 0.3);
    expect(first).toBeGreaterThan(settled);
    expect(settled).toBeCloseTo(2 - 0.3 - 0.25, 1);
    expect(third).toBe(true);
    expect(behind(-0.8, 0.3)[1]).toBeCloseTo(TREE_NEAR, 1);
    expect(behind(-2, 0.15)[1]).toBeCloseTo(ARM.stand);
  });
});

describe('Free Look', () => {
  const look = (turn = 0, tilt = 0, held = true) => ({ held, turn, tilt });
  const free = () => look(0, 0, false);

  it('orbits right round to face the player, leaving the eye as it was', () => {
    const rig = rigIn();
    const head = eye();
    const pose = rig.frame(head, standing, 0, look(Math.PI));
    expect(rig.freeLook).toBe(true);
    expect(rig.third).toBe(true);
    // In front, East of the player, looking back West.
    expect(pose.x).toBeCloseTo(ARM.stand);
    expect(pose.z).toBeCloseTo(SHOULDER);
    expect(pose.yaw).toBeCloseTo(head.yaw + Math.PI);
    expect(head).toEqual(eye());
  });

  it('keeps turning all the way round', () => {
    const rig = rigIn();
    rig.frame(eye(), standing, 0, look(Math.PI * 0.9));
    rig.frame(eye(), standing, 0, look(Math.PI * 0.2));
    expect(rig.freeYaw).toBeCloseTo(-Math.PI * 0.9);
  });

  it('orbits a whole circle without stopping, and swings back the short way on release', () => {
    const rig = rigIn();
    for (let k = 0; k < 36; k++) rig.frame(eye(), standing, 1 / 60, look(Math.PI / 18));
    expect(rig.freeYaw).toBeCloseTo(0);
    // Past behind, the short way home carries on round.
    rig.frame(eye(), standing, 0, look(Math.PI * 1.25));
    rig.frame(eye(), standing, 1 / 60);
    expect(rig.freeYaw).toBeLessThan(0);
    expect(rig.freeYaw).toBeGreaterThan(-Math.PI * 0.75);
  });

  it('tips no further than its limit, or than the player already looks', () => {
    const rig = rigIn();
    expect(rig.frame(eye(), standing, 0, look(0, 3)).pitch).toBeCloseTo(FREE_PITCH);
    expect(rig.frame(eye(), standing, 0, look(0, -9)).pitch).toBeCloseTo(-FREE_PITCH);
    rig.reset();
    expect(rig.frame(eye({ pitch: -1.3 }), standing, 0, look()).pitch).toBeCloseTo(-1.3);
  });

  it('keeps the orbit out of walls, without going through the eyes', () => {
    // A wall 1.5 m East, in front of the player, and one just behind it.
    const rig = rigIn([footprint(box(1.5, -5, 3, 5))]);
    const pose = rig.frame(eye(), standing, 0, look(Math.PI));
    expect(pose.x).toBeLessThanOrEqual(1.5 - 0.25 + 1e-6);
    expect(pose.x).toBeGreaterThan(0);
    const tight = rigIn([footprint(box(0.4, -5, 3, 5))]);
    const close = tight.frame(eye(), standing, 0, look(Math.PI));
    expect(tight.third).toBe(true);
    expect(close.x).toBeLessThan(0.4);
  });

  it('swings back smoothly once let go, to exactly behind', () => {
    const rig = rigIn();
    rig.frame(eye(), standing, 0, look(2, 0.5));
    rig.frame(eye(), standing, 1 / 60, free());
    expect(rig.freeLook).toBe(false);
    expect(rig.freeYaw).toBeCloseTo(2 * Math.exp(-14 / 60));
    expect(rig.freePitch).toBeCloseTo(0.5 * Math.exp(-14 / 60));
    for (let k = 0; k < 60; k++) rig.frame(eye(), standing, 1 / 60, free());
    expect(rig.freeYaw).toBe(0);
    expect(rig.freePitch).toBe(0);
    expect(rig.lookingAway).toBe(false);
    expect(rig.frame(eye(), standing, 0).x).toBeCloseTo(-ARM.stand);
  });

  it('gives way to the Scope, first person and firing', () => {
    for (const block of [
      { stance: { ...standing, scoped: true } },
      { stance: { ...standing, firing: true } },
      { stance: standing, firstPerson: true },
    ]) {
      const rig = rigIn();
      rig.frame(eye(), standing, 0, look(1));
      rig.firstPerson = !!block.firstPerson;
      rig.frame(eye(), block.stance, 1 / 60, look(1));
      expect(rig.freeLook).toBe(false);
      expect(rig.freeYaw).toBeLessThan(1);
    }
  });

  it('has nothing of its turn left after a quick Scope or first person view', () => {
    for (const block of ['scope', 'first'] as const) {
      const rig = rigIn();
      rig.frame(eye(), standing, 0, look(2, 0.5));
      rig.firstPerson = block === 'first';
      rig.frame(eye(), { ...standing, scoped: block === 'scope' }, 1 / 60, free());
      expect([rig.freeYaw, rig.freePitch]).toEqual([0, 0]);
      rig.firstPerson = false;
      const back = rig.frame(eye(), standing, 1 / 60, free());
      expect(back.yaw).toBeCloseTo(eye().yaw);
    }
  });

  it('is forgotten on reset', () => {
    const rig = rigIn();
    rig.frame(eye(), standing, 0, look(1, 0.3));
    rig.reset();
    expect([rig.freeLook, rig.freeYaw, rig.freePitch]).toEqual([false, 0, 0]);
  });
});
