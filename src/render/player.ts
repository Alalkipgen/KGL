/**
 * The player as seen from behind in third person: a Character Figure with the Weapon held, one mesh for the
 * body and one instanced pair of legs, so it costs two draw calls. Standing, crouching, lying down,
 * walking, peeking and falling; no insignia.
 */
import { BufferGeometry, Matrix4, Mesh, Vector3, type Object3D } from 'three';
import { CROUCH_EYE, EYE_HEIGHT, LEAN, PRONE_EYE } from '../sim/sim-loop';
import { WEAPONS } from '../sim/weapons';
import type { Part } from './bots';
import {
  bodyShapes,
  createInstances,
  figureMaterial,
  legGeometry,
  type Arms,
  type BlobShadows,
  type Outfit,
} from './figure';
import { HAND_SKIN, HAND_SLEEVE, MODELS } from './viewmodel';

/** Colours unlike any Bot's, so the player's own back is never taken for one. */
export const OUTFIT: Outfit = {
  jacket: 0x2f7276,
  pants: 0x4e566a,
  boot: 0x4a3a2c,
  pack: 0x8a6a3e,
  flap: 0x6e5230,
  hair: 0x2b2018,
  skin: 0xa57a58,
};

const HIP = 0.8;
/** Where the hands hold the Weapon, from the feet. */
const GRIP = { x: 0.23, y: 1.34, z: -0.24 };
/** Lying down: metres the hips sit behind the eye, and where the Weapon rests, level on the ground. */
const PRONE_BACK = 0.3;
const PRONE_HIP = 0.2;
const REST = { x: 0.22, y: 0.24, z: -0.55 };
/** Stride metres to radians of the walk cycle. */
const PACE = 3.6;

/** A Weapon's boxes without its first-person hands: the figure has its own. */
const gun = (name: string): Part[] =>
  MODELS[name].parts.filter(([, , , , , , colour]) => colour !== HAND_SKIN && colour !== HAND_SLEEVE);

export const held = (name: string): Part[] =>
  gun(name).map(([w, h, d, x, y, z, colour]) => [w, h, d, x + GRIP.x, y + GRIP.y, z + GRIP.z, colour]);

/** The Weapon turned so that, with the body tipped flat, it points level along the ground. */
const resting = (name: string): Part[] =>
  gun(name).map(([w, h, d, x, y, z, colour]) => [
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
  /** Where the other hand holds this one, when the model in use says. */
  fore?: readonly [number, number, number];
  /** The Weapon is not in the hands, as a set down Mortar is not. */
  empty?: boolean;
  /** The Weapon is holstered: the arms hang and swing free. */
  unarmed?: boolean;
  /** The player is down. */
  down: boolean;
  /** Where the eyes point, radians up, and whether the Weapon is raised to shoot; the HD soldier's. */
  pitch?: number;
  aim?: boolean;
  /** A shot went off since the last frame, for the recoil kick. */
  fired?: boolean;
  /** Sets a squadmate's breathing and glances apart from the others'; the HD soldier's. */
  seed?: number;
  /** Nothing to do: the HD soldier glances about. */
  idle?: boolean;
}

/** The player's own body and Weapon as seen in third person: the Player Figure, or the HD soldier. */
export interface PlayerModel {
  meshes: Object3D[];
  hide(): void;
  update(pose: PlayerPose, seconds: number): void;
}

function body(arms: Arms, parts: Part[] = []): BufferGeometry {
  const shapes = bodyShapes(OUTFIT, arms);
  for (const [w, h, d, x, y, z, colour] of parts) shapes.box([w, h, d], [x, y, z], colour);
  return shapes.geometry();
}

export function createPlayerModel(shadows: BlobShadows): PlayerModel {
  const { material, armSwing } = figureMaterial();
  const armed = WEAPONS.map((w) => body('aim', held(w.name)));
  const flat = WEAPONS.map((w) => body('prone', resting(w.name)));
  const bare = body('hang');
  const bareFlat = body('prone');
  const torso = new Mesh(bare, material);
  const legs = createInstances(legGeometry(OUTFIT), material, 2);
  for (const mesh of [torso, legs.mesh]) {
    mesh.frustumCulled = false;
    mesh.visible = false;
  }
  torso.matrixAutoUpdate = false;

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
    meshes: [torso, legs.mesh],
    hide() {
      torso.visible = legs.mesh.visible = false;
      shadows.set(0, 0, 0, 0);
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
      const tip = mix(-0.35 * crouch, -Math.PI / 2, prone);
      const phase = stride * PACE;
      const bob = -Math.abs(Math.sin(phase)) * 0.035 * pace * (1 - prone);

      root.makeRotationY(p.yaw).setPosition(p.x, rise + bob, p.z);
      if (fall) root.multiply(step.makeRotationX(fall));

      part.makeTranslation(p.lean * 0.35, hip, back);
      part.multiply(step.makeRotationZ((-p.lean / LEAN) * 0.3));
      part.multiply(step.makeRotationY(Math.sin(phase) * 0.07 * pace * (1 - prone)));
      part.multiply(step.makeRotationX(tip));
      part.multiply(step.makeTranslation(0, -HIP, 0));
      const lying = prone > 0.5;
      torso.geometry = p.weapon < 0 ? (lying ? bareFlat : bare) : (lying ? flat : armed)[p.weapon];
      torso.matrix.multiplyMatrices(root, part);
      torso.matrixWorldNeedsUpdate = true;

      const swing = Math.sin(phase) * 0.55 * pace * (1 - 0.6 * crouch);
      armSwing.value = -swing * 0.75;
      for (let side = 0; side < 2; side++) {
        const way = side ? -1 : 1;
        // The knee bends as its leg comes forward. Crouching, one knee is up and one down; lying down,
        // both legs trail straight behind.
        let angle = swing * way;
        let bend = 0.06 + Math.max(0, Math.cos(phase) * way) * 0.95 * pace;
        angle = mix(angle, side ? -0.2 + angle * 0.5 : 1.45 + angle * 0.5, crouch);
        bend = mix(bend, side ? 1.7 : 1.45, crouch);
        if (rise > 0) bend += Math.min(0.7, rise * 2) * (side ? 1 : 0.5);
        angle = mix(angle, -Math.PI / 2, prone);
        bend = mix(bend, 0, prone);
        // Lying down, the legs are drawn short, flat and apart, so they do not fill the near view.
        part.makeTranslation(side ? 0.11 : -0.11, hip, back);
        part.multiply(step.makeRotationY(0.16 * way * -prone));
        part.multiply(step.makeRotationX(angle));
        part.scale(size.set(1, mix(1, 0.75, prone), mix(1, 0.6, prone)));
        legs.mesh.setMatrixAt(side, step.multiplyMatrices(root, part));
        legs.bend.setX(side, bend);
      }
      legs.mesh.instanceMatrix.needsUpdate = true;
      legs.bend.needsUpdate = true;
      shadows.set(0, p.x, p.z, mix(1, 1.6, prone) * clamp(1 - rise * 0.6));
      torso.visible = legs.mesh.visible = true;
    },
  };
}
