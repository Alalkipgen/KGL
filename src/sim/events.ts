/** What happened in the combat steps, for drawing and sound: a fixed list, emptied once a frame. */
export const EVENT = {
  shot: 0,
  enemyShot: 1,
  hit: 2,
  headshot: 3,
  kill: 4,
  hurt: 5,
  explosion: 6,
  reload: 7,
  throw: 8,
  wave: 9,
  cleared: 10,
  over: 11,
  empty: 12,
  swing: 13,
  pickup: 14,
  heal: 15,
  wall: 16,
  uav: 17,
  strikeReady: 18,
  smoke: 19,
  burn: 20,
  incoming: 21,
  /** A squadmate's shot, and the Squad's own news: the value is its place in the Squad. */
  allyShot: 22,
  down: 23,
  revived: 24,
  bledOut: 25,
  joined: 26,
  /** A story moves on to its next objective (the value is its number), or is won. */
  objective: 27,
  won: 28,
} as const;

export type EventType = (typeof EVENT)[keyof typeof EVENT];

export interface CombatEvent {
  type: EventType;
  /** Where from and where to, in world metres. */
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  /** Weapon index, blast radius or wave number, by type. */
  value: number;
}

const CAPACITY = 96;

export function createEvents() {
  const list: CombatEvent[] = Array.from({ length: CAPACITY }, () => ({
    type: EVENT.shot,
    x: 0,
    y: 0,
    z: 0,
    tx: 0,
    ty: 0,
    tz: 0,
    value: 0,
  }));
  return {
    list,
    count: 0,
    /** Drops the event when the list is full: only its looks and sound are lost. */
    add(type: EventType, value = 0, x = 0, y = 0, z = 0, tx = 0, ty = 0, tz = 0) {
      if (this.count >= CAPACITY) return;
      const event = list[this.count++];
      event.type = type;
      event.value = value;
      event.x = x;
      event.y = y;
      event.z = z;
      event.tx = tx;
      event.ty = ty;
      event.tz = tz;
    },
    clear() {
      this.count = 0;
    },
    /**
     * Hands each event to `hear`, then empties the list. One that throws goes to `failed`; the rest are still
     * heard, and none is ever heard twice.
     */
    drain(hear: (event: CombatEvent) => void, failed: (error: unknown) => void) {
      try {
        for (let i = 0; i < this.count; i++) {
          try {
            hear(list[i]);
          } catch (error) {
            failed(error);
          }
        }
      } finally {
        this.count = 0;
      }
    },
  };
}

export type CombatEvents = ReturnType<typeof createEvents>;
