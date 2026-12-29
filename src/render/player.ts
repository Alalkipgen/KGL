/**
 * The player as seen from behind in third person: one mesh for the body with the Weapon held, and an
 * instanced pair of legs, so it costs two draw calls. Standing, crouching, lying down, walking, peeking
 * and falling; no insignia.
 */
import {
  BufferGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Vector3,
  type Object3D,
} from 'three';
import { CROUCH_EYE, EYE_HEIGHT, LEAN, PRONE_EYE } from '../sim/sim-loop';
import { WEAPONS } from '../sim/weapons';
import { boxes, type Part } from './bots';
import { MODELS } from './viewmodel';

// Colours unlike any Bot's, so the player's own back is never taken for one.
const JACKET = 0x2f6c70;
const PANTS = 0x4e566a;
const BOOT = 0x4a3a2c;
const PACK = 0x8a6a3e;
const FLAP = 0x6e5230;
const HAIR = 0x3b2b1d;
const SKIN = 0xa57a58;

/** Feet at the origin, facing −z; the hips are at HIP. */
// prettier-ignore
const BODY: Part[] = [
  [0.42, 0.56, 0.26, 0, 1.16, 0, JACKET],
  [0.4, 0.16, 0.27, 0, 0.84, 0, PANTS],
  [0.13, 0.1, 0.13, 0, 1.47, 0, SKIN],
  [0.22, 0.22, 0.22, 0, 1.61, 0, SKIN],
  [0.24, 0.12, 0.25, 0, 1.73, 0.01, HAIR],
  [0.23, 0.1, 0.05, 0, 1.66, 0.11, HAIR],
  [0.34, 0.42, 0.18, 0, 1.17, 0.21, PACK],
  [0.3, 0.12, 0.2, 0, 1.35, 0.22, FLAP],
  [0.07, 0.3, 0.02, -0.13, 1.2, -0.135, FLAP],
  [0.07, 0.3, 0.02, 0.13, 1.2, -0.135, FLAP],
  [0.13, 0.34, 0.15, -0.27, 1.25, -0.03, JACKET],
  [0.13, 0.34, 0.15, 0.29, 1.27, -0.03, JACKET],
];

/** A leg hanging from its hip at the origin, LEG_LENGTH long. */
// prettier-ignore
const LEG: Part[] = [
  [0.17, 0.66, 0.2, 0, -0.33, 0, PANTS],
  [0.19, 0.14, 0.28, 0, -0.73, -0.04, BOOT],
];
const HIP = 0.8;
const LEG_LENGTH = 0.8;
/** Where the hands hold the Weapon, from the feet. */
const GRIP = { x: 0.35, y: 1.36, z: -0.26 };
/** Lying down: metres the hips sit behind the eye, and where the Weapon rests, level on the ground. */
const PRONE_BACK = 0.3;
const PRONE_HIP = 0.2;
const REST = { x: 0.22, y: 0.24, z: -0.55 };

const held = (name: string): Part[] =>
  MODELS[name].parts.map(([w, h, d, x, y, z, colour]) => [
    w,
    h,
    d,
    x + GRIP.x,
    y + GRIP.y,
    z + GRIP.z,
    colour,
  ]);

/** The Weapon turned so that, with the body tipped flat, it points level along the ground. */
const resting = (name: string): Part[] =>
  MODELS[name].parts.map(([w, h, d, x, y, z, colour]) => [
    w,
    d,
    h,
    x + REST.x,
    PRONE_BACK + HIP - REST.z - z,
    y + REST.y - PRONE_HIP,
    colour,
  ]);

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export interface PlayerPose {
  x: number;
  z: number;
  yaw: number;
  /** Eye height: below standing crouched or lying down, above in a jump. */
  eye: number;
  lean: number;
  /** The Weapon held, or −1 for none. */
  weapon: number;
  /** The player is down. */
  down: boolean;
  /** Where the eyes point, radians up, and whether the Weapon is raised to shoot; the HD soldier's. */
  pitch?: number;
  aim?: boolean;
}

/** The player's own body and Weapon as seen in third person: the Player Figure, or the HD soldier. */
export interface PlayerModel {
  meshes: Object3D[];
  hide(): void;
  update(pose: PlayerPose, seconds: number): void;
}

export function createPlayerModel(): PlayerModel {
  const material = new MeshBasicMaterial({ vertexColors: true });
  const bodies: BufferGeometry[] = WEAPONS.map((w) => boxes([...BODY, ...held(w.name)]));
  const flat: BufferGeometry[] = WEAPONS.map((w) => boxes([...BODY, ...resting(w.name)]));
  const bare = boxes(BODY);
  const body = new Mesh(bare, material);
  const legs = new InstancedMesh(boxes(LEG), material, 2);
  legs.instanceMatrix.setUsage(DynamicDrawUsage);
  for (const mesh of [body, legs]) {
    mesh.frustumCulled = false;
    mesh.visible = false;
  }
  body.matrixAutoUpdate = false;

  const root = new Matrix4();
  const part = new Matrix4();
  const step = new Matrix4();
  const size = new Vector3();
  let lastX = 0;
  let lastZ = 0;
  let stride = 0;
  let pace = 0;
  let fall = 0;

  return {
    meshes: [body, legs],
    hide() {
      body.visible = legs.visible = false;
    },
    update(p: PlayerPose, seconds: number) {
      const moved = Math.hypot(p.x - lastX, p.z - lastZ);
      lastX = p.x;
      lastZ = p.z;
      // A jump of more than a step is a new start, not walking.
      if (moved < 1) stride += moved;
      const speed = seconds > 0 && moved < 1 ? moved / seconds : 0;
      pace += (clamp(speed / 3) - pace) * Math.min(1, seconds * 10);
      fall = p.down ? Math.min(Math.PI / 2, fall + seconds * 5) : 0;

      const crouch = clamp((EYE_HEIGHT - p.eye) / (EYE_HEIGHT - CROUCH_EYE));
      const prone = clamp((CROUCH_EYE - p.eye) / (CROUCH_EYE - PRONE_EYE));
      const rise = Math.max(0, p.eye - EYE_HEIGHT);
      const hip = mix(mix(HIP, 0.45, crouch), PRONE_HIP, prone);
      // Lying down, the hips sit behind the spot the eye is over.
      const back = mix(mix(0, 0.05, crouch), PRONE_BACK, prone);
      const bend = mix(-0.45 * crouch, -Math.PI / 2, prone);

      root.makeRotationY(p.yaw).setPosition(p.x, rise, p.z);
      if (fall) root.multiply(step.makeRotationX(fall));

      part.makeTranslation(p.lean * 0.35, hip, back);
      part.multiply(step.makeRotationZ((-p.lean / LEAN) * 0.3));
      part.multiply(step.makeRotationX(bend));
      part.multiply(step.makeTranslation(0, -HIP, 0));
      body.geometry = p.weapon < 0 ? bare : (prone > 0.5 ? flat : bodies)[p.weapon];
      body.matrix.multiplyMatrices(root, part);
      body.matrixWorldNeedsUpdate = true;

      const swing = Math.sin(stride * 3.6) * 0.6 * pace;
      for (let side = 0; side < 2; side++) {
        const way = side ? -1 : 1;
        // Crouching, one foot is forward and one back; lying down, both trail behind.
        const angle = mix(swing * way + 0.8 * crouch * way, -Math.PI / 2, prone);
        const reach = hip / Math.max(0.3, Math.cos(0.8 * crouch));
        // Lying down, the legs are drawn short, flat and apart, so they do not fill the near view.
        const length = mix(Math.min(1, reach / LEG_LENGTH), 0.75, prone);
        part.makeTranslation(side ? 0.12 : -0.12, hip, back);
        part.multiply(step.makeRotationY(0.16 * way * -prone));
        part.multiply(step.makeRotationX(angle));
        part.scale(size.set(1, length, mix(1, 0.6, prone)));
        legs.setMatrixAt(side, step.multiplyMatrices(root, part));
      }
      legs.instanceMatrix.needsUpdate = true;
      body.visible = legs.visible = true;
    },
  };
}
