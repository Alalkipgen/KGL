import { describe, expect, it } from 'vitest';
import {
  ARM,
  createCameraRig,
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
