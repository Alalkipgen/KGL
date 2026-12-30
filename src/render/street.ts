/**
 * Models of the Street Things: motorbikes, tuk-tuks, loaded trucks, cows, vendors under umbrellas, market
 * goods, shop signs, balconies, red-white posts and the Landmark Features. Built from a few boxes and
 * prisms, a couple of hundred triangles each, and merged into the chunk meshes like the plants.
 */
import { Color } from 'three';
import { MAX_BAYS, PROP, SHOP_NAMES, SHOP_SIGN_WIDTHS, SURFACE, surfaceCode } from '../world/format';
import { signUv, SIGN, type SignSlot } from './signs';
import { empty, type Template } from './template';

type Vec = readonly [number, number, number];

// The top bay of the plain surface: the shader adds no wall weathering.
const PLAIN = surfaceCode(SURFACE.plain, MAX_BAYS);
const PAINTED_SIGN = surfaceCode(SURFACE.foliage);

const colour = new Color();
const linear = (hex: number): Vec => {
  colour.setHex(hex);
  return [colour.r, colour.g, colour.b];
};

function push(t: Template, [x, y, z]: Vec, rgb: Vec, n: Vec, code = PLAIN, u = 0, v = 0): number {
  t.positions.push(x, y, z);
  t.colours.push(rgb[0], rgb[1], rgb[2]);
  t.normals!.push(n[0], n[1], n[2]);
  t.codes.push(code);
  t.uvs.push(u, v);
  return t.codes.length - 1;
}

/** A quad a, b, c, d counter-clockwise seen from its front. */
function quad(t: Template, [a, b, c, d]: readonly Vec[], hex: number, n: Vec, both = false) {
  const rgb = linear(hex);
  const [i, j, k, l] = [a, b, c, d].map((p) => push(t, p, rgb, n));
  t.indices.push(i, j, k, i, k, l);
  if (both) {
    const back: Vec = [-n[0], -n[1], -n[2]];
    const [e, f, g, h] = [a, b, c, d].map((p) => push(t, p, rgb, back));
    t.indices.push(e, g, f, e, h, g);
  }
}

interface BoxLook {
  /** Turns the box in its own x-y plane, radians, nose up when positive. */
  tilt?: number;
  /** Turns the box about its x axis, for roof slopes. */
  roll?: number;
  /** Keeps the underside, for things seen from below. */
  under?: boolean;
  /** Leaves out the back (−x), for things flat against a wall. */
  noBack?: boolean;
}

/** A box of sizes (along x, up, along z) centred on `at`. */
function box(t: Template, [cx, cy, cz]: Vec, [w, h, d]: Vec, hex: number, look: BoxLook = {}) {
  const { tilt = 0, roll = 0, under = false, noBack = false } = look;
  const [ct, st, cr, sr] = [Math.cos(tilt), Math.sin(tilt), Math.cos(roll), Math.sin(roll)];
  const turn = ([x, y, z]: Vec): Vec => {
    const [x1, y1] = [x * ct - y * st, x * st + y * ct];
    return [x1, y1 * cr - z * sr, y1 * sr + z * cr];
  };
  const at = (x: number, y: number, z: number): Vec => {
    const [px, py, pz] = turn([(x * w) / 2, (y * h) / 2, (z * d) / 2]);
    return [cx + px, cy + py, cz + pz];
  };
  const faces: [Vec, Vec[]][] = [
    [[0, 1, 0], [at(-1, 1, 1), at(1, 1, 1), at(1, 1, -1), at(-1, 1, -1)]],
    [[1, 0, 0], [at(1, -1, 1), at(1, -1, -1), at(1, 1, -1), at(1, 1, 1)]],
    [[0, 0, 1], [at(-1, -1, 1), at(1, -1, 1), at(1, 1, 1), at(-1, 1, 1)]],
    [[0, 0, -1], [at(1, -1, -1), at(-1, -1, -1), at(-1, 1, -1), at(1, 1, -1)]],
  ];
  if (!noBack) faces.push([[-1, 0, 0], [at(-1, -1, -1), at(-1, -1, 1), at(-1, 1, 1), at(-1, 1, -1)]]);
  if (under) faces.push([[0, -1, 0], [at(-1, -1, -1), at(1, -1, -1), at(1, -1, 1), at(-1, -1, 1)]]);
  for (const [n, corners] of faces) quad(t, corners, hex, turn(n));
}

/** A round prism along `axis`, its ends flat: wheels, tanks and drums. */
function prism(t: Template, [cx, cy, cz]: Vec, axis: 'y' | 'z', radius: number, length: number, sides: number, hex: number) {
  const rgb = linear(hex);
  const half = length / 2;
  const point = (angle: number, end: number): Vec => {
    const [c, s] = [Math.cos(angle) * radius, Math.sin(angle) * radius];
    return axis === 'y' ? [cx + c, cy + end * half, cz - s] : [cx + c, cy + s, cz + end * half];
  };
  const normal = (angle: number): Vec =>
    axis === 'y' ? [Math.cos(angle), 0, -Math.sin(angle)] : [Math.cos(angle), Math.sin(angle), 0];
  const step = (Math.PI * 2) / sides;
  for (let i = 0; i < sides; i++) {
    const [a, b] = [i * step, (i + 1) * step];
    const [p, q, r, s] = [point(a, -1), point(b, -1), point(b, 1), point(a, 1)];
    const [i0, i1, i2, i3] = [push(t, p, rgb, normal(a)), push(t, q, rgb, normal(b)), push(t, r, rgb, normal(b)), push(t, s, rgb, normal(a))];
    t.indices.push(i0, i1, i2, i0, i2, i3);
  }
  for (const end of [1, -1]) {
    // Wheels standing on the ground never show their undersides' caps.
    if (axis === 'y' && end < 0) continue;
    const n: Vec = axis === 'y' ? [0, end, 0] : [0, 0, end];
    const ring = Array.from({ length: sides }, (_, i) => push(t, point(i * step, end), rgb, n));
    for (let i = 1; i + 1 < sides; i++) {
      if (end > 0) t.indices.push(ring[0], ring[i], ring[i + 1]);
      else t.indices.push(ring[0], ring[i + 1], ring[i]);
    }
  }
}

/** A cone from a ring up to an apex, panels alternating between two colours, seen from both sides. */
function cone(t: Template, [cx, cy, cz]: Vec, radius: number, height: number, sides: number, colours: readonly number[]) {
  const step = (Math.PI * 2) / sides;
  for (let i = 0; i < sides; i++) {
    const rgb = linear(colours[i % colours.length]);
    const [a, b] = [i * step, (i + 1) * step];
    const low = (angle: number): Vec => [cx + Math.cos(angle) * radius, cy, cz - Math.sin(angle) * radius];
    const n: Vec = [Math.cos(a + step / 2) * 0.45, 0.9, -Math.sin(a + step / 2) * 0.45];
    const apex: Vec = [cx, cy + height, cz];
    const top = [push(t, low(a), rgb, n), push(t, low(b), rgb, n), push(t, apex, rgb, n)];
    const under: Vec = [-n[0], -0.9, -n[2]];
    const back = [push(t, low(a), rgb, under), push(t, apex, rgb, under), push(t, low(b), rgb, under)];
    t.indices.push(...top, ...back);
  }
}

/** A painted sign facing +x (or −x), its middle at `at`, `width` across. */
function sign(t: Template, [x, y, z]: Vec, width: number, height: number, slot: SignSlot, facing: 1 | -1) {
  const [u0, v0, u1, v1] = signUv(slot);
  // Half linear white: the shader doubles atlas colours.
  const rgb: Vec = [0.5, 0.5, 0.5];
  const n: Vec = [facing, 0, 0];
  const [left, right] = [z + (facing * width) / 2, z - (facing * width) / 2];
  const top = y + height / 2;
  const low = y - height / 2;
  const a = push(t, [x, top, left], rgb, n, PAINTED_SIGN, u0, v0);
  const b = push(t, [x, low, left], rgb, n, PAINTED_SIGN, u0, v1);
  const c = push(t, [x, low, right], rgb, n, PAINTED_SIGN, u1, v1);
  const d = push(t, [x, top, right], rgb, n, PAINTED_SIGN, u1, v0);
  t.indices.push(a, b, c, a, c, d);
}

const PAINTS = [0xb3322b, 0x2b5ca8, 0x2b2b30, 0x2f7f52, 0xd8d6cf, 0xd87b22];
const TYRE = 0x1b1b1d;
const CHROME = 0x9a9ca0;
const BLACK = 0x232327;
const GLASS = 0x2a3b4c;
const WOOD = 0x8a623c;
const CONCRETE = 0xb4b0a6;

function wheel(t: Template, at: Vec, radius: number, width: number, sides = 8) {
  prism(t, at, 'z', radius, width, sides, TYRE);
}

function bike(paint: number): Template {
  const t = solid();
  const body = PAINTS[paint % PAINTS.length];
  wheel(t, [-0.65, 0.3, 0], 0.3, 0.12, 6);
  wheel(t, [0.66, 0.3, 0], 0.3, 0.1, 6);
  box(t, [-0.05, 0.44, 0], [0.66, 0.24, 0.18], BLACK);
  box(t, [0.14, 0.7, 0], [0.46, 0.22, 0.26], body, { tilt: -0.12 });
  box(t, [-0.42, 0.72, 0], [0.82, 0.12, 0.22], BLACK, { tilt: -0.06 });
  box(t, [0.56, 0.66, 0], [0.07, 0.72, 0.18], CHROME, { tilt: 0.38 });
  box(t, [0.45, 0.97, 0], [0.2, 0.2, 0.22], body);
  box(t, [0.38, 1.07, 0], [0.05, 0.05, 0.66], BLACK);
  return t;
}

function tuktuk(paint: number): Template {
  const t = solid();
  const body = [0x2f6b45, 0x2b5ca8, 0xb3322b][paint % 3];
  wheel(t, [1, 0.25, 0], 0.25, 0.12);
  wheel(t, [-0.72, 0.27, -0.6], 0.27, 0.14);
  wheel(t, [-0.72, 0.27, 0.6], 0.27, 0.14);
  box(t, [0, 0.48, 0], [2.15, 0.18, 1.2], BLACK);
  box(t, [1.04, 0.92, 0], [0.34, 0.72, 0.72], body, { tilt: 0.14 });
  box(t, [1.02, 1.5, 0], [0.05, 0.46, 0.9], GLASS, { tilt: 0.1 });
  box(t, [-0.72, 0.82, 0], [0.8, 0.48, 1.28], body);
  box(t, [-0.62, 1.11, 0], [0.5, 0.1, 1.12], BLACK);
  box(t, [-1.1, 1.38, 0], [0.08, 0.66, 1.26], body);
  box(t, [-0.05, 1.82, 0], [2.3, 0.11, 1.36], 0xe1b52c, { under: true });
  for (const z of [-0.6, 0.6]) {
    box(t, [0.92, 1.4, z], [0.06, 0.84, 0.06], BLACK);
    box(t, [-1.08, 1.6, z], [0.06, 0.4, 0.06], BLACK);
  }
  return t;
}

/** A small truck loaded with yellow rice sacks. */
function truck(paint: number): Template {
  const t = solid();
  const cab = [0xb03a2e, 0x2e5e9e, 0xd9d6cc, 0x3f7f55][paint % 4];
  for (const z of [-1.02, 1.02]) for (const x of [2.3, -1.35, -2.4]) wheel(t, [x, 0.46, z], 0.46, 0.3);
  box(t, [0, 0.72, 0], [6, 0.25, 1.5], BLACK);
  box(t, [2.35, 1.62, 0], [1.55, 1.55, 2.3], cab);
  box(t, [3.13, 1.95, 0], [0.05, 0.6, 2.02], GLASS);
  box(t, [3.2, 0.92, 0], [0.14, 0.26, 2.36], CHROME);
  box(t, [-0.85, 1.02, 0], [4.45, 0.16, 2.36], WOOD);
  for (const z of [-1.16, 1.16]) box(t, [-0.85, 1.4, z], [4.45, 0.62, 0.08], cab);
  box(t, [-3.05, 1.4, 0], [0.08, 0.62, 2.36], cab);
  const sacks = [0xd9b44a, 0xc9a13e, 0xe0c062];
  let i = 0;
  for (const x of [-2.55, -1.55, -0.55, 0.45]) {
    for (const z of [-0.55, 0.55]) box(t, [x, 1.5, z], [0.92, 0.55, 1.02], sacks[i++ % 3]);
  }
  for (const x of [-2.05, -1.05, -0.05]) box(t, [x, 2, (x * 7) % 0.3], [0.9, 0.45, 1.5], sacks[i++ % 3]);
  return t;
}

/** A humped village cow. */
function cow(hide: number): Template {
  const t = solid();
  const skin = [0xd9d1c0, 0x8d5c38, 0xbb9668][hide % 3];
  const dark = [0xaea595, 0x6a432a, 0x8f7250][hide % 3];
  box(t, [-0.02, 0.96, 0], [1.3, 0.56, 0.52], skin, { under: true });
  box(t, [0.38, 1.3, 0], [0.38, 0.18, 0.26], dark);
  for (const x of [-0.52, 0.48]) for (const z of [-0.17, 0.17]) box(t, [x, 0.36, z], [0.13, 0.72, 0.13], dark);
  box(t, [0.74, 1.14, 0], [0.42, 0.3, 0.28], skin, { tilt: 0.5 });
  box(t, [1.04, 1.26, 0], [0.4, 0.27, 0.26], skin, { tilt: -0.35 });
  box(t, [1.2, 1.17, 0], [0.14, 0.17, 0.2], BLACK, { tilt: -0.35 });
  for (const z of [-0.15, 0.15]) box(t, [0.94, 1.47, z], [0.06, 0.2, 0.05], 0x5a4a36, { roll: z * 3 });
  box(t, [-0.7, 0.86, 0], [0.06, 0.62, 0.06], dark, { tilt: -0.15 });
  return t;
}

const UMBRELLAS: readonly (readonly number[])[] = [
  [0xc23b2e, 0xe8e2d4],
  [0x2b63b0, 0xe8e2d4],
  [0x2f8a57, 0xd9c23c],
  [0xd97b23],
  [0x8a3d8f, 0xe8e2d4],
  [0xc23b2e, 0x2b63b0],
];
const PRODUCE = [0x4f8a2a, 0xc0392b, 0xe0a526, 0x6b3a70, 0x7aa63a, 0xd9641e];

/** A vendor's table of vegetables and fruit under a big umbrella. */
function stall(variant: number): Template {
  const t = solid();
  box(t, [0, 0.62, 0], [0.9, 0.06, 0.8], WOOD);
  box(t, [0, 0.3, 0], [0.7, 0.6, 0.5], 0x5e4128);
  for (let i = 0; i < 4; i++) {
    const [x, z] = [i < 2 ? -0.22 : 0.22, i % 2 ? 0.2 : -0.2];
    box(t, [x, 0.72, z], [0.36, 0.14, 0.32], PRODUCE[(variant + i) % PRODUCE.length]);
  }
  box(t, [-0.62, 0.18, 0.3], [0.36, 0.36, 0.36], 0x3566a8);
  box(t, [-0.05, 1.35, 0], [0.05, 1.45, 0.05], CHROME);
  cone(t, [-0.05, 1.98, 0], 1.15, 0.42, 8, UMBRELLAS[variant % UMBRELLAS.length]);
  return t;
}

/** Goods on the counter of an open market stall and hanging above it; +x is out from the wall. */
function goods(variant: number): Template {
  const t = solid();
  box(t, [0.24, 0.93, 0], [0.42, 0.06, 1.7], WOOD, { noBack: true });
  for (const [i, z] of [-0.42, 0.42].entries()) {
    box(t, [0.24, 1.06, z], [0.32, 0.2, 0.72], PRODUCE[(variant + i * 2) % PRODUCE.length], { noBack: true });
  }
  const cloth = [0x2f6fa8, 0xc0392b, 0xe0b030, 0x3f8c5a, 0xd9d6cc];
  for (const [i, z] of [-0.38, 0.36].entries()) {
    const [x, low, high] = [0.14, 1.58, 2.14];
    quad(t, [[x, low, z + 0.22], [x, low, z - 0.22], [x, high, z - 0.22], [x, high, z + 0.22]], cloth[(variant + i) % 5], [1, 0, 0]);
  }
  return t;
}

/** A red-white concrete post by the water. */
function post(): Template {
  const t = solid();
  box(t, [0, 0.42, 0], [0.17, 0.9, 0.17], 0xe6e2d8);
  for (const y of [0.34, 0.72]) box(t, [0, y, 0], [0.19, 0.17, 0.19], 0xb3322b, { under: true });
  return t;
}

/** The green water tower by the market: a tank and a little cabin on four braced legs. */
function tower(): Template {
  const t = solid();
  const green = 0x4f8a66;
  for (const x of [-1.1, 1.1]) for (const z of [-1.1, 1.1]) box(t, [x, 3.9, z], [0.2, 7.8, 0.2], 0x3f6f52);
  for (const y of [2.4, 5.2]) {
    for (const s of [-1.1, 1.1]) {
      box(t, [0, y, s], [2.2, 0.1, 0.1], 0x3f6f52, { under: true });
      box(t, [s, y, 0], [0.1, 0.1, 2.2], 0x3f6f52, { under: true });
      box(t, [0, y + 1.3, s], [3.3, 0.07, 0.07], 0x3f6f52, { tilt: 0.86 });
    }
  }
  box(t, [0, 7.85, 0], [3, 0.18, 3], CONCRETE, { under: true });
  prism(t, [0, 9.1, 0], 'y', 1.35, 2.3, 12, green);
  cone(t, [0, 10.25, 0], 1.45, 0.5, 12, [0x3f6f52]);
  box(t, [0, 11.05, 0], [1.1, 0.8, 1.1], 0xd9d8d0);
  cone(t, [0, 11.45, 0], 0.95, 0.55, 4, [0x8a3b2a]);
  for (const s of [-1.45, 1.45]) {
    box(t, [0, 8.6, s], [2.9, 0.06, 0.06], CHROME, { under: true });
    box(t, [s, 8.6, 0], [0.06, 0.06, 2.9], CHROME, { under: true });
  }
  return t;
}

/** The market's gate over a lane: a grey and a dark red pillar, a yellow peaked top and the name board. */
function gate(width: number): Template {
  const t = solid();
  const half = width / 2;
  const yellow = 0xe0ad1f;
  box(t, [0, 2.15, -half], [0.6, 4.5, 0.6], 0x9b9a96);
  box(t, [0, 2.15, half], [0.6, 4.5, 0.6], 0x74302a);
  for (const z of [-half, half]) box(t, [0, 4.5, z], [0.75, 0.22, 0.75], yellow, { under: true });
  box(t, [0, 3.2, 0], [0.16, 0.14, width], yellow, { under: true });
  box(t, [0, 4.35, 0], [0.16, 0.14, width], yellow, { under: true });
  box(t, [0, 3.77, 0], [0.08, 1.02, width - 0.55], 0x2f6b47, { under: true });
  sign(t, [0.05, 3.77, 0], width - 0.8, 0.85, SIGN.gate, 1);
  sign(t, [-0.05, 3.77, 0], width - 0.8, 0.85, SIGN.gate, -1);
  const rise = 0.9;
  const slope = Math.atan2(rise, half);
  const length = Math.hypot(half, rise) + 0.35;
  for (const side of [-1, 1]) {
    box(t, [0, 4.65 + rise / 2, (side * half) / 2], [0.5, 0.14, length], yellow, { roll: side * slope, under: true });
  }
  for (let i = 1; i < 6; i++) {
    const z = -half + (i * width) / 6;
    const tall = rise * (1 - Math.abs(z) / half);
    box(t, [0, 4.5 + tall / 2, z], [0.06, tall + 0.2, 0.06], yellow);
  }
  box(t, [0, 4.65 + rise + 0.2, 0], [0.18, 0.42, 0.18], 0xf0c64a);
  return t;
}

/** The town's welcome sign: a gold oval around a green board, behind a white railing. */
function welcome(): Template {
  const t = solid();
  const gold = 0xcfa42a;
  for (const z of [-2.2, 2.2]) box(t, [0, 1.6, z], [0.28, 3.2, 0.28], 0xe4ded0);
  box(t, [0, 3, 0], [0.14, 1.5, 4.6], 0x1f6b45, { under: true });
  const sides = 20;
  for (let i = 0; i < sides; i++) {
    const angle = ((i + 0.5) / sides) * Math.PI * 2;
    const [y, z] = [3 + Math.sin(angle) * 1.02, Math.cos(angle) * 2.55];
    const lean = Math.atan2(Math.cos(angle) * 1.02, -Math.sin(angle) * 2.55);
    const length = (Math.PI * 2 * Math.hypot(2.55 * Math.sin(angle), 1.02 * Math.cos(angle))) / sides + 0.04;
    box(t, [0.02, y, z], [0.2, 0.14, length], gold, { roll: -lean, under: true });
  }
  sign(t, [0.09, 3, 0], 3.9, 0.8, SIGN.welcome, 1);
  sign(t, [-0.09, 3, 0], 3.9, 0.8, SIGN.welcome, -1);
  const white = 0xeeece4;
  for (let z = -2.6; z <= 2.61; z += 0.52) box(t, [0.75, 0.42, z], [0.08, 0.84, 0.08], white);
  for (const y of [0.45, 0.86]) box(t, [0.75, y, 0], [0.07, 0.07, 5.3], white, { under: true });
  return t;
}

/** A painted name over a shop front, its middle `y` up; the variant is name × 4 plus the width's place. */
const shopSign =
  (y: number) =>
  (variant: number): Template => {
    const t = solid();
    const name = (variant >> 2) % SHOP_NAMES;
    sign(t, [0.04, y, 0], SHOP_SIGN_WIDTHS[variant & 3], 0.56, SIGN.shops[name], 1);
    return t;
  };

/** A first-floor balcony over a shop front, some with washing hung out; the variant is width × 4. */
function balcony(variant: number): Template {
  const t = solid();
  const width = Math.max(1.2, variant / 4);
  const half = width / 2;
  const rail = [0x2f5f48, 0x2c4f7c, 0xd9d6cc, 0x6e2f28][variant % 4];
  box(t, [0.4, 3.02, 0], [0.8, 0.14, width], CONCRETE, { noBack: true, under: true });
  // A low solid front, open above, under a top rail.
  quad(t, [[0.77, 3.09, half], [0.77, 3.09, -half], [0.77, 3.55, -half], [0.77, 3.55, half]], rail, [1, 0, 0], true);
  box(t, [0.76, 3.98, 0], [0.07, 0.08, width], rail);
  for (const z of [-half + 0.04, 0, half - 0.04]) box(t, [0.76, 3.76, z], [0.06, 0.44, 0.06], rail);
  if (variant % 3 === 0) {
    const cloth = [0xc0392b, 0x2f6fa8, 0xd9b23c];
    for (let i = 0; i < 3; i++) {
      const z = -half + (width * (i + 0.6)) / 3.4;
      quad(t, [[0.8, 3.45, z + 0.28], [0.8, 3.45, z - 0.04], [0.8, 3.98, z - 0.04], [0.8, 3.98, z + 0.28]], cloth[i], [1, 0, 0], true);
    }
  }
  return t;
}

const solid = (): Template => ({ ...empty(), normals: [] });

const MODELS: Partial<Record<number, (variant: number) => Template>> = {
  [PROP.bike]: bike,
  [PROP.tuktuk]: tuktuk,
  [PROP.truck]: truck,
  [PROP.cow]: cow,
  [PROP.stall]: stall,
  [PROP.post]: post,
  [PROP.tower]: tower,
  [PROP.gate]: (variant) => gate(variant / 4 || 6),
  [PROP.welcome]: welcome,
  [PROP.shopSign]: shopSign(2.62),
  [PROP.shopSignHigh]: shopSign(2.98),
  [PROP.balcony]: balcony,
  [PROP.goods]: goods,
};

/** The models, built the first time each kind and variant is met. */
export function streetModels() {
  const made = new Map<number, Template>();
  return (kind: number, variant: number): Template => {
    const key = kind * 256 + variant;
    let template = made.get(key);
    if (!template) {
      template = MODELS[kind]!(variant);
      made.set(key, template);
    }
    return template;
  };
}
