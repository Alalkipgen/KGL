/**
 * Fixed camera poses: the CI Poses of the `e2e` job, also open on a phone with `?pose=<name>`.
 * Yaw 0 looks North and positive turns West; pitch is positive upwards.
 */
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** Tipped to the side, as while peeking. */
  roll?: number;
}

const EYE = 1.7;

export const POSES = {
  /** A Spawn Point beside Tamu Market. */
  spawn: { x: 162.7, y: EYE, z: 195, yaw: 1.46, pitch: 0 },
  /** The most triangles of the Bench Walk: across the market quarter from beside the Spawn Point. */
  busy: { x: 157, y: EYE, z: 239.6, yaw: 4.66, pitch: 0 },
  /** A long street through the market quarter, out into the fog. */
  market: { x: 203.6, y: EYE, z: 271.5, yaw: 3.23, pitch: 0 },
  /** Walls within 1.3 m on both sides. */
  alley: { x: 123, y: EYE, z: 135, yaw: Math.PI / 2, pitch: 0 },
  /** The edge of the Tamu Core, looking out. */
  edge: { x: 940, y: EYE, z: 215, yaw: -Math.PI / 2, pitch: 0 },
  /** Above the centre, to catch inside-out roofs. */
  above: { x: 0, y: 60, z: 0, yaw: 0, pitch: -0.6 },
} satisfies Record<string, Pose>;

export type PoseName = keyof typeof POSES;

export const isPoseName = (name: string | null): name is PoseName => name !== null && name in POSES;
