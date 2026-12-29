/** What of a Street Thing blocks the player and stops shots: circles of x, z, radius and height. */
import { PROP } from '../../src/world/format.ts';
import type { Prop } from './props.ts';

export type Circle = [x: number, z: number, radius: number, height: number];

/** Each kind's circles as [metres ahead, metres to the right, radius, height]; signs and goods have none. */
const CIRCLES: Partial<Record<number, readonly Circle[]>> = {
  [PROP.bike]: [[0, 0, 0.45, 1.1]],
  [PROP.tuktuk]: [[0, 0, 0.85, 1.9]],
  [PROP.truck]: [
    [2.3, 0, 1.15, 2.6],
    [0, 0, 1.15, 2.8],
    [-2.2, 0, 1.15, 2.8],
  ],
  [PROP.cow]: [[0, 0, 0.65, 1.4]],
  [PROP.stall]: [[0, 0, 0.6, 1]],
  [PROP.tower]: [[0, 0, 1.7, 12]],
};

/** A gate's pillars stand half its width either side of the lane; a welcome sign has two posts. */
function placed(prop: Prop): readonly Circle[] {
  if (prop.kind === PROP.gate) {
    const half = (prop.variant ?? 0) / 8;
    return [
      [0, -half, 0.35, 6],
      [0, half, 0.35, 6],
    ];
  }
  if (prop.kind === PROP.welcome) {
    return [
      [0, -2.2, 0.3, 4],
      [0, 2.2, 0.3, 4],
    ];
  }
  return CIRCLES[prop.kind] ?? [];
}

export function solidCircles(prop: Prop): Circle[] {
  const heading = prop.heading ?? 0;
  const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
  return placed(prop).map(([ahead, right, radius, height]) => [
    prop.x + ahead * cos - right * sin,
    prop.z + ahead * sin + right * cos,
    radius,
    height,
  ]);
}
