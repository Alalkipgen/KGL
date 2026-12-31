/**
 * The South Checkpoint's own scenery, in both Graphics Modes: the yard, booth, gantry and sign, the barbed
 * wire, the flag on its pole, the boom gate and the Capture Ring. It is all one mesh, to spare draw calls;
 * only the flag, boom and ring at its end are moved and uploaded again, without making garbage. The towers,
 * crates and trees are drawn here only where no real model stands in for them, and in Classic the town's
 * cover goes into the same mesh.
 */
import type { BufferGeometry } from 'three';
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
import {
  atlas,
  BRICK,
  cloth,
  CREAM,
  DARK,
  DIRT,
  FAR_COMPOUND,
  flag,
  GREY,
  ring,
  RED,
  sceneryMesh,
  SIGN,
  soup,
  STEEL,
  towerStandIn,
  treeStandIn,
  type P,
} from './soup';

/** Radians the boom lifts to when open, and how fast it swings. */
const LIFTED = 1.4;
const SWING = 1.6;
/** The boom lifts as the player comes this close to the gate. */
const OPENS_AT = 6;
const RING_COLOURS = { idle: 0xf09c3c, taking: 0x4fa3e0, contested: 0xd0433a, taken: 0x5bbf5b };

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

  flag(fixed, FLAG.x, FLAG.z, TURN.south);

  // The boom's posts.
  block(BOOM.u, BOOM.v, 0, 1.15, 0.6, 0.6, RED);
  block(BOOM.rest, BOOM.v, 0, 0.92, 0.18, 0.18, STEEL);

  if (towers) for (const tower of TOWERS) towerStandIn(fixed, tower, TOWER);
  if (crates) {
    const { length, width, top } = CRATE;
    for (const { x, z, turn } of CRATES) fixed.box(x, top / 2, z, length / 2, top / 2, width / 2, turn, 0x6b7a4a);
  }
  if (trees) for (const tree of TREES) treeStandIn(fixed, tree);

  if (cover) fixed.append(cover);

  // The moving part, last: the flag's cloth, the boom and the ring, laid out once and then only moved.
  const pole = toWorld(0, 0);
  const east = toWorld(1, 0);
  const clothStart = fixed.count();
  // The flag flies east from the pole.
  const wave = cloth(fixed, FLAG.x, FLAG.z, east.x - pole.x, east.z - pole.z);
  const boomStart = fixed.count();
  const flat: P[] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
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
  const drawRing = ring(fixed, FLAG.x, FLAG.z, CAPTURE_RADIUS);

  // prettier-ignore
  const sign = atlas('TAMU SOUTH CHECKPOINT · STOP', '#7a2c2c', 'တမူးမြို့အဝင် စစ်ဆေးရေးဂိတ် · ရပ်');
  const { mesh, position, colour, upload } = sceneryMesh(fixed, sign, hd, clothStart);
  // It holds the flag and boom as they move, and the compound is where the story is fought.
  mesh.frustumCulled = false;
  const at3 = position.array as Float32Array;
  let lift = LIFTED;
  let drawnLift = -1;
  let ringShown = -1;
  let wind = 0;
  let story = false;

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

  function paintRing(hex: number) {
    drawRing(at3, colour.array as Float32Array, hex);
    upload(colour);
    ringShown = hex;
  }

  wave(at3, wind);
  swing();
  paintRing(-1);

  return {
    meshes: [mesh],
    /**
     * One frame: the flag waves, the boom swings and the ring takes the colour of the fight. Far from the
     * player only the boom and ring are uploaded, when they change. The mesh stays visible: in Classic it
     * holds the town's cover.
     */
    update(mission: MissionStatus | null, x: number, z: number, seconds: number) {
      wind += seconds;
      const near = Math.hypot(x - FLAG.x, z - FLAG.z) <= FAR_COMPOUND;
      mesh.castShadow = hd && near;
      const here = mission?.story === 'outpost' ? mission : null;
      // The Outpost story starts with the gate shut.
      if (here && !story) lift = 0;
      story = !!here;
      const shut = here?.phase === 'breach' && Math.hypot(x - GATE.x, z - GATE.z) > OPENS_AT;
      const goal = shut ? 0 : LIFTED;
      lift += Math.sign(goal - lift) * Math.min(Math.abs(goal - lift), SWING * seconds);
      let moved = near;
      if (lift !== drawnLift) {
        swing();
        moved = true;
      }
      const hex = !here
        ? -1
        : here.progress >= 1
          ? RING_COLOURS.taken
          : here.contested
            ? RING_COLOURS.contested
            : here.holding
              ? RING_COLOURS.taking
              : RING_COLOURS.idle;
      if (hex !== ringShown) {
        paintRing(hex);
        moved = true;
      }
      if (near) wave(at3, wind);
      if (moved) upload(position);
    },
  };
}

export type OutpostScenery = ReturnType<typeof createOutpostScenery>;