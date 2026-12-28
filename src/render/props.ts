/**
 * Plants and utility poles from the Render Pack's points, built from a few low-poly templates and merged
 * into the chunk meshes while the city loads, so they cost no extra draw calls.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  Points,
  type InterleavedBufferAttribute,
  type Material,
  type Object3D,
} from 'three';
import { PROP, SURFACE, surfaceCode } from '../world/format';

type Vec = [number, number, number];
type Attribute = BufferAttribute | InterleavedBufferAttribute;

/** One prop at scale 1, its trunk or post at the origin; +x is the way a pole's wires run. */
interface Template {
  positions: number[];
  /** Linear r, g, b from 0 to 1. */
  colours: number[];
  /** Foliage is lit by the shader; trunks keep their baked colour. */
  codes: number[];
  indices: number[];
}

const FOLIAGE = surfaceCode(SURFACE.foliage);
const WOOD = surfaceCode(SURFACE.plain);

const empty = (): Template => ({ positions: [], colours: [], codes: [], indices: [] });

function vertex(t: Template, [x, y, z]: Vec, colour: Color, shade = 1, code = FOLIAGE): number {
  t.positions.push(x, y, z);
  t.colours.push(colour.r * shade, colour.g * shade, colour.b * shade);
  t.codes.push(code);
  return t.codes.length - 1;
}

/** Both sides, for leaves. */
function leafTriangle(t: Template, a: number, b: number, c: number) {
  t.indices.push(a, b, c, a, c, b);
}

/** A tapered round stem from (0, 0, 0) to the top. */
function trunk(t: Template, top: Vec, bottom: number, tip: number, sides: number, colour: Color) {
  const ring = (at: Vec, radius: number, shade: number) =>
    Array.from({ length: sides }, (_, i) => {
      const angle = (i * Math.PI * 2) / sides;
      const point: Vec = [at[0] + radius * Math.cos(angle), at[1], at[2] - radius * Math.sin(angle)];
      // Fake roundness: darker on the far side from the sun.
      return vertex(t, point, colour, shade * (0.85 + 0.15 * Math.cos(angle + Math.PI / 4)), WOOD);
    });
  const low = ring([0, -0.2, 0], bottom, 0.65);
  const high = ring(top, tip, 1);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    t.indices.push(low[i], low[j], high[j], low[i], high[j], high[i]);
  }
}

const GOLDEN = (1 + Math.sqrt(5)) / 2;
const ICOSA: Vec[] = [
  [-1, GOLDEN, 0],
  [1, GOLDEN, 0],
  [-1, -GOLDEN, 0],
  [1, -GOLDEN, 0],
  [0, -1, GOLDEN],
  [0, 1, GOLDEN],
  [0, -1, -GOLDEN],
  [0, 1, -GOLDEN],
  [GOLDEN, 0, -1],
  [GOLDEN, 0, 1],
  [-GOLDEN, 0, -1],
  [-GOLDEN, 0, 1],
];
// prettier-ignore
const FACES = [
  0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
  3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
];

/** Two points and a ring of five: ten faces, for the smaller clumps. */
const SPINDLE: Vec[] = [
  [0, 1.2, 0],
  [0, -1, 0],
  ...Array.from({ length: 5 }, (_, i): Vec => {
    const angle = (i * Math.PI * 2) / 5;
    return [1.2 * Math.cos(angle), i % 2 ? 0.25 : -0.2, 1.2 * Math.sin(angle)];
  }),
];
const SPINDLE_FACES = [2, 3, 4, 5, 6].flatMap((a) => {
  const b = a === 6 ? 2 : a + 1;
  return [0, b, a, 1, a, b];
});
const ICOSA_UNIT = ICOSA.map(([x, y, z]): Vec => {
  const length = Math.hypot(1, GOLDEN);
  return [x / length, y / length, z / length];
});

/** A lumpy ball of leaves, darker underneath; `round` ones have twice the faces. */
function blob(t: Template, [cx, cy, cz]: Vec, [rx, ry, rz]: Vec, colour: Color, seed: number, round = false) {
  const base = t.codes.length;
  (round ? ICOSA_UNIT : SPINDLE).forEach(([x, y, z], i) => {
    const lump = 0.72 + 0.52 * (((i * 7 + seed * 5) % 12) / 11);
    const point: Vec = [cx + x * lump * rx, cy + y * lump * ry, cz + z * lump * rz];
    vertex(t, point, colour, 0.72 + 0.28 * (Math.max(-0.85, Math.min(0.85, y)) + 0.5));
  });
  for (const k of round ? FACES : SPINDLE_FACES) t.indices.push(base + k);
}

/** A pointed leaf from `from`, rising by `rise` half way and ending `drop` above or below it. */
function leaf(
  t: Template,
  from: Vec,
  angle: number,
  length: number,
  width: number,
  rise: number,
  drop: number,
  colour: Color,
) {
  const [ox, oy, oz] = from;
  const [dx, dz] = [Math.cos(angle), -Math.sin(angle)];
  const half = width / 2;
  const at = (along: number, across: number, up: number): Vec => [
    ox + dx * along - dz * across,
    oy + up,
    oz + dz * along + dx * across,
  ];
  const start = vertex(t, from, colour, 0.75);
  const left = vertex(t, at(length / 2, half, rise), colour, 1);
  const right = vertex(t, at(length / 2, -half, rise), colour, 0.9);
  const tip = vertex(t, at(length, 0, drop), colour, 1.1);
  leafTriangle(t, start, right, left);
  leafTriangle(t, left, right, tip);
}

function tree(): Template {
  const t = empty();
  trunk(t, [0, 3, 0], 0.22, 0.14, 4, new Color(0x6b5440));
  blob(t, [0, 4.1, 0], [2.2, 1.6, 2.2], new Color(0x4d6b2a), 0, true);
  blob(t, [0.9, 3.3, 0.6], [1.4, 1, 1.4], new Color(0x43602a), 1);
  blob(t, [-0.7, 4.9, -0.4], [1.3, 1, 1.3], new Color(0x5a7a30), 2);
  return t;
}

function banana(): Template {
  const t = empty();
  trunk(t, [0, 1.8, 0], 0.14, 0.09, 4, new Color(0x7d8a4a));
  const green = new Color(0x6c9a38);
  for (let i = 0; i < 5; i++) {
    const length = 1.4 + 0.15 * (i % 3);
    leaf(t, [0, 1.75, 0], i * 1.3 + 0.3, length, 0.75, 0.75 - 0.1 * i, 0.35 - 0.22 * i, green);
  }
  return t;
}

function bamboo(): Template {
  const t = empty();
  const culm = new Color(0x93994f);
  const leaves = new Color(0x6f8c36);
  for (let i = 0; i < 5; i++) {
    const angle = i * 1.26 + 0.2;
    const [dx, dz] = [Math.cos(angle), -Math.sin(angle)];
    const top: Vec = [dx * 1.3, 4.2 + 0.35 * (i % 3), dz * 1.3];
    const a = vertex(t, [dx * 0.3 - dz * 0.05, -0.2, dz * 0.3 + dx * 0.05], culm, 0.7, WOOD);
    const b = vertex(t, [dx * 0.3 + dz * 0.05, -0.2, dz * 0.3 - dx * 0.05], culm, 0.7, WOOD);
    const c = vertex(t, top, culm, 1, WOOD);
    leafTriangle(t, a, b, c);
    leaf(t, top, angle + 0.8, 1.4, 0.7, 0.25, -0.35, leaves);
    leaf(t, [top[0] * 0.8, top[1] * 0.8, top[2] * 0.8], angle - 0.6, 1.3, 0.65, 0.2, -0.5, leaves);
  }
  return t;
}

/** A toddy palm: a tall bare stem and a round head of fronds. */
function palm(): Template {
  const t = empty();
  trunk(t, [0, 6.4, 0], 0.24, 0.17, 4, new Color(0x746452));
  blob(t, [0, 6.6, 0], [0.55, 0.45, 0.55], new Color(0x55702c), 3);
  const green = new Color(0x5e7d30);
  for (let i = 0; i < 7; i++) {
    const up = i % 2 ? 0.9 : 0.35;
    leaf(t, [0, 6.6, 0], (i * Math.PI * 2) / 7 + (i % 2) * 0.2, 1.9, 0.95, up, up - 1.1, green);
  }
  return t;
}

/** A big street tree, like an Indian almond or a rain tree, its crown high above the road. */
function shade(): Template {
  const t = empty();
  trunk(t, [0, 3.8, 0], 0.34, 0.2, 4, new Color(0x5d4c3a));
  blob(t, [0, 5.2, 0], [3.6, 1.8, 3.6], new Color(0x456c27), 4, true);
  blob(t, [1.8, 4.3, 1.3], [2.4, 1.2, 2.4], new Color(0x3b5f23), 5);
  blob(t, [-1.5, 6.4, -1], [2.5, 1.4, 2.5], new Color(0x53782b), 6);
  return t;
}

const WIRE_HEIGHT = 7.75;
/** Wires hang from both ends of the crossarm. */
const WIRE_OFFSETS = [-0.7, 0.7];
const WIRE_SAG = 0.35;
const WIRE_THICKNESS = 0.035;

/** A concrete post with a crossarm. */
function pole(): Template {
  const t = empty();
  const concrete = new Color(0x9d9a92);
  trunk(t, [0, 8, 0], 0.15, 0.1, 4, concrete);
  const [low, high] = [WIRE_HEIGHT - 0.08, WIRE_HEIGHT];
  const arm = [
    vertex(t, [0, low, -0.8], concrete, 0.8, WOOD),
    vertex(t, [0, low, 0.8], concrete, 0.8, WOOD),
    vertex(t, [0, high, 0.8], concrete, 1, WOOD),
    vertex(t, [0, high, -0.8], concrete, 1, WOOD),
  ];
  leafTriangle(t, arm[0], arm[1], arm[2]);
  leafTriangle(t, arm[0], arm[2], arm[3]);
  return t;
}

/** The wires from a pole to the next one, `length` metres along +x, sagging half way. */
function wires(length: number): Template {
  const t = empty();
  const black = new Color(0x1c1c1e);
  for (const offset of WIRE_OFFSETS) {
    const points = [0, 0.5, 1].map((share): Vec => [
      length * share,
      WIRE_HEIGHT - (share === 0.5 ? WIRE_SAG : 0),
      offset,
    ]);
    const rows = points.map(([x, y, z]) => [
      vertex(t, [x, y, z], black, 1, WOOD),
      vertex(t, [x, y + WIRE_THICKNESS, z], black, 1, WOOD),
    ]);
    for (let i = 0; i + 1 < rows.length; i++) {
      leafTriangle(t, rows[i][0], rows[i + 1][0], rows[i + 1][1]);
      leafTriangle(t, rows[i][0], rows[i + 1][1], rows[i][1]);
    }
  }
  return t;
}

const TEMPLATES: Record<number, () => Template> = {
  [PROP.tree]: tree,
  [PROP.banana]: banana,
  [PROP.bamboo]: bamboo,
  [PROP.palm]: palm,
  [PROP.shade]: shade,
  [PROP.pole]: pole,
};

/** One template placed in the world. */
interface Instance {
  template: Template;
  x: number;
  z: number;
  scale: number;
  /** Radians from +x towards +z. */
  turn: number;
  /** Multiplies red and green, so no two plants look the same. */
  red: number;
  green: number;
}

/** The instances of one points node: each prop, and the wires leaving a pole. */
function instances(points: BufferGeometry, templates: Record<number, Template>): Instance[] {
  const at = points.getAttribute('position');
  const prop = points.getAttribute('_prop');
  const found: Instance[] = [];
  for (let i = 0; i < at.count; i++) {
    const kind = prop.getX(i);
    const template = templates[kind];
    const [x, z] = [at.getX(i), at.getZ(i)];
    const plain = { template, x, z, scale: 1, turn: 0, red: 1, green: 1 };
    if (kind === PROP.pole) {
      const turn = ((prop.getZ(i) * 256 + prop.getW(i)) / 65536) * Math.PI * 2;
      found.push({ ...plain, turn });
      const length = prop.getY(i) / 4;
      if (length) found.push({ ...plain, template: wires(length), turn });
      continue;
    }
    const tint = prop.getZ(i) / 255;
    found.push({
      ...plain,
      scale: prop.getY(i) / 100,
      turn: tint * 17 + i,
      // Some plants drier and yellower, some darker.
      red: 0.82 + 0.4 * ((tint * 3) % 1),
      green: 0.85 + 0.3 * tint,
    });
  }
  return found;
}

/** All props of one points node as one geometry. */
export function propGeometry(points: BufferGeometry, templates = buildTemplates()): BufferGeometry {
  const placed = instances(points, templates);
  const vertices = placed.reduce((sum, { template }) => sum + template.codes.length, 0);
  const indices = placed.reduce((sum, { template }) => sum + template.indices.length, 0);
  const positions = new Float32Array(vertices * 3);
  const colours = new Uint8Array(vertices * 4);
  const index = new Uint32Array(indices);
  let v = 0;
  let k = 0;
  for (const { template, x, z, scale, turn, red, green } of placed) {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const first = v;
    const { positions: from, colours: colour } = template;
    template.codes.forEach((code, n) => {
      const [px, py, pz] = [from[n * 3] * scale, from[n * 3 + 1] * scale, from[n * 3 + 2] * scale];
      positions.set([x + px * cos - pz * sin, py, z + px * sin + pz * cos], v * 3);
      const byte = (value: number) => Math.round(Math.min(1, value) * 255);
      colours.set(
        [byte(colour[n * 3] * red), byte(colour[n * 3 + 1] * green), byte(colour[n * 3 + 2] * green), code],
        v * 4,
      );
      v++;
    });
    for (const n of template.indices) index[k++] = first + n;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('color', new BufferAttribute(colours, 4, true));
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
}

export function buildTemplates(): Record<number, Template> {
  return Object.fromEntries(Object.entries(TEMPLATES).map(([kind, make]) => [kind, make()]));
}

/** Copies an attribute, which GLTFLoader may give interleaved with others, into a tight array. */
function copy(out: Float32Array | Uint8ClampedArray, at: number, source: Attribute, scale: number) {
  const size = source.itemSize;
  for (let i = 0; i < source.count; i++) {
    for (let c = 0; c < size; c++) out[(at + i) * size + c] = source.getComponent(i, c) * scale;
  }
}

/** Two indexed geometries with positions and RGBA colours as one. */
function join(a: BufferGeometry, b: BufferGeometry): BufferGeometry {
  const [pa, pb] = [a.getAttribute('position'), b.getAttribute('position')];
  const [ca, cb] = [a.getAttribute('color'), b.getAttribute('color')];
  const positions = new Float32Array((pa.count + pb.count) * 3);
  copy(positions, 0, pa, 1);
  copy(positions, pa.count, pb, 1);
  // getComponent gives normalized colours as 0 to 1; a Uint8ClampedArray rounds them back.
  const colours = new Uint8ClampedArray((ca.count + cb.count) * 4);
  copy(colours, 0, ca, 255);
  copy(colours, ca.count, cb, 255);
  const [ia, ib] = [a.getIndex()!, b.getIndex()!];
  const index = new Uint32Array(ia.count + ib.count);
  for (let i = 0; i < ia.count; i++) index[i] = ia.getX(i);
  for (let i = 0; i < ib.count; i++) index[ia.count + i] = pa.count + ib.getX(i);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('color', new BufferAttribute(new Uint8Array(colours.buffer), 4, true));
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
}

function firstMesh(node: Object3D | undefined): Mesh | undefined {
  let mesh: Mesh | undefined;
  node?.traverse((child) => {
    if (!mesh && child instanceof Mesh) mesh = child;
  });
  return mesh;
}

/** Replaces each `props-c-r` points node with its props merged into the mesh of `chunk-c-r`. */
export function addProps(scene: Object3D, material: Material) {
  const templates = buildTemplates();
  const nodes = scene.children.filter((node): node is Points => node instanceof Points);
  for (const node of nodes) {
    const geometry = propGeometry(node.geometry, templates);
    const name = node.name.replace('props', 'chunk');
    const mesh = firstMesh(scene.children.find((child) => child.name === name));
    if (mesh) {
      mesh.geometry = join(mesh.geometry, geometry);
    } else {
      const own = new Mesh(geometry, material);
      own.name = name;
      scene.add(own);
    }
    scene.remove(node);
  }
}
