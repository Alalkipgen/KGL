/**
 * The South Checkpoint: a fenced compound astride the highway by the Town welcome sign, where the Outpost
 * story is fought. Its frame is `u` metres east of the highway's centre line and `v` metres south along it,
 * so the boom gate faces the attackers coming up from the south. Only where things stand lives here: sim
 * fights over it and render draws it.
 */
import type { Box, Trunk } from './boxes.ts';

/** The frame's origin on the highway's centre line, and the unit vectors south along it and east. */
const ORIGIN = { x: -160.14, z: 860 };
const SOUTH = { x: -0.0867, z: 0.99623 };
const EAST = { x: SOUTH.z, z: -SOUTH.x };

export interface Spot {
  x: number;
  z: number;
}

export const toWorld = (u: number, v: number): Spot => ({
  x: ORIGIN.x + u * EAST.x + v * SOUTH.x,
  z: ORIGIN.z + u * EAST.z + v * SOUTH.z,
});
export const localU = (x: number, z: number) => (x - ORIGIN.x) * EAST.x + (z - ORIGIN.z) * EAST.z;
export const localV = (x: number, z: number) => (x - ORIGIN.x) * SOUTH.x + (z - ORIGIN.z) * SOUTH.z;

const east = Math.atan2(EAST.z, EAST.x);
const south = Math.atan2(SOUTH.z, SOUTH.x);
/** The ways a thing may face, as radians from +x towards +z. */
export const TURN = { east, south, west: east + Math.PI, north: south + Math.PI };
/** The yaw of someone looking up the highway to the north, and south: 0 looks north, positive turns west. */
export const YAW_NORTH = Math.atan2(SOUTH.x, SOUTH.z);
export const YAW_SOUTH = YAW_NORTH + Math.PI;

/** The yard inside the wire. */
export const YARD = { west: -30, east: 13, north: -27, south: 22 };
export const inYard = (x: number, z: number) => {
  const u = localU(x, z);
  const v = localV(x, z);
  return u > YARD.west && u < YARD.east && v > YARD.north && v < YARD.south;
};

/** Whether HD 3D grows no grass at (x, z): the yard's earth and road, with room for the blades' width. */
export const outpostPaved = (x: number, z: number, edge = 0.45) => {
  const u = localU(x, z);
  const v = localV(x, z);
  return u > YARD.west - edge && u < YARD.east + edge && v > YARD.north - edge && v < YARD.south + edge;
};

/** Where the boom gate crosses the highway, metres south of the origin. */
export const GATE_V = 10;
export const GATE = toWorld(0, GATE_V);
export const FLAG = toWorld(-12.5, -6);
/** Metres round the flagpole that must be held to capture it. */
export const CAPTURE_RADIUS = 8;
/** Where the player and the Squad start: behind roadside cover, 40 m or so below the gate. */
export const START = { ...toWorld(-9, 52), yaw: YAW_NORTH };

type Face = keyof typeof TURN;

/** Placed pieces of the town's cover kinds, drawn and blocked as the rest of the cover is. */
export type PieceKind = 'stiltHouse' | 'shophouse' | 'bunker' | 'checkpoint' | 'barrier' | 'drum' | 'pickup';

const piece = (kind: PieceKind, u: number, v: number, face: Face) => ({ kind, ...toWorld(u, v), turn: TURN[face] });

export const PIECES: readonly { kind: PieceKind; x: number; z: number; turn: number }[] = [
  // The command house behind the flag, and the barracks along the west wire.
  piece('stiltHouse', -12.5, -20, 'south'),
  piece('shophouse', -24, 1, 'east'),
  piece('bunker', -11, 5, 'south'),
  piece('bunker', 9, -5, 'south'),
  piece('checkpoint', -8, 13, 'south'),
  // A chicane on the road below the gate.
  piece('barrier', -2.2, 15, 'east'),
  piece('barrier', 2.2, 19, 'east'),
  piece('pickup', -10, 18.5, 'east'),
  piece('pickup', 8, -22, 'north'),
  piece('drum', 5.6, 14, 'south'),
  piece('drum', 6.3, 14.6, 'south'),
  piece('drum', -5.8, 3, 'south'),
  piece('drum', -6.5, 3.5, 'south'),
  piece('drum', -14.8, -2, 'south'),
  // Cover by the road where the attack starts.
  piece('barrier', -9, 47, 'east'),
  piece('barrier', -6.4, 47, 'east'),
  piece('pickup', 9, 44, 'north'),
  piece('checkpoint', -9, 36, 'north'),
];

/** The Watchtower's footprint, metres along its front and across. */
export const TOWER = { length: 3.25, width: 3.9, height: 7.2 };
export const TOWERS = [
  { ...toWorld(-22, 15), turn: TURN.south },
  { ...toWorld(9.5, -12.5), turn: TURN.west },
];

/** Ammo crates by the command house and the booth, each the HD Pack's AmmoCrate in size. */
export const CRATE = { length: 0.5, width: 0.32, top: 0.26 };
export const CRATES = [
  { ...toWorld(-8.1, -19), turn: TURN.south },
  { ...toWorld(-8, -17.9), turn: TURN.south + 0.2 },
  { ...toWorld(9.2, 7.2), turn: TURN.east - 0.1 },
];

export const BOOTH = { u: 8.6, v: GATE_V, length: 3.4, width: 3.8, height: 3.2 };
export const GANTRY = { u: 6.2, v: GATE_V + 1.2, height: 5.2 };
/** The boom's pivot post east of the road, and the post its end rests on. */
export const BOOM = { u: 5.2, v: GATE_V, length: 9.8, rest: -4.9, height: 1.05 };

/** Barbed wire, as [u0, v0, u1, v1]: gaps let the road through and leave a flank open each side. */
export const FENCES: readonly (readonly [number, number, number, number])[] = [
  [-30, 22, -6, 22],
  [6, 22, 13, 22],
  [-30, -27, -6, -27],
  [6, -27, 13, -27],
  [-30, -27, -30, -7],
  [-30, -1, -30, 22],
  [13, -27, 13, -20.5],
  [13, -14, 13, -2],
  [13, 4, 13, 22],
];
export const FENCE_HEIGHT = 2;

/** Trees shading the outside of the wire. */
export const TREES: readonly { kind: 'shade' | 'banana'; x: number; z: number }[] = (
  [
    ['shade', -34, 16],
    ['shade', -35, -13],
    ['shade', -28, -31],
    ['shade', -21, 30],
    ['banana', -32.5, 24],
    ['banana', -32, -24],
    ['banana', -17, -31],
  ] as const
).map(([kind, u, v]) => ({ kind, ...toWorld(u, v) }));

/** A box in the compound's frame, its `length` running north to south. */
const box = (u: number, v: number, length: number, width: number, top: number, open = false): Box => ({
  ...toWorld(u, v),
  turn: TURN.south,
  length,
  width,
  top,
  open,
});

/** Everything that blocks but the pieces of cover: booth, posts, plinth, towers, crates and wire. */
export function outpostBoxes(): Box[] {
  return [
    box(BOOTH.u, BOOTH.v, BOOTH.width, BOOTH.length, BOOTH.height),
    box(-GANTRY.u, GANTRY.v, 0.32, 0.32, GANTRY.height),
    box(GANTRY.u, GANTRY.v, 0.32, 0.32, GANTRY.height),
    box(BOOM.u, BOOM.v, 0.7, 0.7, 1.15),
    box(BOOM.rest, BOOM.v, 0.22, 0.22, 1.1),
    { ...FLAG, turn: TURN.south, length: 2.2, width: 2.2, top: 0.66 },
    ...TOWERS.map(({ x, z, turn }) => ({ x, z, turn, length: TOWER.length, width: TOWER.width, top: TOWER.height })),
    ...CRATES.map(({ x, z, turn }) => ({ x, z, turn, ...CRATE })),
    ...FENCES.map(([u0, v0, u1, v1]) => {
      const a = toWorld(u0, v0);
      const b = toWorld(u1, v1);
      return {
        x: (a.x + b.x) / 2,
        z: (a.z + b.z) / 2,
        turn: Math.atan2(b.z - a.z, b.x - a.x),
        length: Math.hypot(b.x - a.x, b.z - a.z),
        width: 0.2,
        top: FENCE_HEIGHT,
        open: true,
      };
    }),
  ];
}

export const outpostTrunks = (): Trunk[] =>
  TREES.map(({ kind, x, z }) => ({ x, z, radius: kind === 'shade' ? 0.35 : 0.2, height: kind === 'shade' ? 4 : 2.5 }));

/** Where the town's own cover must not go: the yard, its wire and the start of the attack. */
export function outpostKeeps(x: number, z: number): boolean {
  const u = localU(x, z);
  const v = localV(x, z);
  return u > YARD.west - 5 && u < YARD.east + 5 && v > YARD.north - 5 && v < 56;
}

/** A post a garrison Bot holds, walking there from the road by way of `via`. */
export interface Post {
  x: number;
  z: number;
  via: readonly Spot[];
}

const post = (u: number, v: number, ...via: [number, number][]): Post => ({
  ...toWorld(u, v),
  via: via.map(([a, b]) => toWorld(a, b)),
});

/** Where the first garrison stands, facing the gate. The nearest to the attack fill first. */
export const GARRISON: readonly Post[] = [
  post(-3, 12),
  post(3, 8),
  post(7.5, 14),
  post(-10, 9.5),
  post(-11, 1.8),
  post(9, -8),
  post(-19, 9),
  post(-25, 12),
  post(11, 8),
  post(-19.5, -4),
  post(3, -6),
  post(-5, -1.5),
  post(-18, -17),
  post(-6, -18),
  post(6, -17),
  post(-2, -23),
];

/** Where reinforcements come on the highway from the north, and the gap in the wire they pass. */
export const NORTH_ROAD: readonly Spot[] = [-1.8, 1.8, -0.4, 2.4, -2.4, 0.8].map((u, i) => toWorld(u, -66 - i * 1.5));
const gap = (u: number): [number, number] => [u, -29];

export const REINFORCEMENTS: readonly Post[] = [
  post(-3, -10, gap(-2)),
  post(4, -10, gap(2)),
  post(-1, 3, gap(0)),
  post(3, 3, gap(2)),
  post(-16, -10, gap(-2), [-4, -11]),
  post(-18, 2, gap(-2), [-4, -11], [-16, -10]),
  post(-4, 8, gap(0), [-2, 0]),
  post(8, -16, gap(2)),
  post(-9, -12, gap(-2)),
  post(0, -16, gap(0)),
  post(-14, 10, gap(-1), [-2, 0], [-4, 9]),
  post(7, 1, gap(1), [4, -8]),
  post(-22, -6, gap(-2), [-4, -11], [-16, -10]),
  post(0, -1, gap(0)),
];

/** Places round the flagpole the last of the garrison push to, and a way in past the command house. */
export const ASSAULT: readonly Spot[] = Array.from({ length: 8 }, (_, k) => ({
  x: FLAG.x + Math.cos((k / 4) * Math.PI) * 5,
  z: FLAG.z + Math.sin((k / 4) * Math.PI) * 5,
}));
export const HUB: Spot = toWorld(-4, -9);

/** Supplies left in the yard, the first ones kept on harder fights. */
export const SUPPLIES: readonly (Spot & { kind: 'health' | 'armor' | 'ammo' })[] = [
  { kind: 'health', ...toWorld(-15, 11) },
  { kind: 'ammo', ...toWorld(8, 4) },
  { kind: 'armor', ...toWorld(-9, -12) },
  { kind: 'health', ...toWorld(2, -13) },
];
