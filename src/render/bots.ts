/** Bots as two instanced meshes, bodies and legs: low-poly figures with no insignia. */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Euler,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  type Object3D,
  Quaternion,
  Vector3,
} from 'three';
import { MAX_BOTS, type Bot } from '../sim/combat';
import { CUBE, FACE_LIGHT } from './batch';
import type { Pose } from './poses';

/** Half sizes, centre and colour of one box. */
export type Part = [w: number, h: number, d: number, x: number, y: number, z: number, colour: number];

/** Boxes merged into one geometry, lit by face; sizes are full widths. */
export function boxes(parts: readonly Part[]): BufferGeometry {
  const positions = new Float32Array(parts.length * 24 * 3);
  const colours = new Float32Array(parts.length * 24 * 3);
  const index: number[] = [];
  const colour = new Color();
  parts.forEach(([w, h, d, x, y, z, hex], p) => {
    colour.setHex(hex);
    for (let v = 0; v < 24; v++) {
      const [ux, uy, uz] = CUBE[v];
      const at = (p * 24 + v) * 3;
      positions.set([x + (ux * w) / 2, y + (uy * h) / 2, z + (uz * d) / 2], at);
      const light = FACE_LIGHT[Math.floor(v / 4)];
      colours.set([colour.r * light, colour.g * light, colour.b * light], at);
    }
    for (let face = 0; face < 6; face++) {
      const first = p * 24 + face * 4;
      index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('color', new BufferAttribute(colours, 3));
  geometry.setIndex(index);
  return geometry;
}

const CLOTH = 0x454a52;
const VEST = 0x2c2f35;
const SKIN = 0xa57a58;
const ACCENT = 0xd9601f;
const METAL = 0x1d1e20;

/** Feet at the origin, facing −z. */
// prettier-ignore
const BODY: Part[] = [
  [0.46, 0.6, 0.28, 0, 1.17, 0, CLOTH],
  [0.5, 0.36, 0.32, 0, 1.22, 0, VEST],
  [0.42, 0.16, 0.28, 0, 0.82, 0, VEST],
  [0.26, 0.28, 0.26, 0, 1.63, 0, SKIN],
  [0.3, 0.1, 0.3, 0, 1.78, 0, VEST],
  [0.31, 0.07, 0.31, 0, 1.72, 0, ACCENT],
  [0.32, 0.12, 0.1, 0, 1.46, -0.12, ACCENT],
  [0.34, 0.4, 0.14, 0, 1.2, 0.22, VEST],
  [0.13, 0.36, 0.15, -0.31, 1.27, -0.02, CLOTH],
  [0.13, 0.36, 0.15, 0.31, 1.27, -0.02, CLOTH],
  [0.11, 0.11, 0.38, 0.25, 1.12, -0.2, SKIN],
  [0.11, 0.11, 0.42, -0.14, 1.15, -0.34, SKIN],
  [0.07, 0.1, 0.62, 0.08, 1.2, -0.42, METAL],
  [0.05, 0.18, 0.07, 0.08, 1.08, -0.38, METAL],
];

/** A leg hanging from its hip at the origin. */
// prettier-ignore
const LEG: Part[] = [
  [0.17, 0.68, 0.2, 0, -0.34, 0, CLOTH],
  [0.19, 0.14, 0.28, 0, -0.73, -0.04, METAL],
];

/** Draws the Bots of a fight. */
export interface BotFigures {
  meshes: Object3D[];
  update(bots: readonly Bot[], seconds: number, camera?: Pose): void;
}

/** Tints and sizes of the BOT_KINDS: rifle, rusher, heavy and marksman. */
export const KIND_TINTS = [
  new Color(1, 1, 1),
  new Color(1.5, 0.75, 0.6),
  new Color(0.75, 0.85, 1.3),
  new Color(0.75, 1.25, 0.65),
];
export const KIND_SIZES = [1, 0.95, 1.16, 1];

export function createBots(): BotFigures {
  const material = new MeshBasicMaterial({ vertexColors: true });
  const body = new InstancedMesh(boxes(BODY), material, MAX_BOTS);
  const legs = new InstancedMesh(boxes(LEG), material, MAX_BOTS * 2);
  for (const mesh of [body, legs]) {
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    for (let i = 0; i < mesh.instanceMatrix.count; i++) mesh.setColorAt(i, KIND_TINTS[0]);
  }
  const world = new Matrix4();
  const local = new Matrix4();
  const turn = new Quaternion();
  const tilt = new Quaternion();
  const euler = new Euler();
  const at = new Vector3();
  const size = new Vector3();
  const UP = new Vector3(0, 1, 0);
  const RIGHT = new Vector3(1, 0, 0);

  return {
    meshes: [body, legs],
    update(bots: readonly Bot[]) {
      let n = 0;
      for (let i = 0; i < bots.length; i++) {
        const bot = bots[i];
        if (!bot.alive && bot.dying < 0) continue;
        const scale = KIND_SIZES[bot.kind];
        // A dead bot topples backwards, then sinks.
        const fall = bot.alive ? 0 : Math.min(Math.PI / 2, bot.dying * 5);
        const sink = bot.alive ? 0 : Math.max(0, bot.dying - 1.3) * 0.7;
        turn.setFromAxisAngle(UP, bot.yaw);
        turn.multiply(tilt.setFromAxisAngle(RIGHT, fall));
        at.set(bot.x, 0.1 * (fall / (Math.PI / 2)) - sink, bot.z);
        world.compose(at, turn, size.set(scale, scale, scale));
        body.setMatrixAt(n, world);
        body.setColorAt(n, KIND_TINTS[bot.kind]);
        const swing = bot.alive ? Math.sin(bot.stride * 3.6) * 0.65 : 0;
        for (let side = 0; side < 2; side++) {
          euler.set(side ? swing : -swing, 0, 0);
          local.makeRotationFromEuler(euler);
          local.setPosition(side ? 0.12 : -0.12, 0.8, 0);
          legs.setMatrixAt(n * 2 + side, local.premultiply(world));
          legs.setColorAt(n * 2 + side, KIND_TINTS[bot.kind]);
        }
        n++;
      }
      body.count = n;
      legs.count = n * 2;
      body.visible = legs.visible = n > 0;
      body.instanceMatrix.needsUpdate = legs.instanceMatrix.needsUpdate = true;
      body.instanceColor!.needsUpdate = legs.instanceColor!.needsUpdate = true;
    },
  };
}
