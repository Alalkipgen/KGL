/** What the player wants this frame: touch, mouse, keyboard and the Bench Walk all write one. */
export interface Intent {
  /** To the right and forward, each −1 to 1; their length is at most 1. */
  right: number;
  forward: number;
  sprint: boolean;
  /** Radians to turn since the last frame: positive turns left, and looks up. */
  turn: number;
  tilt: number;
}

export function createIntent(): Intent {
  return { right: 0, forward: 0, sprint: false, turn: 0, tilt: 0 };
}

export function clearIntent(intent: Intent) {
  intent.right = intent.forward = intent.turn = intent.tilt = 0;
  intent.sprint = false;
}
