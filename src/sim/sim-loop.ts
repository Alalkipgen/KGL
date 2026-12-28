/**
 * Sim Loop: fixed 60 Hz steps over plain-data actors. Movement goes through WorldQuery, so an actor
 * slides along Collision Rings. Calls allocate nothing.
 */
import type { WorldQuery } from '../world/world-query';
import type { Intent } from './intent';

export const STEP = 1 / 60;
/** Time beyond this many steps is dropped, so a stall never becomes a leap. */
export const MAX_STEPS = 5;
export const PLAYER_RADIUS = 0.4;
export const EYE_HEIGHT = 1.7;
/** Metres per second. */
export const WALK_SPEED = 3.5;
export const SPRINT_SPEED = 6;
export const MAX_PITCH = (80 * Math.PI) / 180;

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
}

export function createSim(
  query: Pick<WorldQuery, 'moveCircle'>,
  start: { x: number; z: number; yaw: number },
  /** Runs after each step, as Wave Survival does. */
  after?: (intent: Intent, seconds: number) => void,
) {
  const player: Actor = {
    x: start.x,
    z: start.z,
    yaw: start.yaw,
    pitch: 0,
    radius: PLAYER_RADIUS,
    pace: 1,
    eye: EYE_HEIGHT,
  };
  const previous = { x: start.x, z: start.z };
  const drawn = { x: start.x, y: EYE_HEIGHT, z: start.z, yaw: start.yaw, pitch: 0 };
  let spare = 0;

  function step(intent: Intent) {
    move(intent);
    after?.(intent, STEP);
  }

  function move({ right, forward, sprint }: Intent) {
    previous.x = player.x;
    previous.z = player.z;
    const length = Math.hypot(right, forward);
    if (!length) return;
    const metres = ((sprint ? SPRINT_SPEED : WALK_SPEED) * player.pace * STEP * Math.min(1, length)) / length;
    const sin = Math.sin(player.yaw);
    const cos = Math.cos(player.yaw);
    const dx = (right * cos - forward * sin) * metres;
    const dz = (-right * sin - forward * cos) * metres;
    query.moveCircle(player, dx, dz, player.radius, player);
  }

  /** Turning is applied once per frame, at once: it needs no fixed step. */
  function look({ turn, tilt }: Intent) {
    player.yaw = (player.yaw + turn) % (Math.PI * 2);
    player.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, player.pitch + tilt));
  }

  /** Where to draw the eye: `share` of the way from the step before last to the last one. */
  function eye(share = 1) {
    drawn.x = previous.x + (player.x - previous.x) * share;
    drawn.z = previous.z + (player.z - previous.z) * share;
    drawn.yaw = player.yaw;
    drawn.pitch = player.pitch;
    drawn.y = player.eye;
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
      player.eye = EYE_HEIGHT;
    },
    /** One frame: applies the look and as many steps as `seconds` holds. The returned eye is reused. */
    advance(seconds: number, intent: Intent) {
      look(intent);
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
      look(intent);
      for (let i = 0; i < steps; i++) step(intent);
      return eye();
    },
  };
}

export type Sim = ReturnType<typeof createSim>;
