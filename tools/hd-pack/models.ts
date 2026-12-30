/**
 * The HD Pack's weapons, street things and trees, composed from the pinned CC0 models: every part turned,
 * sized and painted to the game's needs, simplified to a phone's budget and written as glTF without textures
 * but for the foliage atlas. Vehicles and stalls face +x, weapons point −z, all in metres.
 */
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';
import { sub, thin, unit, type Vec } from './mesh.ts';
import { gloss, linear, read, Soup, TINT, type Corner, type Rgba } from './soup.ts';
import { model, OUT, type ModelName } from './sources.ts';

export const MODEL_CREDITS: [string, ModelName[]][] = [
  ['models/weapons.glb, models/bot-rifle.glb', ['knife', 'pistol', 'magnum', 'smg', 'shotgun', 'm4', 'ak', 'type81', 'lmg', 'sniper', 'rpg']],
  ['models/street.glb', ['pickup', 'car', 'motorcycle', 'stand', 'drum', 'sandbags', 'crate']],
  ['models/trees.glb, textures/foliage.webp', ['tree', 'shade', 'palm', 'banana', 'bamboo']],
];

/** Same numbers every build, so the pack is reproducible. */
const random = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

function write(file: string, soups: Record<string, Soup>, textured = false) {
  const doc = new Document();
  doc.createBuffer();
  const scene = doc.createScene();
  doc.getRoot().setDefaultScene(scene);
  const material = doc.createMaterial('hd').setRoughnessFactor(0.6).setMetallicFactor(0);
  for (const [name, soup] of Object.entries(soups)) soup.write(doc, name, material, textured);
  console.log(`${file}: ${Object.entries(soups).map(([name, soup]) => `${name} ${soup.triangles()}`).join(', ')} triangles`);
  return new NodeIO().write(join(OUT, file), doc);
}

const rgba = (hex: number, shine: number) => gloss(linear(hex), shine);

// Weapons.

const GLOSS: Record<string, number> = {
  Metal: 0.72, DarkMetal: 0.66, LightMetal: 0.82, Grey: 0.6, LightGrey: 0.92, Black: 0.42, Wood: 0.36,
  DarkWood: 0.34, Glass: 0.98, Main: 0.55, MainDark: 0.45, MainLight: 0.68, Green: 0.34, Red: 0.3,
  DarkGrey: 0.5, Yellow: 0.82,
};
const FORWARD = ([x, y, z]: Vec): Vec => [z, y, -x];

interface Gun {
  source: ModelName;
  /** Where the right hand holds the source, in its units. */
  grip: Vec;
  /** Metres along the barrel. */
  length: number;
  /** Turns the source so the barrel points −z. */
  turn?: (v: Vec) => Vec;
  recolour?: Record<string, number>;
}
/** By the game's Weapon names, spaces written as `_`. */
const GUNS: Record<string, Gun> = {
  Knife: { source: 'knife', grip: [0, 0, 0], length: 0.3, turn: ([x, y, z]) => [-z, x, -y] },
  Pistol: { source: 'pistol', grip: [-0.05, -0.05, 0], length: 0.22 },
  Magnum: { source: 'magnum', grip: [-0.03, 0, 0], length: 0.3, recolour: { Metal: 0x6b6d70, LightMetal: 0x9a9ca0 } },
  SMG: { source: 'smg', grip: [-0.1, -0.05, 0], length: 0.6 },
  Shotgun: { source: 'shotgun', grip: [0.15, -0.05, 0], length: 1, recolour: { Wood: 0x6e4526 } },
  M4: { source: 'm4', grip: [-0.05, 0.1, 0], length: 0.84 },
  MK416: { source: 'm4', grip: [-0.05, 0.1, 0], length: 0.86, recolour: { Main: 0x8a7556, MainLight: 0x9c8666 } },
  AK: { source: 'ak', grip: [0.05, 0.1, 0], length: 0.88, recolour: { Wood: 0x80502c, DarkWood: 0x6a3e22 } },
  Type_81: { source: 'type81', grip: [0.05, 0.1, 0], length: 0.9, recolour: { Wood: 0x5a3320, DarkWood: 0x452718 } },
  G3: { source: 'ak', grip: [0.05, 0.1, 0], length: 1, recolour: { Wood: 0x4d5336, DarkWood: 0x3c412a } },
  LMG: { source: 'lmg', grip: [0, 0, 0], length: 1 },
  Sniper: { source: 'sniper', grip: [0, -0.1, 0], length: 1.15 },
  RPG: {
    source: 'rpg',
    grip: [0, 0, 0],
    length: 0.95,
    turn: ([x, y, z]) => [-z, y, x],
    recolour: { Red: 0x55603a, DarkGrey: 0x353b26, Grey: 0x5f6455 },
  },
};

async function gun({ source, grip, length, turn = FORWARD, recolour }: Gun): Promise<Soup> {
  const soup = await read(await model(source), ({ material, rgb }) =>
    gloss(recolour?.[material] !== undefined ? linear(recolour[material]) : rgb, GLOSS[material] ?? 0.5),
  );
  soup.move([-grip[0], -grip[1], -grip[2]]).turn(turn);
  const scale = length / soup.bounds().size[2];
  return soup.scale([scale, scale, scale]).creased(0.75);
}

async function weapons() {
  const soups: Record<string, Soup> = {};
  for (const [name, spec] of Object.entries(GUNS)) soups[name] = await gun(spec);
  await write('models/weapons.glb', soups);
  // The Bots' rifle: a lighter AK, with no part taking a Bot's colour.
  const bot = await gun(GUNS.AK);
  bot.colours = bot.colours.map(([r, g, b]): Rgba => [r, g, b, 0]);
  const doc = new Document();
  doc.createBuffer();
  doc.createScene();
  bot.write(doc, 'rifle', doc.createMaterial('hd'));
  const mesh = doc.getRoot().listMeshes()[0];
  const [full] = mesh.listPrimitives();
  mesh.removePrimitive(full).addPrimitive(await thin(doc, full, 350));
  for (const accessor of doc.getRoot().listAccessors()) if (accessor.listParents().length <= 1) accessor.dispose();
  full.dispose();
  await new NodeIO().write(join(OUT, 'models/bot-rifle.glb'), doc);
}

// Street things.

function box(colour: Rgba, [sx, sy, sz]: Vec, [cx, cy, cz]: Vec): Soup {
  const soup = new Soup();
  const faces: [Vec, Vec, Vec][] = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
    [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
    [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  for (const [n, u, v] of faces) {
    const [a, b, c, d] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) =>
      soup.vertex([0, 1, 2].map((k) => [cx, cy, cz][k] + ((n[k] + s * u[k] + t * v[k]) * [sx, sy, sz][k]) / 2) as Vec, n, colour),
    );
    soup.indices.push(a, b, c, a, c, d);
  }
  return soup;
}

/** A lumpy half ball of vegetables or fruit. */
function heap(colour: Rgba, radius: number, height: number, [x, y, z]: Vec, seed: number): Soup {
  const soup = new Soup();
  const next = random(seed);
  const [rings, sides] = [3, 7];
  const ring = Array.from({ length: rings }, (_, r) =>
    Array.from({ length: sides }, (_, s) => {
      const phi = (r / rings) * (Math.PI / 2);
      const theta = (s / sides) * Math.PI * 2 + r * 0.4;
      const lump = 0.85 + 0.3 * next();
      const out = Math.cos(phi) * radius * lump;
      return soup.vertex([x + Math.cos(theta) * out, y + Math.sin(phi) * height * lump, z - Math.sin(theta) * out], [0, 1, 0], colour);
    }),
  );
  const top = soup.vertex([x, y + height, z], [0, 1, 0], colour);
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sides; s++) {
      const [a, b] = [ring[r][s], ring[r][(s + 1) % sides]];
      if (r + 1 === rings) soup.indices.push(a, b, top);
      else soup.indices.push(a, b, ring[r + 1][(s + 1) % sides], a, ring[r + 1][(s + 1) % sides], ring[r + 1][s]);
    }
  }
  return soup.creased(0.3);
}

/** A hanging cloth facing +x, seen from both sides. */
function cloth(colour: Rgba, x: number, z: number): Soup {
  const soup = new Soup();
  for (const way of [1, -1]) {
    const [a, b, c, d] = ([[x, 1.58, z + 0.22], [x, 1.58, z - 0.22], [x, 2.14, z - 0.22], [x, 2.14, z + 0.22]] as Vec[]).map((p) =>
      soup.vertex(p, [way, 0, 0], colour),
    );
    if (way > 0) soup.indices.push(a, b, c, a, c, d);
    else soup.indices.push(a, c, b, a, d, c);
  }
  return soup;
}

const CHROME = 0x9a9ca0;
const PRODUCE = [0x4f8a2a, 0xc0392b, 0xe0a526, 0x7aa63a, 0x6b3a70, 0xd9641e];

const PICKUP = ({ material, node, rgb, position }: Corner): Rgba => {
  if (material === 'Headlights') return rgba(0xf3d58a, 0.99);
  if (material === 'BrakeLight') return rgba(0xa81c12, 0.9);
  const [r, , b] = rgb;
  if (b > r * 2) return TINT;
  if (r > 0.3) return rgba(0xb8b8b4, 0.7);
  if (r > 0.15) return gloss(rgb, 0.85);
  if (r < 0.02) return gloss(rgb, 0.12);
  return node === 'Pickup' && position[1] > 1.32 ? rgba(0x172430, 0.98) : gloss(rgb, 0.25);
};

const CAR: Record<string, Rgba> = {
  LightBlue: TINT,
  Windows: rgba(0x141c24, 0.98),
  Black: rgba(0x161616, 0.12),
  Grey: rgba(CHROME, 0.85),
  Headlights: rgba(0xf3d58a, 0.99),
  'Material.007': rgba(0x8a8c90, 0.7),
  TailLights: rgba(0xb02018, 0.9),
};

/** Spokes and forks near the axles are chrome, the rest of the light paint the motorcycle's colour. */
const MOTORCYCLE = ({ material, position: [x, y, z] }: Corner): Rgba => {
  if (material === 'Yellow') return rgba(0xf8c868, 0.99);
  if (material === 'DarkPurple') return rgba(0x1d1d20, 0.3);
  const spoke = Math.abs(x) < 0.06 && [-0.3, 0.4].some((axle) => Math.hypot(y - 0.145, z - axle) < 0.12);
  return spoke ? rgba(CHROME, 0.85) : TINT;
};

const STAND: Record<string, Rgba> = {
  RoofTiles_Red: TINT,
  Beige: rgba(0xe8e0cc, 0.15),
  Wood: rgba(0x7a5232, 0.2),
  Wood_Side: rgba(0x8f6c46, 0.2),
};

async function street() {
  const part = async (name: ModelName, paint: (corner: Corner) => Rgba, triangles: number) =>
    (await read(await model(name), paint)).simplify(triangles);
  const plain = (hex: number, shine: number) => () => rgba(hex, shine);

  // A pickup of the old trucks' size, loaded with rice sacks behind the cab.
  const pickup = await read(await model('pickup'), PICKUP);
  const rice = (await part('sandbags', plain(0xc9a13e, 0), 450)).turn(FORWARD).fit([0.78, 0.66, 1.55]);
  for (const x of [-0.42, 0.42]) pickup.add(new Soup().add(rice).move([x, 0.72, -1.31]));
  pickup.turn(([x, y, z]) => [z, y, -x]).grounded();
  const { size } = pickup.bounds();
  const truck = pickup.scale([6 / size[0], 1.135, 2.35 / size[2]]).creased(0.7);

  const car = (await read(await model('car'), ({ material }) => CAR[material] ?? rgba(CHROME, 0.6))).turn(([x, y, z]) => [z, y, -x]);
  const motorcycle = (await read(await model('motorcycle'), MOTORCYCLE)).turn(([x, y, z]) => [-z, y, x]);

  // The stand stretched: its counter at waist height, its awning over a person's head.
  const stand = (await read(await model('stand'), ({ material }) => STAND[material] ?? rgba(0x7a5232, 0.2))).grounded();
  stand.positions = stand.positions.map(([x, y, z]) => [x * 1.26, y < 0.26 ? y * 2.9 : 0.754 + (y - 0.26) * 1.62, z * 1.26]);
  const stall = await stand.simplify(800);
  const crate = (await part('crate', plain(0x8a6a44, 0.15), 120)).fit([0.34, 0.34, 0.34]);
  const drum = (await part('drum', ({ rgb }) => gloss(rgb, rgb[2] > rgb[0] ? 0.55 : 0.2), 250)).fit([0.38, 0.55, 0.38]);
  const sacks = (await part('sandbags', plain(0xa89a72, 0), 350)).turn(FORWARD).fit([0.34, 0.3, 0.62]);
  const slots: Vec[] = [[-0.26, 0.78, 0.32], [-0.26, 0.78, -0.32], [0.26, 0.78, 0.32], [0.26, 0.78, -0.32]];
  slots.forEach((at, i) => stall.add(heap(rgba(PRODUCE[(i * 5) % PRODUCE.length], 0.25), 0.22, 0.17, at, i + 7)));
  for (const z of [-0.36, 0.3]) stall.add(new Soup().add(crate).move([0, 0, z]));
  stall.add(new Soup().add(drum).move([-0.62, 0, 0.3]), new Soup().add(sacks).move([0.46, 0, -0.45]));

  // Goods at an open shop front: crates under a plank counter, produce on it and cloth above.
  const big = (await part('crate', plain(0x9a7650, 0.15), 150)).fit([0.42, 0.9, 0.72]);
  const goods = box(rgba(0x8a623c, 0.2), [0.46, 0.06, 1.7], [0.24, 0.93, 0]);
  for (const z of [-0.45, 0.45]) goods.add(new Soup().add(big).move([0.24, 0, z]));
  [-0.6, -0.2, 0.2, 0.6].forEach((z, i) => goods.add(heap(rgba(PRODUCE[(i * 5 + 1) % PRODUCE.length], 0.25), 0.17, 0.15, [0.24, 0.96, z], i + 3)));
  goods.add(cloth(TINT, 0.14, -0.38), cloth(rgba(0xd9d6cc, 0), 0.14, 0.36));

  // Plain blocks for the far ones, which are too small on screen to show more.
  const goodsFar = box(rgba(0x8a623c, 0.2), [0.46, 0.06, 1.7], [0.24, 0.93, 0]);
  for (const z of [-0.45, 0.45]) goodsFar.add(box(rgba(0x9a7650, 0.15), [0.42, 0.9, 0.72], [0.24, 0.45, z]));
  [-0.6, -0.2, 0.2, 0.6].forEach((z, i) =>
    goodsFar.add(box(rgba(PRODUCE[(i * 5 + 1) % PRODUCE.length], 0.25), [0.28, 0.12, 0.3], [0.24, 1.02, z])),
  );
  goodsFar.add(cloth(TINT, 0.14, -0.38), cloth(rgba(0xd9d6cc, 0), 0.14, 0.36));
  const stallFar = await stand.simplify(220);
  slots.forEach((at, i) =>
    stallFar.add(box(rgba(PRODUCE[(i * 5) % PRODUCE.length], 0.25), [0.4, 0.14, 0.4], [at[0], at[1] + 0.07, at[2]])),
  );
  for (const z of [-0.36, 0.3]) stallFar.add(box(rgba(0x8a6a44, 0.15), [0.34, 0.34, 0.34], [0, 0.17, z]));

  // A wall of sandbags, for the Weapon that drops one.
  const layer = (await part('sandbags', plain(0x9b8f70, 0), 500)).fit([2.8, 1, 0.45]);
  const wall = new Soup().add(layer).add(new Soup().add(layer).turn(([x, y, z]) => [-x, y, -z]).move([0, 0.95, 0]));

  await write('models/street.glb', {
    truck,
    car: car.fit([2.6, 1.35, 1.4]),
    motorcycle: motorcycle.fit([1.8, 0.95, 0.45]),
    stall: stall.creased(0.7),
    stall_far: stallFar.creased(0.7),
    goods,
    goods_far: goodsFar,
    wall,
  });
}

// Trees.

/** Texture points: the leaf half of the atlas as they are, bark tiled from u = 10, plain paint at u = 20. */
const BARK_U = 10;
const PLAIN_U = 20;

/** Each leaf card of a model on its own. */
function cards(leaves: Soup): number[][] {
  const root = leaves.positions.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (let k = 0; k < leaves.indices.length; k += 3) {
    const a = find(leaves.indices[k]);
    for (const v of leaves.indices.slice(k + 1, k + 3)) root[find(v)] = a;
  }
  const found = new Map<number, number[]>();
  for (let k = 0; k < leaves.indices.length; k += 3) {
    const card = find(leaves.indices[k]);
    const list = found.get(card) ?? [];
    found.set(card, list);
    list.push(...leaves.indices.slice(k, k + 3));
  }
  return [...found.values()];
}

/**
 * `count` of the leaf cards, grown so the crown stays as full, lit as one rounded crown: darker inside and
 * below, between the two greens.
 */
function crown(leaves: Soup, all: number[][], count: number, [dark, light]: [number, number], seed: number): Soup {
  const next = random(seed);
  const kept = count >= all.length ? all : [...all].map((card) => ({ card, key: next() })).sort((a, b) => a.key - b.key).slice(0, count).map(({ card }) => card);
  const grow = Math.min(1.9, Math.sqrt(all.length / kept.length));
  const middle = (card: number[]) =>
    [0, 1, 2].map((c) => card.reduce((sum, v) => sum + leaves.positions[v][c], 0) / card.length) as Vec;
  const centres = kept.map(middle);
  const heart = [0, 1, 2].map((c) => centres.reduce((sum, p) => sum + p[c], 0) / centres.length) as Vec;
  const radius = Math.max(...centres.map((p) => Math.hypot(...sub(p, heart))));
  const low = Math.min(...centres.map((p) => p[1]));
  const high = Math.max(...centres.map((p) => p[1]));
  const [from, to] = [linear(dark), linear(light)];
  const out = new Soup();
  kept.forEach((card, n) => {
    const centre = centres[n];
    const mix = next();
    const depth = 0.55 + 0.55 * Math.min(1, Math.hypot(...sub(centre, heart)) / radius);
    const lift = 0.8 + 0.3 * ((centre[1] - low) / (high - low || 1));
    const colour = [0, 1, 2].map((c) => (from[c] + (to[c] - from[c]) * mix) * depth * lift);
    const used = new Map<number, number>();
    for (const v of card) {
      let u = used.get(v);
      if (u === undefined) {
        const p = leaves.positions[v].map((value, c) => centre[c] + (value - centre[c]) * grow) as Vec;
        const normal = unit([p[0] - heart[0], p[1] - heart[1] + radius * 0.6, p[2] - heart[2]]);
        used.set(v, (u = out.vertex(p, normal, [colour[0], colour[1], colour[2], 1], leaves.uvs[v])));
      }
      out.indices.push(u);
    }
  });
  return out;
}

/** Puts the foot of the trunk at the origin and stretches the whole tree to `height` by `spread` metres. */
function plant(parts: Soup[], height: number, spread: number) {
  const all = new Soup().add(...parts);
  const { min, size } = all.bounds();
  const foot = parts[0].positions.filter((p) => p[1] < min[1] + size[1] * 0.06);
  const x = foot.reduce((sum, p) => sum + p[0], 0) / foot.length;
  const z = foot.reduce((sum, p) => sum + p[2], 0) / foot.length;
  for (const soup of parts) soup.move([-x, -min[1], -z]).scale([spread / size[0], height / size[1], spread / size[2]]);
}

interface Detail {
  trunk: number;
  cards: number;
}

/** A trunk of textured bark under a crown of leaf cards. */
async function broadleaf(name: 'tree' | 'shade', height: number, spread: number, near: Detail, far: Detail, greens: [number, number]) {
  const path = await model(name);
  const bark = await read(path, ({ material }) => (material.includes('Bark') ? [1, 1, 1, 1] : null));
  bark.uvs = bark.uvs.map(([u, v]) => [u + BARK_U, v]);
  const leaves = await read(path, ({ material }) => (material.includes('Leaves') ? [1, 1, 1, 1] : null));
  plant([bark, leaves], height, spread);
  const all = cards(leaves);
  const make = async ({ trunk, cards: count }: Detail) =>
    (await bark.simplify(trunk)).creased(0.2).add(crown(leaves, all, count, greens, 11));
  return { [name]: await make(near), [`${name}_far`]: await make(far) };
}

/** A plant in plain paint, its colours from the source's palette. */
async function frond(name: 'palm' | 'banana' | 'bamboo', height: number, spread: number, near: number, far: number) {
  const soup = await read(await model(name), ({ rgb }) => {
    const leaf = rgb[1] > rgb[0] * 1.1;
    return [rgb[0] * (leaf ? 0.55 : 0.8), rgb[1] * (leaf ? 0.62 : 0.8), rgb[2] * 0.7, 1];
  });
  soup.uvs = soup.uvs.map(() => [PLAIN_U, 0]);
  plant([soup], height, spread);
  const make = async (triangles: number) => (await soup.simplify(triangles)).creased(0.5);
  return { [name]: await make(near), [`${name}_far`]: await make(far) };
}

/** Leaf cards among the bamboo's bare canes. */
function canopy(count: number, size: number, seed: number): Soup {
  const next = random(seed);
  const leaves = new Soup();
  for (let i = 0; i < count; i++) {
    const [angle, out, y] = [next() * Math.PI * 2, 0.2 + next() * 0.95, 2.4 + next() * 2.5];
    const centre: Vec = [Math.cos(angle) * out, y, Math.sin(angle) * out];
    const yaw = angle + (next() - 0.5);
    const tilt = 0.4 + next() * 0.8;
    const side: Vec = [-Math.sin(yaw) * size, 0, Math.cos(yaw) * size];
    const up: Vec = [Math.cos(yaw) * Math.cos(tilt) * size, Math.sin(tilt) * size, Math.sin(yaw) * Math.cos(tilt) * size];
    const [a, b, c, d] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) =>
      leaves.vertex(centre.map((v, k) => v + (side[k] * s + up[k] * t) / 2) as Vec, [0, 1, 0], [1, 1, 1, 1], [(s + 1) / 2, (1 - t) / 2]),
    );
    leaves.indices.push(a, b, c, a, c, d);
  }
  return leaves;
}

async function trees() {
  const bamboo = await frond('bamboo', 4.6, 1.7, 1_100, 280);
  for (const [name, count, size] of [['bamboo', 90, 0.62], ['bamboo_far', 30, 1]] as const) {
    const leaves = canopy(count, size, 5);
    bamboo[name].add(crown(leaves, cards(leaves), count, [0x6d9a2a, 0x9dbb3c], 9));
  }
  await write(
    'models/trees.glb',
    {
      ...(await broadleaf('tree', 6.2, 4.8, { trunk: 800, cards: 700 }, { trunk: 150, cards: 140 }, [0x4a7d1c, 0x83ad2f])),
      ...(await broadleaf('shade', 7.2, 6.4, { trunk: 900, cards: 960 }, { trunk: 180, cards: 180 }, [0x3d6a1c, 0x6f9a2c])),
      ...(await frond('palm', 6.6, 3.9, 1_400, 420)),
      ...(await frond('banana', 2.4, 2.6, 1_200, 350)),
      ...bamboo,
    },
    true,
  );
}

/** Leaf cards on the left, as white as the leaves' own shading so vertex colours paint them; bark on the right. */
async function foliage() {
  const doc = await new NodeIO().read(await model('tree'));
  const image = async (name: string) => {
    const texture = doc.getRoot().listMaterials().find((m) => m.getName().includes(name))!.getBaseColorTexture()!;
    return sharp(Buffer.from(texture.getImage()!)).resize(512, 512).ensureAlpha().raw().toBuffer();
  };
  const [leaf, bark] = [await image('Leaves'), await image('Bark')];
  const luma = (i: number) => leaf[i] * 0.3 + leaf[i + 1] * 0.6 + leaf[i + 2] * 0.1;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < leaf.length; i += 4) {
    if (leaf[i + 3] < 200) continue;
    sum += luma(i);
    count++;
  }
  const mean = sum / count;
  const atlas = Buffer.alloc(1024 * 512 * 4);
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const i = (y * 512 + x) * 4;
      const value = leaf[i + 3] < 8 ? 228 : Math.min(255, Math.round((luma(i) / mean) * 228));
      atlas.set([value, value, value, leaf[i + 3]], (y * 1024 + x) * 4);
      // The source bark is orange; real trunks here are duller and browner.
      const grey = bark[i] * 0.3 + bark[i + 1] * 0.6 + bark[i + 2] * 0.1;
      const dull = (c: number) => Math.round((grey + (c - grey) * 0.45) * 0.78);
      atlas.set([dull(bark[i]), dull(bark[i + 1]), dull(bark[i + 2]), 255], (y * 1024 + x + 512) * 4);
    }
  }
  // Lossless, so the leaves' cut-out edges stay exact.
  await sharp(atlas, { raw: { width: 1024, height: 512, channels: 4 } })
    .webp({ lossless: true, effort: 6, exact: true })
    .toFile(join(OUT, 'textures', 'foliage.webp'));
}

export async function composedModels() {
  await weapons();
  await street();
  await trees();
  await foliage();
}

