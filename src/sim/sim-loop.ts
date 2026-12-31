/**
 * Sim Loop: fixed 60 Hz steps over plain-data actors. Movement goes through WorldQuery, so an actor
 * slides along Collision Rings. In a Free Walk it also jumps. Calls allocate nothing.
 */
import type { WorldQuery } from '../world/world-query';
import { ACTION, type Intent } from './intent';

export const STEP = 1 / 60;
/** Time beyond this many steps is dropped, so a stall never becomes a leap. */
export const MAX_STEPS = 5;
export const PLAYER_RADIUS = 0.4;
export const EYE_HEIGHT = 1.7;
export const CROUCH_EYE = 1.15;
export const PRONE_EYE = 0.45;
/** Metres per second. */
export const WALK_SPEED = 3.5;
export const SPRINT_SPEED = 6;
export const MAX_PITCH = (80 * Math.PI) / 180;
/** Metres the head moves out to the side while peeking, and how far the view tips with it. */
export const LEAN = 0.6;
export const LEAN_ROLL = (10 * Math.PI) / 180;
/** The one jump, in Combat and Free Walk: 0.80 m up and 0.67 s in the air. */
export const JUMP = { speed: 4.8, gravity: 14.4 };

/** A jump under way: metres above the ground and metres a second upward, both 0 on the ground. */
export interface Air {
  rise: number;
  climb: number;
}

/** Moves a jump on by `dt` seconds, exactly along its arc, and lands it. */
export function advanceJump(air: Air, dt: number) {
  if (!air.rise && !air.climb) return;
  air.rise += air.climb * dt - (JUMP.gravity * dt * dt) / 2;
  air.climb -= JUMP.gravity * dt;
  if (air.rise <= 1e-6) air.rise = air.climb = 0;
}

export interface Actor {
  x: number;
  z: number;
  /** Radians: 0 looks North, positive turns West. */
  yaw: number;
  /** Radians, positive upwards. */
  pitch: number;
  radius: number;
  /** Share of walking speed, and the eye height: crouching and scoping change them. */
  pace: number;
  eye: number;
  /** Metres the head is right of the body while peeking, negative to the left. */
  lean: number;
}

export function createSim(
  query: Pick<WorldQuery, 'moveCircle'>,
  start: { x: number; z: number; yaw: number },
  /** Runs after each step, as Wave Survival does. */
  after?: (intent: Intent, seconds: number) => void,
  /** Whether no fight handles the jump, as in a Free Walk. */
  walking?: () => boolean,
) {
  const player: Actor = {
    x: start.x,
    z: start.z,
    yaw: start.yaw,
    pitch: 0,
    radius: PLAYER_RADIUS,
    pace: 1,
    eye: EYE_HEIGHT,
    lean: 0,
  };
  const previous = { x: start.x, z: start.z, lean: 0, eye: EYE_HEIGHT };
  const drawn = { x: start.x, y: EYE_HEIGHT, z: start.z, yaw: start.yaw, pitch: 0, roll: 0, lean: 0 };
  let spare = 0;
  const air: Air = { rise: 0, climb: 0 };
  /** A jump pressed, waiting for the next step: a fast screen may draw a frame with none. */
  let pressed = false;

  function step(intent: Intent) {
    move(intent);
    if (walking?.()) hop();
    pressed = false;
    after?.(intent, STEP);
  }

  /** A jump from the ground only: in the air, another press is dropped. */
  function hop() {
    if (pressed && !air.rise && !air.climb) air.climb = JUMP.speed;
    if (!air.rise && !air.climb) return;
    advanceJump(air, STEP);
    player.eye = EYE_HEIGHT + air.rise;
  }

  function move({ right, forward, sprint }: Intent) {
    previous.x = player.x;
    previous.z = player.z;
    previous.lean = player.lean;
    previous.eye = player.eye;
    const length = Math.hypot(right, forward);
    if (!length) return;
    const metres = ((sprint ? SPRINT_SPEED : WALK_SPEED) * player.pace * STEP * Math.min(1, length)) / length;
    const sin = Math.sin(player.yaw);
    const cos = Math.cos(player.yaw);
    const dx = (right * cos - forward * sin) * metres;
    const dz = (-right * sin - forward * cos) * metres;
    query.moveCircle(player, dx, dz, player.radius, player);
  }

  /** Turning is applied once per frame, at once: it needs no fixed step. A jump waits for one. */
  function take({ turn, tilt, actions }: Intent) {
    pressed ||= !!(actions & ACTION.jump);
    player.yaw = (player.yaw + turn) % (Math.PI * 2);
    player.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, player.pitch + tilt));
  }

  /** Where to draw the eye: `share` of the way from the step before last to the last one. */
  function eye(share = 1) {
    const lean = previous.lean + (player.lean - previous.lean) * share;
    drawn.x = previous.x + (player.x - previous.x) * share + Math.cos(player.yaw) * lean;
    drawn.z = previous.z + (player.z - previous.z) * share - Math.sin(player.yaw) * lean;
    drawn.roll = (-lean / LEAN) * LEAN_ROLL;
    drawn.lean = lean;
    drawn.yaw = player.yaw;
    drawn.pitch = player.pitch;
    drawn.y = previous.eye + (player.eye - previous.eye) * share;
    return drawn;
  }

  return {
    player,
    eye,
    /** Puts the player somewhere else, as a new fight does. */
    place(to: { x: number; z: number; yaw: number }) {
      player.x = previous.x = to.x;
      player.z = previous.z = to.z;
      player.yaw = to.yaw;
      player.pitch = 0;
      player.pace = 1;
      player.eye = previous.eye = EYE_HEIGHT;
      player.lean = previous.lean = 0;
      air.rise = air.climb = 0;
      pressed = false;
    },
    /** One frame: applies the look and as many steps as `seconds` holds. The returned eye is reused. */
    advance(seconds: number, intent: Intent) {
      take(intent);
      spare += Math.max(0, seconds);
      for (let steps = 0; spare >= STEP && steps < MAX_STEPS; steps++) {
        step(intent);
        spare -= STEP;
      }
      if (spare >= STEP) spare = 0;
      return eye(spare / STEP);
    },
    /** Exactly `steps` steps, for tests. */
    run(steps: number, intent: Intent) {
      take(intent);
      for (let i = 0; i < steps; i++) step(intent);
      return eye();
    },
  };
}

export type Sim = ReturnType<typeof createSim>;
