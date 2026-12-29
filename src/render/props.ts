/**
 * Plants, utility poles and Street Things from the Render Pack's points, built from a few low-poly templates
 * and merged into the chunk meshes while the city loads, so they cost no extra draw calls. Street Things
 * other than the Landmark Features are detail, drawn only near the camera.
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
} from "three";
import {
  FIRST_STREET_THING,
  PROP,
  SURFACE,
  surfaceCode,
} from "../world/format";
import type { Piece } from "./detail";
import { CELL, COLUMNS, ROWS } from "./leaves";
import { streetModels } from "./street";
import { SWAP_MODELS, swapReach, type Swapped } from "./swap";
import { empty, type Template } from "./template";

type Vec = [number, number, number];
type Attribute = BufferAttribute | InterleavedBufferAttribute;

const FOLIAGE = surfaceCode(SURFACE.foliage);
const WOOD = surfaceCode(SURFACE.plain);

function vertex(
  t: Template,
  [x, y, z]: Vec,
  colour: Color,
  shade = 1,
  code = WOOD,
  u = 0,
  v = 0,
): number {
  t.positions.push(x, y, z);
  t.colours.push(colour.r * shade, colour.g * shade, colour.b * shade);
  t.codes.push(code);
  t.uvs.push(u, v);
  return t.codes.length - 1;
}

/** Both sides, for thin things. */
function leafTriangle(t: Template, a: number, b: number, c: number) {
  t.indices.push(a, b, c, a, c, b);
}

/** A leaf vertex at (s, q) of the atlas cell, each 0 to 1. */
function leafVertex(
  t: Template,
  at: Vec,
  cell: number,
  s: number,
  q: number,
  colour: Color,
  shade: number,
) {
  // A texel in from the cell's edges, so neighbours never bleed in.
  const u = ((cell % COLUMNS) + 0.008 + s * 0.984) / COLUMNS;
  const v = (Math.floor(cell / COLUMNS) + 0.008 + q * 0.984) / ROWS;
  return vertex(t, at, colour, shade, FOLIAGE, u, v);
}

const add = ([x, y, z]: Vec, [a, b, c]: Vec, k = 1): Vec => [
  x + a * k,
  y + b * k,
  z + c * k,
];

/**
 * A square card of leaves at `centre`, its sides `right` and `up` as half vectors. Lower corners are
 * darker, as the crown shades itself.
 */
function card(
  t: Template,
  centre: Vec,
  right: Vec,
  up: Vec,
  cell: number,
  colour: Color,
  shade: number,
) {
  const corner = (s: number, q: number, light: number) =>
    leafVertex(
      t,
      add(add(centre, right, s * 2 - 1), up, 1 - q * 2),
      cell,
      s,
      q,
      colour,
      shade * light,
    );
  const [a, b, c, d] = [
    corner(0, 0, 1.15),
    corner(1, 0, 1.15),
    corner(1, 1, 0.8),
    corner(0, 1, 0.8),
  ];
  leafTriangle(t, a, b, c);
  leafTriangle(t, a, c, d);
}

/** A card turned `angle` around the upright axis and leaning `tilt` from upright. */
function clump(
  t: Template,
  centre: Vec,
  size: number,
  angle: number,
  tilt: number,
  cell: number,
  colour: Color,
  shade: number,
) {
  const [cos, sin] = [Math.cos(angle), -Math.sin(angle)];
  const half = size / 2;
  const lean = Math.sin(tilt) * half;
  card(
    t,
    centre,
    [-sin * half, 0, cos * half],
    [-cos * lean, Math.cos(tilt) * half, -sin * lean],
    cell,
    colour,
    shade,
  );
}

/** A tapered round stem from (0, 0, 0) to the top. */
function trunk(
  t: Template,
  top: Vec,
  bottom: number,
  tip: number,
  sides: number,
  colour: Color,
) {
  const ring = (at: Vec, radius: number, shade: number) =>
    Array.from({ length: sides }, (_, i) => {
      const angle = (i * Math.PI * 2) / sides;
      const point: Vec = [
        at[0] + radius * Math.cos(angle),
        at[1],
        at[2] - radius * Math.sin(angle),
      ];
      // Fake roundness: darker on the far side from the sun.
      return vertex(
        t,
        point,
        colour,
        shade * (0.85 + 0.15 * Math.cos(angle + Math.PI / 4)),
      );
    });
  const low = ring([0, -0.2, 0], bottom, 0.65);
  const high = ring(top, tip, 1);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    t.indices.push(low[i], low[j], high[j], low[i], high[j], high[i]);
  }
}

/**
 * A rounded crown: cards spread over an ellipsoid, each facing out, lit from above and darker below,
 * over two crossed cards in the middle that close the gaps.
 */
function crown(
  t: Template,
  centre: Vec,
  [rx, ry]: [number, number],
  count: number,
  size: number,
  cell: number,
  colour: Color,
  seed: number,
) {
  clump(t, centre, rx * 1.7, seed, 0.25, cell, colour, 0.7);
  clump(t, centre, rx * 1.6, seed + Math.PI / 2, -0.2, cell, colour, 0.72);
  for (let i = 0; i < count; i++) {
    // A golden-angle spiral from bottom to top.
    const y = -0.65 + (1.55 * (i + 0.5)) / count;
    const around = i * 2.39996 + seed;
    const out = Math.sqrt(1 - Math.min(0.92, y * y));
    const at: Vec = [
      centre[0] + Math.cos(around) * out * rx * 0.78,
      centre[1] + y * ry,
      centre[2] - Math.sin(around) * out * rx * 0.78,
    ];
    const light = 0.88 + 0.3 * y + 0.08 * (((i * 7) % 3) - 1);
    clump(
      t,
      at,
      size * (0.85 + (0.3 * ((i * 5) % 4)) / 3),
      around,
      0.35 + y * 0.9,
      cell,
      colour,
      light,
    );
  }
}

/**
 * A long leaf from `from` towards `angle`: up by `rise` half way, then down to `drop` at the tip, cut
 * from an atlas cell whose length runs along its width.
 */
function blade(
  t: Template,
  from: Vec,
  angle: number,
  length: number,
  width: number,
  rise: number,
  drop: number,
  cell: number,
  colour: Color,
) {
  const [dx, dz] = [Math.cos(angle), -Math.sin(angle)];
  const half = width / 2;
  const rows = [
    [0, 0, 0.75],
    [0.5, rise, 1],
    [1, drop, 1.15],
  ].map(([along, up, light]) => {
    const [x, y, z] = [
      from[0] + dx * length * along,
      from[1] + up,
      from[2] + dz * length * along,
    ];
    // The two edges sag below the rib.
    return [
      leafVertex(
        t,
        [x - dz * half, y - width * 0.12, z + dx * half],
        cell,
        along,
        0,
        colour,
        light,
      ),
      leafVertex(t, [x, y, z], cell, along, 0.5, colour, light * 1.05),
      leafVertex(
        t,
        [x + dz * half, y - width * 0.12, z - dx * half],
        cell,
        along,
        1,
        colour,
        light * 0.9,
      ),
    ];
  });
  for (let i = 0; i < 2; i++) {
    for (let k = 0; k < 2; k++) {
      leafTriangle(t, rows[i][k], rows[i + 1][k], rows[i + 1][k + 1]);
      leafTriangle(t, rows[i][k], rows[i + 1][k + 1], rows[i][k + 1]);
    }
  }
}

function tree(): Template {
  const t = empty();
  trunk(t, [0, 3, 0], 0.22, 0.14, 5, new Color(0x6b5440));
  crown(
    t,
    [0, 4.2, 0],
    [2.3, 1.7],
    9,
    2.1,
    CELL.broad,
    new Color(0x55772e),
    0.3,
  );
  return t;
}

function banana(): Template {
  const t = empty();
  trunk(t, [0, 1.8, 0], 0.14, 0.09, 5, new Color(0x7d8a4a));
  const green = new Color(0x6c9a38);
  for (let i = 0; i < 5; i++) {
    const length = 1.7 + 0.2 * (i % 3);
    blade(
      t,
      [0, 1.7 + 0.08 * i, 0],
      i * 2.4 + 0.3,
      length,
      0.8,
      0.95 - 0.12 * i,
      0.6 - 0.3 * i,
      CELL.banana,
      green,
    );
  }
  return t;
}

function bamboo(): Template {
  const t = empty();
  const culm = new Color(0x93994f);
  const leaves = new Color(0x759238);
  for (let i = 0; i < 5; i++) {
    const angle = i * 1.26 + 0.2;
    const [dx, dz] = [Math.cos(angle), -Math.sin(angle)];
    const top: Vec = [dx * 1.3, 4.2 + 0.35 * (i % 3), dz * 1.3];
    const a = vertex(
      t,
      [dx * 0.3 - dz * 0.05, -0.2, dz * 0.3 + dx * 0.05],
      culm,
      0.7,
    );
    const b = vertex(
      t,
      [dx * 0.3 + dz * 0.05, -0.2, dz * 0.3 - dx * 0.05],
      culm,
      0.7,
    );
    const c = vertex(t, top, culm, 1);
    leafTriangle(t, a, b, c);
    clump(
      t,
      [top[0], top[1] - 0.2, top[2]],
      1.8,
      angle + 0.9,
      0.5,
      CELL.bamboo,
      leaves,
      1.05,
    );
    clump(
      t,
      [top[0] * 0.75, top[1] * 0.72, top[2] * 0.75],
      1.6,
      angle - 0.7,
      0.3,
      CELL.bamboo,
      leaves,
      0.85,
    );
  }
  return t;
}

/** A toddy palm: a tall bare stem and a round head of fronds. */
function palm(): Template {
  const t = empty();
  trunk(t, [0, 6.4, 0], 0.24, 0.17, 5, new Color(0x746452));
  const green = new Color(0x648434);
  clump(t, [0, 6.55, 0], 1.3, 0.4, 0, CELL.broad, green, 0.6);
  clump(t, [0, 6.55, 0], 1.3, 2, 0, CELL.broad, green, 0.6);
  for (let i = 0; i < 9; i++) {
    const up = [0.9, 0.35, 0.6][i % 3];
    blade(
      t,
      [0, 6.6, 0],
      (i * Math.PI * 2) / 9 + (i % 2) * 0.2,
      2.4,
      1.1,
      up,
      up - 1.35,
      CELL.frond,
      green,
    );
  }
  return t;
}

/** A big street tree, like an Indian almond or a rain tree, its crown high above the road. */
function shade(): Template {
  const t = empty();
  trunk(t, [0, 3.8, 0], 0.34, 0.2, 5, new Color(0x5d4c3a));
  crown(
    t,
    [0, 5.3, 0],
    [3.6, 1.8],
    10,
    3,
    CELL.large,
    new Color(0x4c7429),
    1.7,
  );
  crown(
    t,
    [1.8, 4.3, 1.3],
    [1.9, 1],
    2,
    2.2,
    CELL.large,
    new Color(0x41652a),
    4,
  );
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
    vertex(t, [0, low, -0.8], concrete, 0.8),
    vertex(t, [0, low, 0.8], concrete, 0.8),
    vertex(t, [0, high, 0.8], concrete, 1),
    vertex(t, [0, high, -0.8], concrete, 1),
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
      vertex(t, [x, y, z], black, 1),
      vertex(t, [x, y + WIRE_THICKNESS, z], black, 1),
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
  /** Drawn only near the camera. */
  detail?: boolean;
  /** The prop kind and variant, for HD 3D's models. */
  kind?: number;
  variant?: number;
}

/** Landmarks, seen from across town. */
const ALWAYS_DRAWN = new Set<number>([PROP.gate, PROP.tower, PROP.welcome]);

/** The instances of one points node: each prop, and the wires leaving a pole. */
function instances(
  points: BufferGeometry,
  templates: Record<number, Template>,
  street: ReturnType<typeof streetModels>,
): Instance[] {
  const at = points.getAttribute("position");
  const prop = points.getAttribute("_prop");
  const found: Instance[] = [];
  for (let i = 0; i < at.count; i++) {
    const kind = prop.getX(i);
    const template = templates[kind];
    const [x, z] = [at.getX(i), at.getZ(i)];
    const plain = { template, x, z, scale: 1, turn: 0, red: 1, green: 1 };
    const heading = ((prop.getZ(i) * 256 + prop.getW(i)) / 65536) * Math.PI * 2;
    if (kind >= FIRST_STREET_THING) {
      const template = street(kind, prop.getY(i));
      found.push({
        ...plain,
        template,
        turn: heading,
        detail: !ALWAYS_DRAWN.has(kind),
        kind,
        variant: prop.getY(i),
      });
      continue;
    }
    if (kind === PROP.pole) {
      found.push({ ...plain, turn: heading });
      const length = prop.getY(i) / 4;
      if (length)
        found.push({ ...plain, template: wires(length), turn: heading });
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
      kind,
    });
  }
  return found;
}

/**
 * All props of one points node as one geometry, its detail at the end of the index. With `swaps`, each
 * prop that HD 3D draws as a model is listed there, and its vertices carry an `anchor`: its place in
 * sixteenths of a metre and its reach in metres.
 */
export function propGeometry(
  points: BufferGeometry,
  templates = buildTemplates(),
  street = streetModels(),
  swaps?: Swapped[],
): { geometry: BufferGeometry; pieces: Piece[] } {
  const placed = instances(points, templates, street).sort(
    (a, b) => Number(a.detail) - Number(b.detail),
  );
  const vertices = placed.reduce(
    (sum, { template }) => sum + template.codes.length,
    0,
  );
  const indices = placed.reduce(
    (sum, { template }) => sum + template.indices.length,
    0,
  );
  const positions = new Float32Array(vertices * 3);
  const colours = new Uint8Array(vertices * 4);
  const uvs = new Uint16Array(vertices * 2);
  const index = new Uint32Array(indices);
  const anchors = swaps && new Int16Array(vertices * 3);
  let v = 0;
  let k = 0;
  for (const { template, x, z, scale, turn, red, green, kind, variant = 0 } of placed) {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const first = v;
    if (anchors && kind !== undefined && SWAP_MODELS[kind]) {
      swaps.push({ kind, x, z, scale, turn, red, green, variant });
      for (let n = first; n < first + template.codes.length; n++) {
        anchors.set([Math.round(x * 16), Math.round(z * 16), swapReach(kind)], n * 3);
      }
    }
    const { positions: from, colours: colour, uvs: uv, normals } = template;
    template.codes.forEach((code, n) => {
      // Solid things are lit by the Baked Lighting sun once their heading is known.
      let light = 1;
      if (normals) {
        const [nx, ny, nz] = [
          normals[n * 3],
          normals[n * 3 + 1],
          normals[n * 3 + 2],
        ];
        const sun =
          (nx * cos - nz * sin + ny * 1.5 + nx * sin + nz * cos) / 2.06;
        light = 0.72 + 0.34 * Math.max(0, sun) + 0.1 * ny;
      }
      const [px, py, pz] = [
        from[n * 3] * scale,
        from[n * 3 + 1] * scale,
        from[n * 3 + 2] * scale,
      ];
      positions.set(
        [x + px * cos - pz * sin, py, z + px * sin + pz * cos],
        v * 3,
      );
      const byte = (value: number) =>
        Math.round(Math.min(1, value * light) * 255);
      colours.set(
        [
          byte(colour[n * 3] * red),
          byte(colour[n * 3 + 1] * green),
          byte(colour[n * 3 + 2] * green),
          code,
        ],
        v * 4,
      );
      uvs[v * 2] = Math.round(uv[n * 2] * 65535);
      uvs[v * 2 + 1] = Math.round(uv[n * 2 + 1] * 65535);
      v++;
    });
    for (const n of template.indices) index[k++] = first + n;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("color", new BufferAttribute(colours, 4, true));
  geometry.setAttribute("leaf", new BufferAttribute(uvs, 2, true));
  if (anchors) geometry.setAttribute("anchor", new BufferAttribute(anchors, 3));
  geometry.setIndex(new BufferAttribute(index, 1));
  const pieces = placed
    .filter(({ detail }) => detail)
    .map(({ template, x, z }) => ({ x, z, count: template.indices.length }));
  return { geometry, pieces };
}

export function buildTemplates(): Record<number, Template> {
  return Object.fromEntries(
    Object.entries(TEMPLATES).map(([kind, make]) => [kind, make()]),
  );
}

/** Copies an attribute, which GLTFLoader may give interleaved with others, into a tight array. */
function copy(
  out: Float32Array | Uint8ClampedArray,
  at: number,
  source: Attribute,
  scale: number,
) {
  const size = source.itemSize;
  for (let i = 0; i < source.count; i++) {
    for (let c = 0; c < size; c++)
      out[(at + i) * size + c] = source.getComponent(i, c) * scale;
  }
}

/**
 * A chunk and its props, indexed with positions and RGBA colours, as one; only `b` has atlas coordinates.
 * Both parts' detail, `aDetail` and `bDetail` indices long, goes to the end of the index.
 */
function join(
  a: BufferGeometry,
  aDetail: number,
  b: BufferGeometry,
  bDetail: number,
): BufferGeometry {
  const [pa, pb] = [a.getAttribute("position"), b.getAttribute("position")];
  const [ca, cb] = [a.getAttribute("color"), b.getAttribute("color")];
  const positions = new Float32Array((pa.count + pb.count) * 3);
  copy(positions, 0, pa, 1);
  copy(positions, pa.count, pb, 1);
  // getComponent gives normalized colours as 0 to 1; a Uint8ClampedArray rounds them back.
  const colours = new Uint8ClampedArray((ca.count + cb.count) * 4);
  copy(colours, 0, ca, 255);
  copy(colours, ca.count, cb, 255);
  const [ia, ib] = [a.getIndex()!, b.getIndex()!];
  const index = new Uint32Array(ia.count + ib.count);
  let k = 0;
  const take = (
    from: typeof ia,
    start: number,
    end: number,
    offset: number,
  ) => {
    for (let i = start; i < end; i++) index[k++] = offset + from.getX(i);
  };
  take(ia, 0, ia.count - aDetail, 0);
  take(ib, 0, ib.count - bDetail, pa.count);
  take(ia, ia.count - aDetail, ia.count, 0);
  take(ib, ib.count - bDetail, ib.count, pa.count);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute(
    "color",
    new BufferAttribute(new Uint8Array(colours.buffer), 4, true),
  );
  const uvs = new Uint16Array((pa.count + pb.count) * 2);
  uvs.set(b.getAttribute("leaf").array as Uint16Array, pa.count * 2);
  geometry.setAttribute("leaf", new BufferAttribute(uvs, 2, true));
  const anchor = b.getAttribute("anchor");
  if (anchor) {
    const anchors = new Int16Array((pa.count + pb.count) * 3);
    anchors.set(anchor.array as Int16Array, pa.count * 3);
    geometry.setAttribute("anchor", new BufferAttribute(anchors, 3));
  }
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

const length = (pieces: Piece[]) =>
  pieces.reduce((sum, { count }) => sum + count, 0);

/**
 * Replaces each `props-c-r` points node with its props merged into the mesh of `chunk-c-r`, adding their
 * detail to `detail`, which already holds that of the chunks. With `swaps`, see `propGeometry`.
 */
export function addProps(
  scene: Object3D,
  material: Material,
  detail = new Map<Mesh, Piece[]>(),
  swaps?: Swapped[],
) {
  const templates = buildTemplates();
  const street = streetModels();
  const nodes = scene.children.filter(
    (node): node is Points => node instanceof Points,
  );
  for (const node of nodes) {
    const { geometry, pieces } = propGeometry(node.geometry, templates, street, swaps);
    const name = node.name.replace("props", "chunk");
    const mesh = firstMesh(scene.children.find((child) => child.name === name));
    if (mesh) {
      const own = detail.get(mesh) ?? [];
      mesh.geometry = join(
        mesh.geometry,
        length(own),
        geometry,
        length(pieces),
      );
      detail.set(mesh, [...own, ...pieces]);
    } else {
      const own = new Mesh(geometry, material);
      own.name = name;
      scene.add(own);
      detail.set(own, pieces);
    }
    scene.remove(node);
  }
}
