/** Bots as two instanced meshes, bodies and legs: Character Figures with no insignia. */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Euler,
  Matrix4,
  type Object3D,
  Quaternion,
  Vector3,
} from 'three';
import { MAX_BOTS, type Bot } from '../sim/combat';
import { CUBE, FACE_LIGHT } from './batch';
import {
  bodyShapes,
  createInstances,
  figureMaterial,
  legGeometry,
  type BlobShadows,
  type Outfit,
} from './figure';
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

const CLOTH = 0x4a505a;
const VEST = 0x2c2f35;
const METAL = 0x1d1e20;
const WOOD = 0x6b4424;

const OUTFIT: Outfit = {
  jacket: CLOTH,
  pants: 0x41454d,
  boot: 0x1f1d1b,
  pack: VEST,
  flap: VEST,
  hair: 0x1c1612,
  skin: 0xa57a58,
  vest: VEST,
  cap: VEST,
  accent: 0xd9601f,
  tinted: true,
};

/** The Bot's long gun, from the feet. */
// prettier-ignore
const GUN: Part[] = [
  [0.06, 0.1, 0.46, 0.16, 1.32, -0.36, METAL],
  [0.03, 0.03, 0.3, 0.14, 1.34, -0.72, METAL],
  [0.05, 0.16, 0.06, 0.16, 1.2, -0.42, METAL],
  [0.055, 0.09, 0.2, 0.19, 1.3, -0.06, WOOD],
];

/** Draws the Bots of a fight. */
export interface BotFigures {
  meshes: Object3D[];
  update(bots: readonly Bot[], seconds: number, camera?: Pose): void;
}

/** Tints and sizes of the BOT_KINDS: rifle, rusher, heavy and marksman. */
export const KIND_TINTS = [
  new Color(1, 1, 1),
  new Color(1.9, 0.75, 0.55),
  new Color(0.75, 0.85, 1.45),
  new Color(0.8, 1.35, 0.65),
];
export const KIND_SIZES = [1, 0.95, 1.16, 1];
/** Stride metres to radians of the walk cycle. */
const PACE = 3.6;

export function createBots(shadows: BlobShadows): BotFigures {
  const { material } = figureMaterial();
  const shapes = bodyShapes(OUTFIT, 'aim');
  for (const [w, h, d, x, y, z, colour] of GUN) shapes.box([w, h, d], [x, y, z], colour);
  const body = createInstances(shapes.geometry(), material, MAX_BOTS);
  const legs = createInstances(legGeometry(OUTFIT), material, MAX_BOTS * 2);
  for (const { mesh } of [body, legs]) {
    mesh.frustumCulled = false;
    mesh.count = 0;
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
    meshes: [body.mesh, legs.mesh],
    update(bots: readonly Bot[]) {
      let n = 0;
      for (let i = 0; i < bots.length; i++) {
        const bot = bots[i];
        if (!bot.alive && bot.dying < 0) {
          shadows.set(i + 1, 0, 0, 0);
          continue;
        }
        const scale = KIND_SIZES[bot.kind];
        const tint = KIND_TINTS[bot.kind];
        // A dead bot topples backwards, then sinks.
        const fall = bot.alive ? 0 : Math.min(Math.PI / 2, bot.dying * 5);
        const sink = bot.alive ? 0 : Math.max(0, bot.dying - 1.3) * 0.7;
        const phase = bot.stride * PACE;
        const bob = bot.alive ? -Math.abs(Math.sin(phase)) * 0.035 : 0;
        turn.setFromAxisAngle(UP, bot.yaw);
        turn.multiply(tilt.setFromAxisAngle(RIGHT, fall));
        at.set(bot.x, bob + 0.1 * (fall / (Math.PI / 2)) - sink, bot.z);
        world.compose(at, turn, size.set(scale, scale, scale));
        body.mesh.setMatrixAt(n, world);
        body.tint.setXYZ(n, tint.r, tint.g, tint.b);
        shadows.set(i + 1, bot.x, bot.z, sink > 0 ? 0 : scale);
        const swing = bot.alive ? Math.sin(phase) * 0.6 : 0;
        for (let side = 0; side < 2; side++) {
          const way = side ? 1 : -1;
          euler.set(swing * way, 0, 0);
          local.makeRotationFromEuler(euler);
          local.setPosition(side ? 0.11 : -0.11, 0.8, 0);
          legs.mesh.setMatrixAt(n * 2 + side, local.premultiply(world));
          legs.bend.setX(n * 2 + side, bot.alive ? 0.06 + Math.max(0, Math.cos(phase) * way) : 0);
          legs.tint.setXYZ(n * 2 + side, tint.r, tint.g, tint.b);
        }
        n++;
      }
      body.mesh.count = n;
      legs.mesh.count = n * 2;
      body.mesh.visible = legs.mesh.visible = n > 0;
      body.mesh.instanceMatrix.needsUpdate = legs.mesh.instanceMatrix.needsUpdate = true;
      body.tint.needsUpdate = legs.tint.needsUpdate = legs.bend.needsUpdate = true;
    },
  };
}
