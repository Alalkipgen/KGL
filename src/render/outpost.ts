/**
 * The South Checkpoint's own scenery, in both Graphics Modes: the yard, booth, gantry and sign, the barbed
 * wire, the flag on its pole, the boom gate and the Capture Ring. It is all one mesh, to spare draw calls;
 * only the flag, boom and ring at its end are moved and uploaded again, without making garbage. The towers,
 * crates and trees are drawn here only where no real model stands in for them, and in Classic the town's
 * cover goes into the same mesh.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
} from 'three';
import type { MissionStatus } from '../sim/combat';
import {
  BOOM,
  BOOTH,
  CAPTURE_RADIUS,
  CRATE,
  CRATES,
  FENCE_HEIGHT,
  FENCES,
  FLAG,
  GANTRY,
  GATE,
  GATE_V,
  TOWER,
  TOWERS,
  toWorld,
  TREES,
  TURN,
} from '../world/tamu-outpost';
import { CUBE, FACE_LIGHT } from './batch';

const CREAM = 0xe5d6a0;
const RED = 0x7a2c2c;
const BRICK = 0x9c5440;
const GREY = 0xa9adae;
const DARK = 0x66646a;
const STEEL = 0x3d4044;
const DIRT = 0x9a8766;

/** The atlas: the sign along the top, the flag below it, and a white patch for everything untextured. */
const ATLAS = { width: 1024, height: 256 };
const SIGN = [0, 0, 1024, 128] as const;
const BANNER = [0, 128, 192, 128] as const;
const WHITE = [1000, 232, 16, 16] as const;
type Area = readonly [number, number, number, number];

/** The flag's cloth: metres, and the squares it waves in. */
const CLOTH = { width: 2.7, height: 1.8, columns: 12, rows: 6, top: 8 };
const RING_STEPS = 48;
/** Radians the boom lifts to when open, and how fast it swings. */
const LIFTED = 1.4;
const SWING = 1.6;
/** The boom lifts as the player comes this close to the gate. */
const OPENS_AT = 6;
const RING_COLOURS = { idle: 0xf09c3c, taking: 0x4fa3e0, contested: 0xd0433a, taken: 0x5bbf5b };

type P = [number, number, number];

/** A growing triangle soup with a colour and an atlas spot at each corner. */
function soup(lit: boolean) {
  const position: number[] = [];
  const colour: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const paint = new Color();
  const spot = (area: Area, s: number, t: number) => [
    (area[0] + s * area[2]) / ATLAS.width,
    1 - (area[1] + t * area[3]) / ATLAS.height,
  ];
  /** A four-cornered face, `corners` going round; `area` is mapped corner for corner. */
  function quad(corners: P[], hex: number, light = 1, area?: Area, twoSided = false) {
    const first = position.length / 3;
    paint.setHex(hex);
    const shade = lit ? light : 1;
    corners.forEach(([x, y, z], k) => {
      position.push(x, y, z);
      colour.push(paint.r * shade, paint.g * shade, paint.b * shade);
      // Corners go bottom left, bottom right, top right, top left.
      uv.push(...(area ? spot(area, k === 1 || k === 2 ? 1 : 0, k < 2 ? 1 : 0) : spot(WHITE, 0.5, 0.5)));
    });
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    if (twoSided) index.push(first, first + 2, first + 1, first, first + 3, first + 2);
  }
  /** A still geometry of coloured triangles, such as the cover's. */
  function append(geometry: BufferGeometry) {
    const first = position.length / 3;
    const from = geometry.getAttribute('position');
    const tint = geometry.getAttribute('color');
    const [s, t] = spot(WHITE, 0.5, 0.5);
    for (let i = 0; i < from.count; i++) {
      position.push(from.getX(i), from.getY(i), from.getZ(i));
      colour.push(tint.getX(i), tint.getY(i), tint.getZ(i));
      uv.push(s, t);
    }
    const order = geometry.getIndex()!;
    for (let i = 0; i < order.count; i++) index.push(first + order.getX(i));
  }
  /** A box centred at (x, y, z), its half sizes (hx, hy, hz), turned `turn` from +x towards +z. */
  function box(x: number, y: number, z: number, hx: number, hy: number, hz: number, turn: number, hex: number) {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    for (let face = 0; face < 6; face++) {
      const corners = [0, 1, 2, 3].map((k): P => {
        const [ux, uy, uz] = CUBE[face * 4 + k];
        const lx = ux * hx;
        const lz = uz * hz;
        return [x + lx * cos - lz * sin, y + uy * hy, z + lx * sin + lz * cos];
      });
      quad(corners, hex, FACE_LIGHT[face]);
    }
  }
  function geometry() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(colour), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  }
  return { quad, append, box, geometry, count: () => position.length / 3 };
}

function atlas(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS.width;
  canvas.height = ATLAS.height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#7a2c2c';
  ctx.fillRect(...SIGN);
  ctx.strokeStyle = '#e5d6a0';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, SIGN[2] - 16, SIGN[3] - 16);
  ctx.fillStyle = '#f6efd8';
  ctx.font = 'bold 60px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TAMU SOUTH CHECKPOINT · STOP', SIGN[2] / 2, SIGN[3] / 2 + 4, SIGN[2] - 48);
  // The flag of Myanmar: yellow, green and red bands with a white star.
  const [x, y, w, h] = BANNER;
  ['#fecb00', '#34b233', '#ea2839'].forEach((band, i) => {
    ctx.fillStyle = band;
    ctx.fillRect(x, y + (h * i) / 3, w, h / 3 + 1);
  });
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  const radius = h * 0.42;
  for (let k = 0; k < 10; k++) {
    const angle = (k * Math.PI) / 5 - Math.PI / 2;
    const reach = k % 2 ? radius * 0.382 : radius;
    ctx.lineTo(x + w / 2 + Math.cos(angle) * reach, y + h / 2 + radius * 0.08 + Math.sin(angle) * reach);
  }
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(...WHITE);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export interface OutpostSceneryOptions {
  hd: boolean;
  /** Draw stand-ins for the towers, crates and trees, for want of their models. */
  towers: boolean;
  crates: boolean;
  trees: boolean;
  /** Classic's cover, as `coverGeometry` makes it. */
  cover?: BufferGeometry;
}

export function createOutpostScenery({ hd, towers, crates, trees, cover }: OutpostSceneryOptions) {
  const fixed = soup(!hd);
  const at = (u: number, v: number, y: number): P => {
    const p = toWorld(u, v);
    return [p.x, y, p.z];
  };
  /** A box in the compound's frame: `along` metres west to east, `deep` metres north to south. */
  const block = (u: number, v: number, y0: number, y1: number, along: number, deep: number, hex: number) => {
    const p = toWorld(u, v);
    fixed.box(p.x, (y0 + y1) / 2, p.z, along / 2, (y1 - y0) / 2, deep / 2, TURN.east, hex);
  };
  /** A flat patch of the yard, from (u0, v0) to (u1, v1). */
  const patch = (u0: number, v0: number, u1: number, v1: number, hex: number) =>
    fixed.quad([at(u0, v1, 0.03), at(u1, v1, 0.03), at(u1, v0, 0.03), at(u0, v0, 0.03)], hex);

  patch(-29.8, -26.8, -6.4, 21.8, DIRT);
  patch(6.4, -26.8, 12.8, 21.8, DIRT);

  // The guard booth beside the boom: cream walls, a brick roof and a dark window band.
  const { u, v, length, width, height } = BOOTH;
  block(u, v, 0, height - 0.35, width, length, CREAM);
  block(u, v, height - 0.35, height, width + 0.6, length + 0.6, BRICK);
  block(u, v, 1.35, 2.05, width + 0.04, length + 0.04, DARK);
  block(u, v, 0, 0.18, width + 0.2, length + 0.2, GREY);

  // The gantry over the road, and its sign, read from both sides.
  for (const side of [-1, 1]) block(side * GANTRY.u, GANTRY.v, 0, GANTRY.height, 0.3, 0.3, STEEL);
  block(0, GANTRY.v, GANTRY.height - 0.25, GANTRY.height, GANTRY.u * 2 + 0.3, 0.3, STEEL);
  const half = 4.8;
  const [low, high] = [GANTRY.height - 1.55, GANTRY.height - 0.35];
  block(0, GANTRY.v, low - 0.06, high + 0.06, half * 2 + 0.12, 0.1, CREAM);
  for (const [face, from, to] of [
    [1, -half, half],
    [-1, half, -half],
  ]) {
    const w = GANTRY.v + face * 0.08;
    fixed.quad([at(from, w, low), at(to, w, low), at(to, w, high), at(from, w, high)], 0xffffff, 1, SIGN);
  }

  // Barbed wire: posts and three strands, with a barb every half metre on the top one.
  for (const [u0, v0, u1, v1] of FENCES) {
    const a = toWorld(u0, v0);
    const b = toWorld(u1, v1);
    const size = Math.hypot(b.x - a.x, b.z - a.z);
    const turn = Math.atan2(b.z - a.z, b.x - a.x);
    const along = (s: number) => [a.x + ((b.x - a.x) * s) / size, a.z + ((b.z - a.z) * s) / size];
    const posts = Math.ceil(size / 3);
    for (let k = 0; k <= posts; k++) {
      const [x, z] = along((size * k) / posts);
      fixed.box(x, FENCE_HEIGHT / 2 + 0.05, z, 0.05, FENCE_HEIGHT / 2 + 0.05, 0.05, turn, STEEL);
    }
    const [mx, mz] = along(size / 2);
    for (const y of [0.55, 1.2, 1.85]) fixed.box(mx, y, mz, size / 2, 0.014, 0.014, turn, DARK);
    for (let s = 0.4; s < size; s += 0.6) {
      const [x, z] = along(s);
      fixed.box(x, 1.85, z, 0.015, 0.09, 0.015, turn, GREY);
    }
  }

  // The flag's stepped plinth and pole.
  const step = (size: number, y0: number, y1: number, hex: number) =>
    fixed.box(FLAG.x, (y0 + y1) / 2, FLAG.z, size / 2, (y1 - y0) / 2, size / 2, TURN.south, hex);
  step(2.2, 0, 0.3, GREY);
  step(1.4, 0.3, 0.66, CREAM);
  step(0.14, 0.66, CLOTH.top + 0.1, GREY);
  step(0.24, CLOTH.top + 0.1, CLOTH.top + 0.32, CREAM);

  // The boom's posts.
  block(BOOM.u, BOOM.v, 0, 1.15, 0.6, 0.6, RED);
  block(BOOM.rest, BOOM.v, 0, 0.92, 0.18, 0.18, STEEL);

  if (towers) {
    for (const tower of TOWERS) {
      const box = (along: number, across: number, y0: number, y1: number, hex: number) =>
        fixed.box(tower.x, (y0 + y1) / 2, tower.z, along / 2, (y1 - y0) / 2, across / 2, tower.turn, hex);
      const [cos, sin] = [Math.cos(tower.turn), Math.sin(tower.turn)];
      for (const [i, j] of [
        [-1, -1],
        [-1, 1],
        [1, 1],
        [1, -1],
      ]) {
        const [lx, lz] = [(i * TOWER.length) / 2.4, (j * TOWER.width) / 2.4];
        fixed.box(tower.x + lx * cos - lz * sin, 2.4, tower.z + lx * sin + lz * cos, 0.12, 2.4, 0.12, tower.turn, BRICK);
      }
      box(TOWER.length, TOWER.width, 4.8, 5, BRICK);
      box(TOWER.length * 0.9, TOWER.width * 0.9, 5, 5.9, CREAM);
      box(TOWER.length, TOWER.width, TOWER.height - 0.35, TOWER.height, RED);
    }
  }
  if (crates) {
    const { length, width, top } = CRATE;
    for (const { x, z, turn } of CRATES) fixed.box(x, top / 2, z, length / 2, top / 2, width / 2, turn, 0x6b7a4a);
  }
  if (trees) {
    for (const tree of TREES) {
      const tall = tree.kind === 'shade';
      const trunk = tall ? 3.6 : 2.2;
      fixed.box(tree.x, trunk / 2, tree.z, 0.22, trunk / 2, 0.22, 0, 0x6e553d);
      const [wide, deep, hex] = tall ? [2.6, 1.6, 0x4f7a3a] : [1.2, 0.8, 0x6a9a3f];
      fixed.box(tree.x, trunk + deep * 0.6, tree.z, wide, deep, wide, 0.4, hex);
    }
  }

  if (cover) fixed.append(cover);

  // The moving part, last: the flag's cloth, the boom and the ring, laid out once and then only moved.
  const pole = toWorld(0, 0);
  const east = toWorld(1, 0);
  // The flag flies east from the pole.
  const fx = east.x - pole.x;
  const fz = east.z - pole.z;
  const { columns, rows } = CLOTH;
  const clothStart = fixed.count();
  const flat: P[] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < columns; i++) {
    for (let j = 0; j < rows; j++) {
      const area: Area = [
        BANNER[0] + (BANNER[2] * i) / columns,
        BANNER[1] + (BANNER[3] * j) / rows,
        BANNER[2] / columns,
        BANNER[3] / rows,
      ];
      fixed.quad(flat, 0xffffff, 1, area, true);
    }
  }
  const boomStart = fixed.count();
  /** The boom's stripes: eight boxes, each 24 corners, as `[s, dy, dv]` along, above and across the boom. */
  const boomShape: number[] = [];
  const stripe = BOOM.length / 8;
  for (let n = 0; n < 8; n++) {
    for (let face = 0; face < 6; face++) {
      for (let k = 0; k < 4; k++) {
        const [ux, uy, uz] = CUBE[face * 4 + k];
        // The boom runs west, so across it is mirrored too, keeping each face turned outwards.
        boomShape.push(n * stripe + ((ux + 1) / 2) * stripe, uy * 0.08, -uz * 0.06);
      }
      fixed.quad(flat, n % 2 ? 0xf2ede0 : RED, FACE_LIGHT[face]);
    }
  }
  const ringStart = fixed.count();
  for (let k = 0; k < RING_STEPS; k++) fixed.quad(flat, 0xffffff);

  const map = atlas();
  const material = hd
    ? new MeshStandardMaterial({ vertexColors: true, map, roughness: 0.85, metalness: 0 })
    : new MeshBasicMaterial({ vertexColors: true, map });
  material.polygonOffset = true;
  material.polygonOffsetFactor = -1;
  const geometry = fixed.geometry();
  const position = geometry.getAttribute('position') as BufferAttribute;
  const colour = geometry.getAttribute('color') as BufferAttribute;
  const normal = geometry.getAttribute('normal') as BufferAttribute;
  position.setUsage(DynamicDrawUsage);
  colour.setUsage(DynamicDrawUsage);
  // Everything moving faces up or so; lit evenly, it never needs new normals.
  for (let i = clothStart; i < normal.count; i++) normal.setXYZ(i, 0, 1, 0);
  const mesh = new Mesh(geometry, material);
  // It holds the flag and boom as they move, and the compound is where the story is fought.
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.castShadow = hd;
  mesh.receiveShadow = hd;
  /** Uploads the moving end of an attribute only; the ranges are made once. */
  const moved = { start: clothStart * 3, count: (position.count - clothStart) * 3 };
  const upload = (attribute: BufferAttribute) => {
    attribute.updateRanges.length = 0;
    attribute.updateRanges.push(moved);
    attribute.needsUpdate = true;
  };

  const at3 = position.array as Float32Array;
  const ringColour = new Color();
  let lift = LIFTED;
  let drawnLift = -1;
  let ringShown = -1;
  let wind = 0;
  let story = false;

  function wave() {
    let n = clothStart * 3;
    for (let i = 0; i < columns; i++) {
      for (let j = 0; j < rows; j++) {
        // Bottom left, bottom right, top right, top left, as the soup lays a quad out.
        for (let k = 0; k < 4; k++) {
          const s = (i + (k === 1 || k === 2 ? 1 : 0)) / columns;
          const t = (j + (k < 2 ? 1 : 0)) / rows;
          const sway = Math.sin(s * 6 - wind * 4.2 + t) * 0.22 * s;
          at3[n++] = FLAG.x + fx * (0.07 + s * CLOTH.width) - fz * sway;
          at3[n++] = CLOTH.top - t * CLOTH.height - s * s * 0.12;
          at3[n++] = FLAG.z + fz * (0.07 + s * CLOTH.width) + fx * sway;
        }
      }
    }
  }

  function swing() {
    const [cos, sin] = [Math.cos(lift), Math.sin(lift)];
    let n = boomStart * 3;
    for (let i = 0; i < boomShape.length; i += 3) {
      const s = boomShape[i];
      const dy = boomShape[i + 1];
      // West from the pivot when down, up when lifted.
      const u = BOOM.u - s * cos + dy * sin;
      const p = toWorld(u, GATE_V + boomShape[i + 2]);
      at3[n++] = p.x;
      at3[n++] = BOOM.height + s * sin + dy * cos;
      at3[n++] = p.z;
    }
    drawnLift = lift;
  }

  function ring(hex: number) {
    let n = ringStart * 3;
    const shown = hex >= 0;
    ringColour.setHex(shown ? hex : 0);
    const colours = colour.array as Float32Array;
    for (let k = 0; k < RING_STEPS; k++) {
      for (let c = 0; c < 4; c++) {
        // Round from the far end of the step first, so the face looks up.
        const angle = ((k + (c === 0 || c === 3 ? 1 : 0)) / RING_STEPS) * Math.PI * 2;
        const radius = shown ? CAPTURE_RADIUS - (c < 2 ? 0 : 0.3) : 0;
        const vertex = n / 3;
        at3[n++] = FLAG.x + Math.cos(angle) * radius;
        at3[n++] = 0.06;
        at3[n++] = FLAG.z + Math.sin(angle) * radius;
        colours[vertex * 3] = ringColour.r;
        colours[vertex * 3 + 1] = ringColour.g;
        colours[vertex * 3 + 2] = ringColour.b;
      }
    }
    upload(colour);
    ringShown = hex;
  }

  wave();
  swing();
  ring(-1);

  return {
    meshes: [mesh],
    /** One frame: the flag waves, the boom swings and the ring takes the colour of the fight. */
    update(mission: MissionStatus | null, x: number, z: number, seconds: number) {
      wind += seconds;
      // A story starts with the gate shut.
      if (mission && !story) lift = 0;
      story = !!mission;
      const shut = mission?.phase === 'breach' && Math.hypot(x - GATE.x, z - GATE.z) > OPENS_AT;
      const goal = shut ? 0 : LIFTED;
      lift += Math.sign(goal - lift) * Math.min(Math.abs(goal - lift), SWING * seconds);
      if (lift !== drawnLift) swing();
      const hex = !mission
        ? -1
        : mission.progress >= 1
          ? RING_COLOURS.taken
          : mission.contested
            ? RING_COLOURS.contested
            : mission.holding
              ? RING_COLOURS.taking
              : RING_COLOURS.idle;
      if (hex !== ringShown) ring(hex);
      wave();
      upload(position);
    },
  };
}

export type OutpostScenery = ReturnType<typeof createOutpostScenery>;