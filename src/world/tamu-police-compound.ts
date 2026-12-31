/**
 * The Tamu Township Police Station: a walled compound between Tamu General Hospital and B.E.H.S (1), where the
 * Rescue story is fought, laid out after the owner's mockup. Its frame is `u` metres towards the school and `v`
 * metres towards the hospital, so the main gate faces the attackers: the station house at the back, the flag
 * before it, the lockup on the left, staff quarters on both sides and the watchtower by the gate. Only where
 * things stand lives here: sim fights over it and render draws it.
 */
import type { Box, Trunk } from './boxes.ts';

/** The middle of the compound, and the unit vectors towards the hospital and the school. */
const ORIGIN = { x: 642.4, z: -196.6 };
const FRONT = { x: -0.4226, z: -0.9063 };
const RIGHT = { x: FRONT.z, z: -FRONT.x };

export interface Spot {
  x: number;
  z: number;
}

export const toWorld = (u: number, v: number): Spot => ({
  x: ORIGIN.x + u * RIGHT.x + v * FRONT.x,
  z: ORIGIN.z + u * RIGHT.z + v * FRONT.z,
});
export const localU = (x: number, z: number) => (x - ORIGIN.x) * RIGHT.x + (z - ORIGIN.z) * RIGHT.z;
export const localV = (x: number, z: number) => (x - ORIGIN.x) * FRONT.x + (z - ORIGIN.z) * FRONT.z;

const right = Math.atan2(RIGHT.z, RIGHT.x);
const front = Math.atan2(FRONT.z, FRONT.x);
/** The ways a thing may face, as radians from +x towards +z. */
export const TURN = { right, front, left: right + Math.PI, back: front + Math.PI };
/** The yaw of someone looking into the compound from the front: 0 looks north, positive turns west. */
export const YAW_IN = Math.atan2(FRONT.x, FRONT.z);

/** The perimeter wall stands this far from the middle, along each axis. */
export const YARD = { u: 24, v: 16 };
export const inYard = (x: number, z: number) =>
  Math.abs(localU(x, z)) < YARD.u && Math.abs(localV(x, z)) < YARD.v;
export const WALL = { height: 2.6, thick: 0.45 };
/** How far the concrete drive runs out past the gate. */
export const DRIVE_OUT = 3;
/** Half the main gate's opening, and the collapsed stretch of the school-side wall. */
export const GATE_HALF = 3.5;
export const BREACH = { from: -3, to: 2.5 };
export const GATE = toWorld(0, YARD.v);

/**
 * Whether HD 3D grows no grass at (x, z): the yard's earth, the drive through the gate and the lockup, with
 * room for the blades' width.
 */
export const policePaved = (x: number, z: number, edge = 0.45) => {
  const u = Math.abs(localU(x, z));
  const v = localV(x, z);
  if (u < YARD.u + edge && Math.abs(v) < YARD.v + edge) return true;
  return u < GATE_HALF + edge && v > 0 && v < YARD.v + DRIVE_OUT + edge;
};
/** The gate's pillars, and its iron leaves swung out towards the road. */
export const ARCH = { u: GATE_HALF + 0.45, post: 0.95, height: 4.9 };
export const LEAF = { length: 3.1, swing: 1.15 };

/** Masonry, as [u0, v0, u1, v1]: a gate in front and a breach on the school side. */
export const WALLS: readonly (readonly [number, number, number, number])[] = [
  [-YARD.u, YARD.v, -GATE_HALF, YARD.v],
  [GATE_HALF, YARD.v, YARD.u, YARD.v],
  [-YARD.u, -YARD.v, YARD.u, -YARD.v],
  [-YARD.u, -YARD.v, -YARD.u, YARD.v],
  [YARD.u, -YARD.v, YARD.u, BREACH.from],
  [YARD.u, BREACH.to, YARD.u, YARD.v],
];

/**
 * The station house at the back, facing the gate: the TamuPoliceStation model, or its stand-in. Its plinth
 * reaches from its back to its veranda, `porch` metres short of its front, where only the steps reach.
 */
export const STATION = { u: 0, v: -9.5, width: 17, depth: 12, porch: 1.5, steps: 7, height: 6.95 };

/**
 * The lockup on the left, from (u0, v0) to (u1, v1): block walls on three sides and iron bars across its
 * front, at `u1`, with the cell door in them.
 */
export const LOCKUP = { u0: -21, u1: -13.4, v0: -8, v1: 1.2, height: 3.2, thick: 0.35 };
/** The cell door's span along the bars; it swings out about its `from` end by `swing` radians. */
export const CELL_DOOR_SPAN = { from: -4.25, to: -2.55, swing: Math.PI * 0.62 };
const doorway = (CELL_DOOR_SPAN.from + CELL_DOOR_SPAN.to) / 2;
export const CELL_DOOR = toWorld(LOCKUP.u1, doorway);
/** Metres from the cell door within which OPEN CELL shows. */
export const CELL_REACH = 3;
/** The bench along the lockup's back wall. */
export const BENCH = { u: -20.3, from: -6.6, to: -2.6 };
/** Where DeDee is held, facing the bars, and her way out once the door opens. */
export const CAPTIVE = { ...toWorld(-19, -4.6), yaw: Math.atan2(-RIGHT.x, -RIGHT.z) };
export const CELL_EXIT: readonly Spot[] = [
  toWorld(-17, -3.6),
  toWorld(-14.6, doorway),
  toWorld(-12.4, doorway),
  toWorld(-10.8, doorway),
];

/** The green Extraction Zone by the corner towards the road, its pickup parked alongside. */
export const EXTRACTION = { ...toWorld(-27.5, 19), radius: 4 };
/** Where the player and the Squad start: on the hospital grounds, across from the gate. */
export const START = { ...toWorld(-6, 40), yaw: YAW_IN };

type Face = keyof typeof TURN;

/** Placed pieces of the town's cover kinds, drawn and blocked as the rest of the cover is. */
export type PieceKind = 'shophouse' | 'bunker' | 'barrier' | 'drum' | 'pickup';

const piece = (kind: PieceKind, u: number, v: number, face: Face) => ({ kind, ...toWorld(u, v), turn: TURN[face] });

export const PIECES: readonly { kind: PieceKind; x: number; z: number; turn: number }[] = [
  // Staff quarters back left and on the school side, sandbags watching the gate, and drums to duck behind.
  piece('shophouse', -17.5, -12.4, 'front'),
  piece('shophouse', 19.6, -10, 'left'),
  piece('bunker', -7, 12, 'front'),
  piece('bunker', 7, 12, 'front'),
  piece('bunker', 12, 6, 'front'),
  piece('drum', -10, 12.6, 'front'),
  piece('drum', -10.7, 13.1, 'front'),
  piece('drum', 10, 12.6, 'front'),
  piece('drum', -10.6, 4, 'front'),
  piece('drum', 11.4, -2.5, 'front'),
  // Outside the gate and where the rescuers come from.
  piece('barrier', -2.4, 21.5, 'right'),
  piece('barrier', 2.4, 25, 'right'),
  piece('barrier', -10, 36, 'right'),
  piece('barrier', -7.4, 36, 'right'),
  piece('pickup', 3, 37, 'right'),
  // The truck waiting at the extraction.
  piece('pickup', -28.5, 23.5, 'right'),
];

/** The Watchtower's footprint, metres along its front and across. */
export const TOWER = { length: 3.25, width: 3.9, height: 7.2 };
export const TOWERS = [{ ...toWorld(20.5, 12), turn: TURN.front }];

export const FLAG = toWorld(0, 4.5);

/** Trees outside the walls. */
export const TREES: readonly { kind: 'shade' | 'banana'; x: number; z: number }[] = (
  [
    ['shade', -28, -9],
    ['shade', 28.5, -12],
    ['shade', 28.5, 11],
    ['banana', 27, -18],
    ['banana', -27, -16],
  ] as const
).map(([kind, u, v]) => ({ kind, ...toWorld(u, v) }));

/** A box in the compound's frame from (u0, v0) to (u1, v1), `width` across. */
function run(u0: number, v0: number, u1: number, v1: number, width: number, top: number, open = false): Box {
  const a = toWorld(u0, v0);
  const b = toWorld(u1, v1);
  return {
    x: (a.x + b.x) / 2,
    z: (a.z + b.z) / 2,
    turn: Math.atan2(b.z - a.z, b.x - a.x),
    length: Math.hypot(b.x - a.x, b.z - a.z),
    width,
    top,
    open,
  };
}

/** The cell door, which bullets and sight pass between the bars of. */
export const cellDoor = (): Box =>
  run(LOCKUP.u1, CELL_DOOR_SPAN.from, LOCKUP.u1, CELL_DOOR_SPAN.to, 0.12, 2.4, true);

/** Where a gate leaf's far end stands, on the right (`side` 1) or the left (-1) pillar. */
export const leafEnd = (side: number): [number, number] => [
  side * (GATE_HALF - LEAF.length * Math.cos(LEAF.swing)),
  YARD.v + LEAF.length * Math.sin(LEAF.swing),
];

/** Everything that blocks but the cell door and the pieces of cover. */
export function policeBoxes(): Box[] {
  const { u0, u1, v0, v1, height, thick } = LOCKUP;
  const { u, v, width, depth, porch, steps, height: tall } = STATION;
  const veranda = v + depth / 2 - porch;
  return [
    ...WALLS.map(([a, b, c, d]) => run(a, b, c, d, WALL.thick, WALL.height)),
    ...[-ARCH.u, ARCH.u].map((u) => run(u - ARCH.post / 2, YARD.v, u + ARCH.post / 2, YARD.v, ARCH.post, ARCH.height)),
    ...[-1, 1].map((side) => run(side * GATE_HALF, YARD.v, ...leafEnd(side), 0.12, 2.2, true)),
    run(u - width / 2, (v - depth / 2 + veranda) / 2, u + width / 2, (v - depth / 2 + veranda) / 2, veranda - v + depth / 2, tall),
    run(u - steps / 2, veranda + porch / 2, u + steps / 2, veranda + porch / 2, porch, 0.6),
    run(u0, v0, u1, v0, thick, height),
    run(u0, v1, u1, v1, thick, height),
    run(u0, v0, u0, v1, thick, height),
    run(u1, v0, u1, CELL_DOOR_SPAN.from, 0.12, 2.4, true),
    run(u1, CELL_DOOR_SPAN.to, u1, v1, 0.12, 2.4, true),
    run(BENCH.u, BENCH.from, BENCH.u, BENCH.to, 0.55, 0.5),
    { ...FLAG, turn: TURN.front, length: 2.4, width: 2.4, top: 0.66 },
    ...TOWERS.map(({ x, z, turn }) => ({ x, z, turn, length: TOWER.length, width: TOWER.width, top: TOWER.height })),
  ];
}

export const policeTrunks = (): Trunk[] =>
  TREES.map(({ kind, x, z }) => ({ x, z, radius: kind === 'shade' ? 0.35 : 0.2, height: kind === 'shade' ? 4 : 2.5 }));

/** Where the town's own cover must not go: the compound, the ground before it and the extraction. */
export function policeKeeps(x: number, z: number): boolean {
  const u = localU(x, z);
  const v = localV(x, z);
  return u > -36 && u < 31 && v > -22 && v < 46;
}

/** A post a Bot holds, walking there by way of `via`. */
export interface Post {
  x: number;
  z: number;
  via: readonly Spot[];
}

const post = (u: number, v: number, ...via: [number, number][]): Post => ({
  ...toWorld(u, v),
  via: via.map(([a, b]) => toWorld(a, b)),
});

/** Where the guards stand, those facing the attack first. */
export const GUARDS: readonly Post[] = [
  post(-2.5, 13.6),
  post(2.5, 13.2),
  post(-7, 8.3),
  post(7, 8.3),
  post(6, 18.5),
  post(-18, 8),
  post(18, 8),
  post(-4, 0),
  post(4, -0.5),
  post(18, -2),
  post(13, -7),
  post(-11.5, -1),
  post(21, 14.5),
  post(-11.2, -9.5),
  post(10.5, -10),
  post(0, 9),
];

/** Where reinforcements come from, on the main road past the hospital. */
export const ROAD: readonly Spot[] = [
  { x: 693, z: -296.6 },
  { x: 698.4, z: -286.6 },
  { x: 704.2, z: -275 },
  { x: 709.6, z: -264.5 },
];
/** The way from the road, past the hospital, to the ground before the gate. */
const APPROACH: readonly Spot[] = [toWorld(-86, 37), toWorld(-52, 34), toWorld(-21, 28)];
const inward = (u: number, v: number, ...via: [number, number][]): Post => {
  const at = post(u, v, ...via);
  return { ...at, via: [...APPROACH, ...at.via] };
};
/** Through the gate, between the barriers, and past the sandbags into the yard. */
const gate: [number, number] = [0, 23];
const door: [number, number] = [0, 8];

/** Where reinforcements stand: across the way to the Extraction Zone and back into the yard. */
export const REINFORCEMENTS: readonly Post[] = [
  inward(-20, 21),
  inward(-12, 23),
  inward(-5, 22, [-12, 23]),
  inward(2, 9, gate, door),
  inward(-6, 8.5, gate, door),
  inward(6, 4, gate, door),
  inward(-15, 20),
  inward(-3, 26),
  inward(-14, 6, gate, door),
  inward(12, 1.5, gate, door),
  inward(-22, 24),
  inward(-8, 22, gate),
  inward(-18, 4, gate, door),
  inward(8, 0, gate, door),
];

/** Supplies left in the yard, the first ones kept on harder fights. */
export const SUPPLIES: readonly (Spot & { kind: 'health' | 'armor' | 'ammo' })[] = [
  { kind: 'health', ...toWorld(-3.5, -1.5) },
  { kind: 'ammo', ...toWorld(13, -2) },
  { kind: 'armor', ...toWorld(-13, 5) },
  { kind: 'health', ...toWorld(18, 5) },
];