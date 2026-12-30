/**
 * Camera Rig: in third person the camera sits behind the player's right shoulder, or the left while
 * peeking left. The crosshair passes through the shoulder point, so Wave Survival aims from there. Walls
 * and the ground pull the camera in; too close, it looks through the eyes instead. Thick trees only ease it
 * in. Free Look orbits the camera round the shoulder point and leaves the player's aim alone. Pure TypeScript.
 */
import type { WorldQuery } from '../world/world-query';
import { CROUCH_EYE, LEAN, PRONE_EYE } from './sim-loop';

/** Metres the shoulder point is right of the head. */
export const SHOULDER = 0.45;
/** Metres the shoulder point is above the eye, so the figure stands under the crosshair; higher lying down. */
export const LIFT = { stand: 0.3, prone: 0.45 };
/** Metres from the shoulder point back to the camera. */
export const ARM = { stand: 2.8, prone: 2.5, sprint: 3.1 };
/** Metres the camera and the shoulder point stay out of walls, and the camera above the ground. */
const WALL_GAP = 0.25;
const GROUND_GAP = 0.25;
/** Metres checked to each side of the camera, for the width of its near plane. */
const SIDE = 0.2;
/** Closer than this the camera looks through the eyes, until there is this much room again. */
export const TOO_CLOSE = 0.75;
export const ROOMY = 1;
/** Trees at least this thick pull the camera in, gently and never closer than TREE_NEAR; poles do not. */
const TREE = 0.18;
export const TREE_NEAR = 1.2;
/** Free Look tips no further up or down than this, unless the player already looks further. */
export const FREE_PITCH = 1.05;
/** How fast the camera swings back after Free Look, and when it counts as back. */
const FREE_EASE = 14;
const FREE_SNAP = 0.001;
/** Radians of orbit past which the crosshair no longer matches the view. */
const FREE_SHOWN = 0.05;

type Rays = Pick<WorldQuery, 'raycast'>;

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** The Sim Loop's drawn eye: the head position, `y` its height, `lean` how far it peeks. */
export interface Eye extends Point {
  yaw: number;
  pitch: number;
  roll: number;
  lean: number;
}

export interface Stance {
  scoped: boolean;
  prone: boolean;
  sprint: boolean;
  /** The Weapon is firing: the camera returns behind it. */
  firing?: boolean;
}

/** This frame's Free Look input: whether it is held, and the radians dragged since the last frame. */
export interface FreeLookInput {
  held: boolean;
  turn: number;
  tilt: number;
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** 1 over the right shoulder, −1 over the left, in between while the head moves out to the left. */
export const cameraSide = (lean: number) => 1 - 2 * Math.min(1, Math.max(0, -lean / LEAN));

/**
 * Writes the shoulder point of a head at (x, eye, z) into `out`, short of walls. Trunks are ignored, so
 * the camera never jumps for a tree.
 */
export function shoulderPoint(
  query: Rays,
  x: number,
  eye: number,
  z: number,
  yaw: number,
  lean: number,
  out: Point,
): Point {
  const low = Math.min(1, Math.max(0, (CROUCH_EYE - eye) / (CROUCH_EYE - PRONE_EYE)));
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  let aside = SHOULDER * cameraSide(lean);
  if (aside) {
    const s = Math.sign(aside);
    const wall = query.raycast(x, eye, z, rx * s, 0, rz * s, Math.abs(aside) + WALL_GAP, Infinity);
    if (wall) aside = s * Math.min(Math.abs(aside), Math.max(0, wall.distance - WALL_GAP));
  }
  out.x = x + rx * aside;
  out.y = eye + LIFT.stand + (LIFT.prone - LIFT.stand) * low;
  out.z = z + rz * aside;
  return out;
}

/**
 * Metres the camera may sit back from `anchor`, at most `want`, short of walls, the ground and trunks at
 * least `minTrunk` thick.
 */
export function armLength(
  query: Rays,
  anchor: Point,
  yaw: number,
  pitch: number,
  want: number,
  minTrunk = Infinity,
): number {
  const flat = Math.cos(pitch);
  const dx = Math.sin(yaw) * flat;
  const dy = -Math.sin(pitch);
  const dz = Math.cos(yaw) * flat;
  let length = want;
  if (dy < 0) length = Math.min(length, Math.max(0, (anchor.y - GROUND_GAP) / -dy));
  const sx = Math.cos(yaw) * SIDE;
  const sz = -Math.sin(yaw) * SIDE;
  for (let s = -1; s <= 1; s++) {
    const [x, z] = [anchor.x + sx * s, anchor.z + sz * s];
    const wall = query.raycast(x, anchor.y, z, dx, dy, dz, length + WALL_GAP, minTrunk);
    if (wall) length = Math.min(length, Math.max(0, wall.distance - WALL_GAP));
  }
  return length;
}

export function createCameraRig(query: Rays) {
  const anchor = { x: 0, y: 0, z: 0 };
  const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  let want = ARM.stand;
  let arm = ARM.stand;
  let tree = ARM.stand;
  let close = false;

  const rig = {
    /** Chosen in Settings: always look through the eyes. */
    firstPerson: false,
    /** Whether the last frame looked from behind; Wave Survival aims to match. */
    third: true,
    /** Free Look is held and in use. */
    freeLook: false,
    /** Radians the camera is turned away from the player's own view. */
    freeYaw: 0,
    freePitch: 0,
    /** The view is turned far enough that the crosshair no longer matches the aim. */
    get lookingAway() {
      return rig.freeLook || Math.abs(rig.freeYaw) > FREE_SHOWN || Math.abs(rig.freePitch) > FREE_SHOWN;
    },
    /** Forgets the smoothing, as when the player is put somewhere else. */
    reset() {
      want = arm = tree = ARM.stand;
      close = false;
      rig.third = !rig.firstPerson;
      rig.freeLook = false;
      rig.freeYaw = rig.freePitch = 0;
    },
    /** Where to draw from this frame: behind the player, or `eye` itself. The pose is reused. */
    frame(eye: Eye, stance: Stance, seconds: number, look?: FreeLookInput): Eye | typeof pose {
      rig.third = !rig.firstPerson && !stance.scoped;
      // Through the eyes or a Scope the view is the aim's, and none of Free Look's turn comes back after.
      if (!rig.third) rig.freeYaw = rig.freePitch = 0;
      const low = Math.min(-FREE_PITCH, eye.pitch);
      const high = Math.max(FREE_PITCH, eye.pitch);
      rig.freeLook = !!look?.held && rig.third && !stance.firing;
      if (look && rig.freeLook) {
        const yaw = rig.freeYaw + look.turn;
        // All the way round, so the way back is always the shorter one.
        rig.freeYaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
        rig.freePitch = clamp(eye.pitch + rig.freePitch + look.tilt, low, high) - eye.pitch;
      } else if (rig.freeYaw || rig.freePitch) {
        const keep = Math.exp(-FREE_EASE * seconds);
        rig.freeYaw *= keep;
        rig.freePitch *= keep;
        if (Math.abs(rig.freeYaw) < FREE_SNAP) rig.freeYaw = 0;
        if (Math.abs(rig.freePitch) < FREE_SNAP) rig.freePitch = 0;
      }
      if (!rig.third) return eye;
      const orbiting = rig.freeLook || rig.freeYaw !== 0 || rig.freePitch !== 0;
      const yaw = eye.yaw + rig.freeYaw;
      const pitch = orbiting ? clamp(eye.pitch + rig.freePitch, low, high) : eye.pitch;
      const ease = (rate: number) => 1 - Math.exp(-rate * seconds);
      shoulderPoint(query, eye.x, eye.y, eye.z, eye.yaw, eye.lean, anchor);
      const reach = stance.prone ? ARM.prone : stance.sprint ? ARM.sprint : ARM.stand;
      want += (reach - want) * ease(6);
      const room = armLength(query, anchor, yaw, pitch, want);
      // In at once, so no wall ever comes between; out again gently.
      arm = room < arm ? room : arm + (room - arm) * ease(8);
      // Looking round, the camera stays outside: through the eyes it would turn the aim's view instead.
      close = !orbiting && room < (close ? ROOMY : TOO_CLOSE);
      if (close) {
        rig.third = false;
        return eye;
      }
      arm = Math.max(arm, Math.min(room, TOO_CLOSE));
      const clear = Math.max(TREE_NEAR, armLength(query, anchor, yaw, pitch, want, TREE));
      tree += (clear - tree) * ease(clear < tree ? 14 : 6);
      const back = Math.min(arm, tree);
      const flat = Math.cos(pitch);
      pose.x = anchor.x + Math.sin(yaw) * flat * back;
      pose.y = anchor.y - Math.sin(pitch) * back;
      pose.z = anchor.z + Math.cos(yaw) * flat * back;
      pose.yaw = yaw;
      pose.pitch = pitch;
      return pose;
    },
  };
  return rig;
}

export type CameraRig = ReturnType<typeof createCameraRig>;
