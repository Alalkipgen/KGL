/**
 * The Tamu Township Police Station's scenery, in both Graphics Modes: the walled yard and gate with its sign,
 * the lockup with its iron bars and swinging cell door, the flag and the green Extraction Zone. The
 * station house, the tower and the trees are drawn here only where no real model stands in for them, and in
 * Classic DeDee waits in her cell as a figure of boxes. It is one mesh, drawn only when in view; its moving
 * end is uploaded again each frame.
 */
import { Sphere, Vector3 } from 'three';
import type { MissionStatus } from '../sim/combat';
import {
  ARCH,
  BENCH,
  BREACH,
  CAPTIVE,
  CELL_DOOR_SPAN,
  DRIVE_OUT,
  EXTRACTION,
  FLAG,
  GATE_HALF,
  leafEnd,
  localU,
  localV,
  LOCKUP,
  STATION,
  TOWER,
  TOWERS,
  toWorld,
  TREES,
  TURN,
  WALL,
  WALLS,
  YARD,
} from '../world/tamu-police-compound';
import {
  atlas,
  cloth,
  CREAM,
  DIRT,
  FAR_COMPOUND,
  flag,
  GREY,
  PLATE,
  RED,
  ring,
  sceneryMesh,
  SIGN,
  soup,
  towerStandIn,
  treeStandIn,
  type Area,
  type P,
} from './soup';

/** The colours of the owner's mockup. */
const MASONRY = 0xecebe6;
const BLOCKS = 0xb7bcc0;
const POST = 0x8e4a32;
const RUST = 0x9c5440;
const ZINC = 0xa9adae;
const IRON = 0x272c32;
const TIMBER = 0x8a6a4a;
const CONCRETE = 0xb4afa2;
const GLASS = 0x2f3b45;
const WOOD = 0x5a3f2b;
/** Radians a second the cell door swings open or shut. */
const SWING = 1.8;
const ZONE = { idle: 0x2f6b32, open: 0x5ee06a };

export interface PoliceSceneryOptions {
  hd: boolean;
  /** Draw stand-ins for the station house, the tower and the trees, for want of their models. */
  station: boolean;
  tower: boolean;
  trees: boolean;
}

export function createPoliceScenery({ hd, station, tower, trees }: PoliceSceneryOptions) {
  const fixed = soup(!hd);
  const at = (u: number, v: number, y: number): P => {
    const p = toWorld(u, v);
    return [p.x, y, p.z];
  };
  /** A box from (u0, v0) to (u1, v1), from height `y0` to `y1`. */
  const block = (u0: number, v0: number, u1: number, v1: number, y0: number, y1: number, hex: number) => {
    const p = toWorld((u0 + u1) / 2, (v0 + v1) / 2);
    fixed.box(p.x, (y0 + y1) / 2, p.z, Math.abs(u1 - u0) / 2, (y1 - y0) / 2, Math.abs(v1 - v0) / 2, TURN.right, hex);
  };
  const patch = (u0: number, v0: number, u1: number, v1: number, hex: number, y = 0.03) =>
    fixed.quad([at(u0, v1, y), at(u1, v1, y), at(u1, v0, y), at(u0, v0, y)], hex);
  /** A painted board from `left` to `right`, as its reader sees it, between heights `y0` and `y1`. */
  const board = (left: [number, number], right: [number, number], y0: number, y1: number, area: Area) =>
    fixed.quad([at(...left, y0), at(...right, y0), at(...right, y1), at(...left, y1)], 0xffffff, 1, area);

  patch(-YARD.u, -YARD.v, YARD.u, YARD.v, DIRT);
  patch(-GATE_HALF, STATION.v + STATION.depth / 2 - 0.2, GATE_HALF, YARD.v + DRIVE_OUT, CONCRETE, 0.04);

  // White masonry walls with maroon bands and pillars.
  for (const [u0, v0, u1, v1] of WALLS) {
    const t = WALL.thick / 2;
    const [du, dv] = u0 === u1 ? [t, 0] : [0, t];
    const band = (grow: number, y0: number, y1: number, hex: number) =>
      block(u0 - du * grow, v0 - dv * grow, u1 + du * grow, v1 + dv * grow, y0, y1, hex);
    band(1, 0.38, WALL.height - 0.18, MASONRY);
    band(1.12, 0, 0.38, RED);
    band(1.18, WALL.height - 0.18, WALL.height, RED);
    const posts = Math.ceil(Math.hypot(u1 - u0, v1 - v0) / 7);
    for (let k = 0; k <= posts; k++) {
      const u = u0 + ((u1 - u0) * k) / posts;
      const v = v0 + ((v1 - v0) * k) / posts;
      block(u - 0.32, v - 0.32, u + 0.32, v + 0.32, 0, WALL.height + 0.35, MASONRY);
    }
  }
  // Rubble where the school-side wall came down.
  for (const [u, v, s] of [
    [0.4, BREACH.from + 0.5, 0.35],
    [-0.5, BREACH.from + 0.9, 0.22],
    [0.6, BREACH.to - 0.4, 0.3],
    [-0.3, BREACH.to - 1, 0.18],
    [0.9, -0.6, 0.15],
  ]) {
    fixed.box(...at(YARD.u + u, v, s * 0.6), s, s * 0.6, s * 0.8, TURN.right + u * 3, MASONRY);
  }

  // The gate: cream pillars, a beam, the sign over it, read from both sides, and the iron leaves swung out.
  const half = ARCH.post / 2;
  for (const side of [-1, 1]) {
    const u = side * ARCH.u;
    block(u - half, YARD.v - half, u + half, YARD.v + half, 0, ARCH.height, CREAM);
    block(u - half - 0.05, YARD.v - half - 0.05, u + half + 0.05, YARD.v + half + 0.05, 0, 0.5, RED);
    const hinge: [number, number] = [side * GATE_HALF, YARD.v];
    const end = leafEnd(side);
    const along = (t: number): [number, number] => [hinge[0] + (end[0] - hinge[0]) * t, hinge[1] + (end[1] - hinge[1]) * t];
    for (let k = 0; k <= 8; k++) {
      const [bu, bv] = along(0.05 + k * 0.118);
      block(bu - 0.035, bv - 0.035, bu + 0.035, bv + 0.035, 0.08, 2.22, IRON);
    }
    for (const y of [0.3, 2.04]) {
      const [a, b] = [along(0), along(1)];
      const middle = toWorld((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      const [p, q] = [toWorld(...a), toWorld(...b)];
      fixed.box(middle.x, y + 0.06, middle.z, Math.hypot(q.x - p.x, q.z - p.z) / 2, 0.06, 0.05, Math.atan2(q.z - p.z, q.x - p.x), IRON);
    }
  }
  const beam = ARCH.u + half + 0.1;
  block(-beam, YARD.v - 0.45, beam, YARD.v + 0.45, 4.42, 4.55, RED);
  block(-beam, YARD.v - 0.42, beam, YARD.v + 0.42, 4.55, 5.1, CREAM);
  block(-3.5, YARD.v - 0.1, 3.5, YARD.v + 0.1, 5.1, 6.6, IRON);
  board([-3.35, YARD.v + 0.11], [3.35, YARD.v + 0.11], 5.18, 6.52, SIGN);
  board([3.35, YARD.v - 0.11], [-3.35, YARD.v - 0.11], 5.18, 6.52, SIGN);

  // The fascia over the station's porch.
  const { u: su, v: sv, width, depth } = STATION;
  const porch = sv + depth / 2 - 0.75;
  board([su - 2.1, porch], [su + 2.1, porch], 3.2, 3.75, SIGN);

  if (station) {
    const [w, back] = [width / 2, sv - depth / 2];
    const face = sv + 2.4;
    const veranda = sv + 4.2;
    block(su - w, back, su + w, sv + depth / 2 - STATION.porch, 0, 0.55, CONCRETE);
    block(su - 2.4, veranda, su + 2.4, sv + depth / 2, 0, 0.28, CONCRETE);
    block(su - w + 0.4, back + 1.2, su + w - 0.4, face, 0.55, 4.4, CREAM);
    block(su - w + 0.38, back + 1.18, su + w - 0.38, face + 0.02, 0.55, 1.1, RED);
    // Windows and the door, on the front.
    for (const x of [-6.4, -4, 4, 6.4]) {
      block(x - 0.75, face, x + 0.75, face + 0.04, 1.6, 3, CONCRETE);
      block(x - 0.6, face, x + 0.6, face + 0.07, 1.72, 2.88, GLASS);
      block(x - 0.04, face, x + 0.04, face + 0.09, 1.72, 2.88, CONCRETE);
    }
    block(-1.1, face, 1.1, face + 0.05, 0.55, 3.1, WOOD);
    // The veranda and its porch.
    for (const x of [-8, -5.2, -2.2, 2.2, 5.2, 8]) {
      const z = Math.abs(x) < 3 ? veranda + 0.6 : veranda;
      block(x - 0.18, z - 0.18, x + 0.18, z + 0.18, 0.55, 4, POST);
    }
    block(su - w - 0.3, face, su + w + 0.3, veranda + 0.3, 3.9, 4.15, RUST);
    block(su - 2.6, veranda, su + 2.6, veranda + 0.9, 3.75, 4.2, RED);
    // A hipped rust roof: two long slopes and two ends.
    const [e, r] = [4.3, 6.95];
    const [a, b] = [at(su - w - 0.6, face + 0.8, e), at(su + w + 0.6, face + 0.8, e)];
    const [c, k] = [at(su + w + 0.6, back + 0.6, e), at(su - w - 0.6, back + 0.6, e)];
    const middle = (face + 0.8 + back + 0.6) / 2;
    const [l, m] = [at(su - w + 3.5, middle, r), at(su + w - 3.5, middle, r)];
    fixed.quad([a, b, m, l], RUST, 0.95, undefined, true);
    fixed.quad([c, k, l, m], RUST, 0.75, undefined, true);
    fixed.quad([b, c, m, m], RUST, 0.85, undefined, true);
    fixed.quad([k, a, l, l], RUST, 0.85, undefined, true);
    // The porch's gable.
    const [g, h, i] = [at(-2.8, veranda + 0.95, 4.2), at(2.8, veranda + 0.95, 4.2), at(0, veranda + 0.95, 5.6)];
    fixed.quad([g, h, i, i], CREAM);
    for (const [from, to] of [
      [g, i],
      [i, h],
    ]) {
      fixed.quad([from, to, [to[0], to[1] + 0.15, to[2]], [from[0], from[1] + 0.15, from[2]]], RED, 1, undefined, true);
      const far = (p: P): P => [p[0] - (toWorld(0, 2).x - toWorld(0, 0).x), p[1], p[2] - (toWorld(0, 2).z - toWorld(0, 0).z)];
      fixed.quad([from, to, far(to), far(from)], RUST, 0.9, undefined, true);
    }
  }

  // The lockup: block walls, a zinc roof, iron bars across the front and a bench along the back.
  const { u0, u1, v0, v1, height, thick } = LOCKUP;
  const t = thick / 2;
  const { from, to } = CELL_DOOR_SPAN;
  patch(u0, v0, u1 + 0.5, v1, CONCRETE, 0.05);
  block(u0 - t, v0 - t, u1 + t, v0 + t, 0, height, BLOCKS);
  block(u0 - t, v1 - t, u1 + t, v1 + t, 0, height, BLOCKS);
  block(u0 - t, v0, u0 + t, v1, 0, height, BLOCKS);
  /** Upright bars along the front from `a` to `b`, above a low wall. */
  const front = (a: number, b: number) => {
    block(u1 - t, a, u1 + t, b, 0, 0.9, BLOCKS);
    const n = Math.max(1, Math.round((b - a) / 0.22));
    for (let k = 1; k < n; k++) {
      const v = a + ((b - a) * k) / n;
      block(u1 - 0.025, v - 0.025, u1 + 0.025, v + 0.025, 0.9, 2.45, IRON);
    }
    block(u1 - 0.04, a, u1 + 0.04, b, 1.85, 1.92, IRON);
  };
  front(v0 + t, from - 0.08);
  front(to + 0.08, v1 - t);
  block(u1 - t, v0, u1 + t, v1, 2.45, height, BLOCKS);
  block(u0 - 0.45, v0 - 0.45, u1 + 0.55, v1 + 0.45, height, height + 0.1, RED);
  block(u0 - 0.55, v0 - 0.55, u1 + 0.65, v1 + 0.55, height + 0.1, height + 0.28, ZINC);
  for (let v = v0; v <= v1; v += 1.15) block(u0 - 0.55, v - 0.05, u1 + 0.65, v + 0.05, height + 0.28, height + 0.33, GREY);
  block(BENCH.u - 0.28, BENCH.from, BENCH.u + 0.28, BENCH.to, 0.42, 0.52, TIMBER);
  for (const v of [BENCH.from + 0.2, BENCH.to - 0.2]) block(BENCH.u - 0.25, v - 0.05, BENCH.u + 0.25, v + 0.05, 0, 0.42, IRON);
  const plate = (from + to) / 2;
  block(u1 + t, plate - 1.55, u1 + t + 0.05, plate + 1.55, 2.52, 3.14, IRON);
  board([u1 + t + 0.06, plate + 1.45], [u1 + t + 0.06, plate - 1.45], 2.57, 3.09, PLATE);

  if (tower) for (const post of TOWERS) towerStandIn(fixed, post, TOWER);
  if (trees) for (const tree of TREES) treeStandIn(fixed, tree);
  flag(fixed, FLAG.x, FLAG.z, TURN.front);

  // The moving part, last: the cell door, the flag's cloth, the Extraction Zone and, in Classic, DeDee.
  const doorStart = fixed.count();
  for (let k = 0; k <= 6; k++) {
    const v = from + ((to - from) * k) / 6;
    const r = k % 6 ? 0.025 : 0.045;
    block(u1 - r, v - r, u1 + r, v + r, 0.06, 2.42, IRON);
  }
  for (const y of [0.1, 1.2, 2.34]) block(u1 - 0.045, from, u1 + 0.045, to, y, y + 0.08, IRON);
  const doorEnd = fixed.count();
  const right = toWorld(1, 0);
  const zero = toWorld(0, 0);
  const wave = cloth(fixed, FLAG.x, FLAG.z, right.x - zero.x, right.z - zero.z);
  const drawZone = ring(fixed, EXTRACTION.x, EXTRACTION.z, EXTRACTION.radius);
  const captiveStart = fixed.count();
  if (!hd) {
    // Sitting on the bench, facing the bars: legs, back and head.
    const seat = (BENCH.from + BENCH.to) / 2;
    const part = (du: number, dv: number, y: number, hu: number, hy: number, hv: number, hex: number) =>
      fixed.box(...at(BENCH.u + du, seat + dv, y), hu, hy, hv, TURN.right, hex);
    for (const side of [-0.12, 0.12]) {
      part(0.2, side, 0.6, 0.26, 0.09, 0.09, 0x45506a);
      part(0.44, side, 0.27, 0.08, 0.27, 0.08, 0x45506a);
    }
    part(0, 0, 0.88, 0.14, 0.33, 0.23, 0x3f5a36);
    part(0, 0, 1.36, 0.13, 0.14, 0.13, 0xc9976f);
    part(-0.08, 0, 1.45, 0.13, 0.08, 0.15, 0x1d1712);
  }

  const sheet = atlas('TAMU TOWNSHIP POLICE STATION', '#152b4f', 'တမူးမြို့မရဲစခန်း', 'အချုပ်ခန်း · LOCKUP');
  const { mesh, position, colour, upload } = sceneryMesh(fixed, sheet, hd, doorStart, doorEnd);
  mesh.geometry.boundingSphere = new Sphere(new Vector3(zero.x, 2, zero.z), 46);
  const at3 = position.array as Float32Array;
  /** The shut door's corners about its hinge: along the door, out of it and up. */
  const door = Float32Array.from({ length: (doorEnd - doorStart) * 3 }, (_, i) => {
    const n = (doorStart + Math.floor(i / 3)) * 3;
    if (i % 3 === 0) return localV(at3[n], at3[n + 2]) - from;
    return i % 3 === 1 ? localU(at3[n], at3[n + 2]) - u1 : at3[n + 1];
  });
  const captive = at3.slice(captiveStart * 3);
  let swing = 0;
  let shown = true;
  let zone = -2;
  let wind = 0;

  /** Turns the door about its hinge, without making garbage. */
  function swingDoor() {
    const [cos, sin] = [Math.cos(swing), Math.sin(swing)];
    const ux = right.x - zero.x;
    const uz = right.z - zero.z;
    const hinge = toWorld(u1, from);
    let n = doorStart * 3;
    for (let i = 0; i < door.length; i += 3) {
      const [a, b] = [door[i], door[i + 1]];
      const u = a * sin + b * cos;
      const v = a * cos - b * sin;
      // The front axis is the right one turned a quarter back.
      at3[n++] = hinge.x + u * ux - v * uz;
      at3[n++] = door[i + 2];
      at3[n++] = hinge.z + u * uz + v * ux;
    }
  }

  function sit(there: boolean) {
    shown = there;
    if (there) return at3.set(captive, captiveStart * 3);
    // Sunk under the ground, out of sight.
    for (let i = captiveStart * 3; i < at3.length; i += 3) {
      at3[i] = CAPTIVE.x;
      at3[i + 1] = -1;
      at3[i + 2] = CAPTIVE.z;
    }
  }

  function paintZone(hex: number) {
    drawZone(at3, colour.array as Float32Array, hex);
    upload(colour);
    zone = hex;
  }

  wave(at3, wind);
  sit(false);
  paintZone(-1);

  return {
    meshes: [mesh],
    /**
     * One frame: the flag waves, the cell door swings and the Extraction Zone lights for the escort. Far from
     * the player only what changed is uploaded.
     */
    update(mission: MissionStatus | null, x: number, z: number, seconds: number) {
      wind += seconds;
      const near = Math.hypot(x - zero.x, z - zero.z) <= FAR_COMPOUND;
      mesh.castShadow = hd && near;
      let moved = near;
      const here = mission?.story === 'rescue' ? mission : null;
      const goal = here?.phase === 'escort' ? CELL_DOOR_SPAN.swing : 0;
      // A new story shuts the door at once.
      const next = goal ? Math.min(goal, swing + SWING * seconds) : 0;
      if (next !== swing) {
        swing = next;
        swingDoor();
        moved = true;
      }
      if (!hd && shown !== !!here?.captive) {
        sit(!shown);
        moved = true;
      }
      const hex = !here ? -1 : goal ? ZONE.open : ZONE.idle;
      if (hex !== zone) {
        paintZone(hex);
        moved = true;
      }
      if (near) wave(at3, wind);
      if (moved) upload(position);
    },
  };
}

export type PoliceScenery = ReturnType<typeof createPoliceScenery>;
