export const ACTION = {
  reload: 1,
  throw: 2,
  nextThrow: 4,
  scope: 8,
  crouch: 16,
  medkit: 32,
  wall: 64,
  strike: 128,
  swap: 256,
  /** The next Scope the Weapon takes. */
  sight: 512,
  jump: 1024,
  prone: 2048,
  peekLeft: 4096,
  peekRight: 8192,
  /** Stows the Weapon in hand, or draws it again. */
  holster: 16384,
} as const;

/** What the player wants this frame: touch, mouse, keyboard and the Bench Walk all write one. */
export interface Intent {
  /** To the right and forward, each −1 to 1; their length is at most 1. */
  right: number;
  forward: number;
  sprint: boolean;
  /** Radians to turn since the last frame: positive turns left, and looks up. */
  turn: number;
  tilt: number;
  /** Fire is held. */
  fire: boolean;
  /** REVIVE is held. */
  revive: boolean;
  /** ACTION bits of one-off commands pressed this frame. */
  actions: number;
  /** Weapon to switch to, or −1. */
  weapon: number;
  /** Scope to put on the Weapon in hand, or −1. */
  sight: number;
  /** Free Look is held, and the radians dragged in it since the last frame. */
  freeLook: boolean;
  freeTurn: number;
  freeTilt: number;
}

export function createIntent(): Intent {
  return {
    right: 0,
    forward: 0,
    sprint: false,
    turn: 0,
    tilt: 0,
    fire: false,
    revive: false,
    actions: 0,
    weapon: -1,
    sight: -1,
    freeLook: false,
    freeTurn: 0,
    freeTilt: 0,
  };
}

export function clearIntent(intent: Intent) {
  intent.right = intent.forward = intent.turn = intent.tilt = 0;
  intent.freeTurn = intent.freeTilt = 0;
  intent.sprint = intent.fire = intent.revive = intent.freeLook = false;
  intent.actions = 0;
  intent.weapon = intent.sight = -1;
}
