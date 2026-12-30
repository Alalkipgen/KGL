/**
 * The Weapon in the player's hands: one box model per Weapon, drawn over the world with its own camera,
 * with recoil, reload, switch, swing and walking bob.
 */
import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PointLight,
  Scene,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { magnification, type Combat } from '../sim/combat';
import { EVENT, type CombatEvent } from '../sim/events';
import { WEAPONS } from '../sim/weapons';
import { boxes, type Part } from './bots';
import type { Rack, View } from './hd/arsenal';
import { muzzleFlame } from './muzzle-flame';

const METAL = 0x2a2c30;
const DARK = 0x18191c;
const POLY = 0x3d4044;
const STEEL = 0x8e949a;
const WOOD = 0x7b4a24;
const DARK_WOOD = 0x5b341a;
const TAN = 0x8b7a58;
const OLIVE = 0x50583a;
export const HAND_SKIN = 0xa57a58;
export const HAND_SLEEVE = 0x3b4047;
const BRASS = 0xb08a3c;

/** Trigger hand and forearm, at the grip. */
const RIGHT_HAND: Part[] = [
  [0.056, 0.064, 0.08, 0.004, -0.055, 0.035, HAND_SKIN],
  [0.06, 0.06, 0.13, 0.026, -0.08, 0.135, HAND_SKIN],
  [0.074, 0.074, 0.18, 0.052, -0.11, 0.27, HAND_SLEEVE],
];

/** The other hand under the front of a long gun, at `z`. */
const leftHand = (z: number, y = -0.012): Part[] => [
  [0.068, 0.046, 0.075, -0.012, y, z, HAND_SKIN],
  [0.055, 0.055, 0.1, -0.06, y - 0.045, z + 0.075, HAND_SKIN],
  [0.068, 0.068, 0.16, -0.12, y - 0.09, z + 0.17, HAND_SLEEVE],
];

/** Each Weapon in metres, pointing along −z from the grip, and where its muzzle is. */
// prettier-ignore
export const MODELS: Record<string, { parts: Part[]; muzzle: [number, number] }> = {
  Knife: { muzzle: [0.06, -0.3], parts: [
    [0.01, 0.048, 0.22, 0, 0.055, -0.17, STEEL],
    [0.01, 0.03, 0.05, 0, 0.064, -0.3, STEEL],
    [0.03, 0.078, 0.018, 0, 0.045, -0.05, DARK],
    [0.034, 0.042, 0.11, 0, 0.035, 0.015, DARK_WOOD],
    ...RIGHT_HAND,
  ] },
  Pistol: { muzzle: [0.045, -0.2], parts: [
    [0.048, 0.056, 0.2, 0, 0.045, -0.075, METAL],
    [0.044, 0.028, 0.15, 0, 0.006, -0.055, DARK],
    [0.044, 0.11, 0.06, 0, -0.05, 0.022, POLY],
    [0.008, 0.014, 0.012, 0, 0.078, -0.165, DARK],
    [0.022, 0.014, 0.012, 0, 0.078, 0.015, DARK],
    ...RIGHT_HAND,
  ] },
  Magnum: { muzzle: [0.055, -0.3], parts: [
    [0.036, 0.042, 0.23, 0, 0.055, -0.17, STEEL],
    [0.014, 0.016, 0.23, 0, 0.085, -0.17, STEEL],
    [0.072, 0.072, 0.078, 0, 0.038, -0.025, STEEL],
    [0.046, 0.07, 0.07, 0, 0.035, 0.03, METAL],
    [0.044, 0.11, 0.06, 0, -0.045, 0.045, WOOD],
    ...RIGHT_HAND,
  ] },
  SMG: { muzzle: [0.045, -0.37], parts: [
    [0.062, 0.09, 0.3, 0, 0.022, -0.1, DARK],
    [0.026, 0.026, 0.11, 0, 0.045, -0.3, METAL],
    [0.036, 0.19, 0.055, 0, -0.11, -0.13, METAL],
    [0.04, 0.09, 0.05, 0, -0.06, 0.02, POLY],
    [0.02, 0.03, 0.2, 0, 0.05, 0.15, METAL],
    [0.04, 0.09, 0.025, 0, 0.02, 0.25, DARK],
    [0.02, 0.04, 0.03, 0, 0.085, -0.2, DARK],
    ...RIGHT_HAND, ...leftHand(-0.23),
  ] },
  Shotgun: { muzzle: [0.052, -0.69], parts: [
    [0.036, 0.036, 0.62, 0, 0.052, -0.37, METAL],
    [0.03, 0.03, 0.5, 0, 0.014, -0.31, METAL],
    [0.062, 0.056, 0.16, 0, 0.014, -0.33, WOOD],
    [0.058, 0.084, 0.18, 0, 0.025, -0.01, DARK],
    [0.046, 0.086, 0.22, 0, -0.01, 0.18, WOOD],
    [0.012, 0.016, 0.012, 0, 0.078, -0.67, BRASS],
    ...RIGHT_HAND, ...leftHand(-0.34),
  ] },
  M4: { muzzle: [0.047, -0.62], parts: [
    [0.055, 0.084, 0.26, 0, 0.022, -0.08, DARK],
    [0.062, 0.064, 0.22, 0, 0.036, -0.32, POLY],
    [0.064, 0.008, 0.22, 0, 0.072, -0.32, DARK],
    [0.022, 0.022, 0.2, 0, 0.047, -0.52, METAL],
    [0.014, 0.075, 0.024, 0, 0.09, -0.46, DARK],
    [0.03, 0.035, 0.08, 0, 0.085, -0.01, DARK],
    [0.038, 0.15, 0.07, 0, -0.085, -0.13, METAL],
    [0.03, 0.03, 0.1, 0, 0.03, 0.09, METAL],
    [0.046, 0.1, 0.12, 0, 0.005, 0.18, POLY],
    [0.04, 0.09, 0.048, 0, -0.06, 0.025, DARK],
    ...RIGHT_HAND, ...leftHand(-0.32),
  ] },
  MK416: { muzzle: [0.047, -0.66], parts: [
    [0.058, 0.086, 0.26, 0, 0.022, -0.08, METAL],
    [0.064, 0.072, 0.27, 0, 0.036, -0.345, TAN],
    [0.022, 0.01, 0.5, 0, 0.078, -0.23, DARK],
    [0.028, 0.028, 0.18, 0, 0.047, -0.57, DARK],
    [0.05, 0.05, 0.07, 0, 0.11, -0.08, DARK],
    [0.03, 0.03, 0.074, 0, 0.11, -0.08, 0x3b1414],
    [0.04, 0.16, 0.072, 0, -0.09, -0.135, TAN],
    [0.05, 0.1, 0.17, 0, 0.005, 0.16, TAN],
    [0.04, 0.09, 0.048, 0, -0.06, 0.025, DARK],
    ...RIGHT_HAND, ...leftHand(-0.34),
  ] },
  AK: { muzzle: [0.047, -0.66], parts: [
    [0.056, 0.076, 0.27, 0, 0.022, -0.07, METAL],
    [0.052, 0.02, 0.24, 0, 0.068, -0.06, DARK],
    [0.062, 0.052, 0.18, 0, 0.022, -0.3, WOOD],
    [0.034, 0.026, 0.18, 0, 0.066, -0.3, WOOD],
    [0.022, 0.022, 0.28, 0, 0.047, -0.52, METAL],
    [0.012, 0.07, 0.022, 0, 0.085, -0.6, DARK],
    [0.04, 0.09, 0.075, 0, -0.06, -0.14, DARK],
    [0.04, 0.085, 0.07, 0, -0.13, -0.175, DARK],
    [0.046, 0.085, 0.23, 0, -0.012, 0.17, WOOD],
    [0.04, 0.09, 0.048, 0, -0.06, 0.02, DARK_WOOD],
    ...RIGHT_HAND, ...leftHand(-0.3),
  ] },
  'Type 81': { muzzle: [0.047, -0.7], parts: [
    [0.056, 0.078, 0.28, 0, 0.022, -0.08, DARK],
    [0.062, 0.058, 0.2, 0, 0.026, -0.32, DARK_WOOD],
    [0.036, 0.028, 0.2, 0, 0.07, -0.32, DARK_WOOD],
    [0.022, 0.022, 0.3, 0, 0.047, -0.55, METAL],
    [0.032, 0.032, 0.05, 0, 0.047, -0.68, DARK],
    [0.012, 0.075, 0.022, 0, 0.09, -0.58, DARK],
    [0.01, 0.01, 0.24, 0.022, 0.012, -0.5, METAL],
    [0.04, 0.09, 0.075, 0, -0.06, -0.14, METAL],
    [0.04, 0.075, 0.07, 0, -0.125, -0.165, METAL],
    [0.046, 0.09, 0.22, 0, -0.012, 0.17, DARK_WOOD],
    [0.04, 0.09, 0.048, 0, -0.06, 0.02, DARK],
    ...RIGHT_HAND, ...leftHand(-0.32),
  ] },
  G3: { muzzle: [0.047, -0.72], parts: [
    [0.06, 0.082, 0.34, 0, 0.025, -0.1, DARK],
    [0.068, 0.072, 0.2, 0, 0.022, -0.37, OLIVE],
    [0.032, 0.032, 0.24, 0, 0.078, -0.38, METAL],
    [0.022, 0.022, 0.24, 0, 0.047, -0.58, METAL],
    [0.03, 0.05, 0.03, 0, 0.1, -0.5, DARK],
    [0.03, 0.035, 0.06, 0, 0.085, 0.02, DARK],
    [0.04, 0.13, 0.082, 0, -0.072, -0.13, METAL],
    [0.052, 0.09, 0.23, 0, -0.002, 0.18, OLIVE],
    [0.04, 0.095, 0.05, 0, -0.06, 0.02, OLIVE],
    ...RIGHT_HAND, ...leftHand(-0.36),
  ] },
  LMG: { muzzle: [0.05, -0.74], parts: [
    [0.072, 0.1, 0.36, 0, 0.022, -0.1, METAL],
    [0.05, 0.02, 0.3, 0, 0.083, -0.1, DARK],
    [0.12, 0.13, 0.14, -0.05, -0.085, -0.11, OLIVE],
    [0.066, 0.05, 0.16, 0, 0.03, -0.35, DARK],
    [0.028, 0.028, 0.32, 0, 0.05, -0.58, METAL],
    [0.012, 0.012, 0.2, 0.02, 0.015, -0.55, DARK],
    [0.012, 0.012, 0.2, -0.02, 0.015, -0.55, DARK],
    [0.012, 0.07, 0.024, 0, 0.1, -0.6, DARK],
    [0.05, 0.1, 0.22, 0, -0.005, 0.18, POLY],
    [0.04, 0.095, 0.05, 0, -0.06, 0.03, DARK],
    ...RIGHT_HAND, ...leftHand(-0.34, -0.02),
  ] },
  Sniper: { muzzle: [0.045, -0.86], parts: [
    [0.06, 0.08, 0.3, 0, 0.015, -0.08, TAN],
    [0.064, 0.055, 0.22, 0, 0.01, -0.34, TAN],
    [0.026, 0.026, 0.48, 0, 0.045, -0.6, METAL],
    [0.04, 0.04, 0.07, 0, 0.045, -0.84, DARK],
    [0.046, 0.046, 0.24, 0, 0.11, -0.09, DARK],
    [0.064, 0.064, 0.06, 0, 0.11, -0.22, DARK],
    [0.056, 0.056, 0.05, 0, 0.11, 0.04, DARK],
    [0.02, 0.025, 0.03, 0, 0.075, -0.02, METAL],
    [0.05, 0.02, 0.02, 0.045, 0.04, 0.02, STEEL],
    [0.052, 0.11, 0.24, 0, -0.012, 0.18, TAN],
    [0.04, 0.095, 0.05, 0, -0.06, 0.025, DARK],
    ...RIGHT_HAND, ...leftHand(-0.34, -0.03),
  ] },
  RPG: { muzzle: [0.06, -0.82], parts: [
    [0.084, 0.084, 0.74, 0, 0.07, -0.18, OLIVE],
    [0.1, 0.1, 0.2, 0, 0.07, -0.08, WOOD],
    [0.12, 0.12, 0.13, 0, 0.07, -0.61, DARK],
    [0.09, 0.09, 0.05, 0, 0.07, -0.7, OLIVE],
    [0.04, 0.04, 0.07, 0, 0.07, -0.76, OLIVE],
    [0.12, 0.12, 0.08, 0, 0.07, 0.2, OLIVE],
    [0.02, 0.06, 0.04, 0, 0.14, -0.2, DARK],
    [0.04, 0.09, 0.048, 0, -0.02, 0.03, DARK_WOOD],
    [0.036, 0.09, 0.044, 0, -0.02, -0.14, DARK_WOOD],
    ...RIGHT_HAND, ...leftHand(-0.15, -0.04),
  ] },
  Mortar: { muzzle: [0.1, -0.5], parts: [
    [0.11, 0.11, 0.2, 0, 0.0, -0.12, OLIVE],
    [0.1, 0.1, 0.2, 0, 0.04, -0.3, OLIVE],
    [0.092, 0.092, 0.1, 0, 0.07, -0.44, METAL],
    [0.13, 0.13, 0.05, 0, -0.02, 0.0, DARK],
    [0.014, 0.18, 0.014, 0.05, -0.08, -0.33, METAL],
    [0.014, 0.18, 0.014, -0.05, -0.08, -0.33, METAL],
    ...RIGHT_HAND, ...leftHand(-0.24, -0.05),
  ] },
};

/** A Weapon's 3D model for HD 3D: its muzzle, and where the other hand holds it, if it does. */
export interface GunModel {
  view?: View;
  geometry: BufferGeometry;
  muzzle: Vector3;
  fore?: readonly [number, number, number];
}

const HAND = new Set([HAND_SKIN, HAND_SLEEVE]);
/** Metres a second from which the Weapon is carried low and across, running. */
const SPRINT = 4.5;

const HIP = { x: 0.2, y: -0.21, z: -0.52 };
const SIGHTS = { x: 0, y: -0.155, z: -0.42 };

/** A muzzle flame pointing along −z, for the gun in hand. */
function flameShape(size: number): BufferGeometry {
  const positions: number[] = [];
  const colours: number[] = [];
  const index: number[] = [];
  muzzleFlame(
    (x, y, z, colour, alpha) => {
      positions.push(x, y, z);
      colours.push(colour.r, colour.g, colour.b, alpha);
      return positions.length / 3 - 1;
    },
    (a, b, c) => index.push(a, b, c),
    { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: -1, size, roll: 0 },
  );
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 4));
  geometry.setIndex(index);
  return geometry;
}

export function createViewModel() {
  const scene = new Scene();
  const camera = new PerspectiveCamera(55, 1, 0.02, 5);
  const rig = new Group();
  const material = new MeshBasicMaterial({ vertexColors: true });
  const models: Object3D[] = WEAPONS.map((w) => {
    const mesh = new Mesh(boxes(MODELS[w.name].parts), material);
    mesh.visible = false;
    mesh.frustumCulled = false;
    rig.add(mesh);
    return mesh;
  });
  // A burst of flame at the muzzle, painted over what is behind so it stays orange against the sky.
  const flash = new Mesh(
    flameShape(0.065),
    new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    }),
  );
  flash.visible = false;
  flash.frustumCulled = false;
  rig.add(flash);
  scene.add(rig);
  const muzzles = new Map<string, Vector3>();
  /** The muzzle's light on the gun and hands, in HD 3D. */
  let spark: PointLight | undefined;

  let shown = -1;
  let stowed = false;
  let kick = 0;
  let draw = 0;
  let swing = 0;
  let toss = 0;
  let flashFor = 0;
  let bob = 0;
  let sway = 0;
  let aimed = 0;
  let lastX = 0;
  let lastZ = 0;
  let sprint = 0;
  /** The owner's models, over the stand-ins: one mesh for whichever is shown. */
  const own = new Mesh();
  own.frustumCulled = false;
  own.visible = false;
  rig.add(own);
  let rack: Rack | undefined;
  /** The muzzle of each one that the view moves. */
  const placed = new Map<string, Vector3>();
  /** The hand boxes and stand-in of each Weapon once models are in use, and whose hands fit their model. */
  const parts: { hands: Mesh; standIn: Mesh }[] = [];
  const fitted = new Set<string>();
  const handsFor = (name: string, fore?: readonly [number, number, number]) => {
    const all = MODELS[name].parts.filter(([, , , , , , colour]) => HAND.has(colour));
    return boxes(all.length > RIGHT_HAND.length && fore ? [...RIGHT_HAND, ...leftHand(fore[2], fore[1])] : all);
  };

  return {
    scene,
    camera,
    /** Whether the last update left something to draw. */
    visible: false,
    /**
     * Draws the Weapons as models with lit hands: `custom`'s where it has one, else `guns`'. A Weapon with
     * neither keeps its boxes.
     */
    useModels(guns: ReadonlyMap<string, GunModel>, gunMaterial: Material, handMaterial: Material, custom?: Rack) {
      rack = custom;
      WEAPONS.forEach((w, i) => {
        const gun = guns.get(w.name);
        const hands = new Mesh(handsFor(w.name, gun?.fore), handMaterial);
        const standIn = gun
          ? new Mesh(gun.geometry, gunMaterial)
          : new Mesh(boxes(MODELS[w.name].parts.filter(([, , , , , , colour]) => !HAND.has(colour))), material);
        const group = new Group();
        for (const mesh of [hands, standIn]) {
          mesh.frustumCulled = false;
          group.add(mesh);
        }
        parts[i] = { hands, standIn };
        standIn.scale.setScalar(gun?.view?.scale ?? 1);
        standIn.position.fromArray(gun?.view?.at ?? [0, 0, 0]);
        group.visible = models[i].visible;
        rig.remove(models[i]);
        rig.add(group);
        models[i] = group;
        if (!gun) return;
        standIn.updateMatrix();
        muzzles.set(w.name, gun.view ? gun.muzzle.clone().applyMatrix4(standIn.matrix) : gun.muzzle);
      });
      // Bright enough for the core to bloom, and no brighter, or the tone mapping turns it white.
      (flash.material as MeshBasicMaterial).color.setScalar(1.4);
      spark = new PointLight(0xffaa44, 0, 3, 2);
      rig.add(spark);
    },
    /**
     * Where the muzzle of the gun in view appears in the world seen through `lens`, or false while no gun
     * with a barrel shows.
     */
    muzzleAt(lens: PerspectiveCamera, out: Vector3): boolean {
      const muzzle = muzzles.get(WEAPONS[shown]?.name);
      if (!this.visible || !muzzle || WEAPONS[shown].kind !== 'bullet') return false;
      rig.updateMatrixWorld(true);
      out.copy(muzzle).applyMatrix4(rig.matrixWorld);
      // The Weapon has a narrower lens than the world, so the same spot on screen is wider out there.
      const wider = Math.tan((lens.fov * Math.PI) / 360) / lens.zoom / Math.tan((camera.fov * Math.PI) / 360);
      out.x *= wider;
      out.y *= wider;
      lens.updateMatrixWorld();
      out.applyMatrix4(lens.matrixWorld);
      return true;
    },
    resize(aspect: number) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    },
    event(e: CombatEvent) {
      if (e.type === EVENT.shot) {
        const weapon = WEAPONS[e.value];
        kick = weapon.kind === 'bullet' ? Math.min(1, 0.35 + weapon.recoil * 40) : 1.4;
        flashFor = weapon.kind === 'mortar' ? 0 : 0.045;
        flash.rotation.z = (flash.rotation.z + 1.1) % Math.PI;
      } else if (e.type === EVENT.swing) swing = 1;
      else if (e.type === EVENT.throw) toss = 1;
    },
    hide() {
      this.visible = false;
    },
    update(state: Combat['state'], seconds: number, x: number, z: number) {
      const weapon = WEAPONS[state.weapon];
      if (state.weapon !== shown) {
        if (shown >= 0) models[shown].visible = false;
        shown = state.weapon;
        models[shown].visible = true;
        draw = 1;
        kick = swing = flashFor = 0;
      }
      // Drawn again from its holster, the Weapon comes up as on a switch.
      if (stowed && !state.holstered) draw = 1;
      stowed = state.holstered;
      // A magnifying Scope takes over the screen, from behind the player's figure holds the Weapon, and
      // holstered there is none to hold.
      const playing = state.status !== 'off' && state.status !== 'over';
      this.visible = playing && !state.third && !stowed && magnification(state) < 2;
      const step = Math.hypot(x - lastX, z - lastZ);
      const moved = Math.min(0.4, step);
      // A jump of more than a step is a new start, not running.
      const running = step < 1 && step > SPRINT * seconds && !state.scoped && seconds > 0;
      sprint += ((running ? 1 : 0) - sprint) * Math.min(1, seconds * 8);
      lastX = x;
      lastZ = z;
      bob += moved * 2.4;
      sway += (Math.min(1, moved / Math.max(seconds, 1e-3) / 3) - sway) * Math.min(1, seconds * 8);
      aimed += ((state.scoped ? 1 : 0) - aimed) * Math.min(1, seconds * 14);
      kick = Math.max(0, kick - seconds * 9);
      draw = Math.max(0, draw - seconds * 4);
      swing = Math.max(0, swing - seconds * 3.5);
      toss = Math.max(0, toss - seconds * 2.2);
      flashFor = Math.max(0, flashFor - seconds);

      const reload = state.reloading
        ? Math.sin(Math.PI * Math.min(1, 1 - state.reloading / weapon.reload))
        : 0;
      const healing = state.healing ? 1 : 0;
      const slash = Math.sin(swing * Math.PI);
      const low = draw * 0.18 + reload * 0.07 + Math.sin(toss * Math.PI) * 0.16 + healing * 0.2;
      const calm = 1 - aimed * 0.8;
      const gun = this.visible ? rack?.(weapon.name) : undefined;
      own.visible = !!gun;
      const part = parts[shown];
      if (part) part.standIn.visible = !gun;
      if (gun) {
        own.geometry = gun.geometry;
        own.material = gun.material;
        const at = gun.view?.at;
        const turn = gun.view?.turn;
        own.scale.setScalar(gun.view?.scale ?? 1);
        own.position.set(at?.[0] ?? 0, at?.[1] ?? 0, at?.[2] ?? 0);
        own.rotation.set(turn?.[0] ?? 0, turn?.[1] ?? 0, turn?.[2] ?? 0);
        own.updateMatrix();
        if (gun.view) {
          let muzzle = placed.get(weapon.name);
          if (!muzzle) placed.set(weapon.name, (muzzle = new Vector3()));
          muzzles.set(weapon.name, muzzle.copy(gun.muzzle).applyMatrix4(own.matrix));
        } else muzzles.set(weapon.name, gun.muzzle);
        if (part && !fitted.has(weapon.name)) {
          fitted.add(weapon.name);
          part.hands.geometry.dispose();
          part.hands.geometry = handsFor(weapon.name, gun.view?.scale ? undefined : gun.fore);
        }
      }
      // Aiming brings the model's own sights to just under the middle of the screen, however the view holds it.
      const size = gun?.view?.scale ?? 1;
      const lifted = gun?.view?.at?.[1] ?? 0;
      const aimY = gun?.sight === undefined ? SIGHTS.y : -gun.sight * size - lifted - 0.008;
      const carried = sprint * (1 - aimed);
      rig.position.set(
        HIP.x + (SIGHTS.x - HIP.x) * aimed + Math.sin(bob) * 0.009 * sway * calm - slash * 0.22,
        HIP.y + (aimY - HIP.y) * aimed + Math.sin(bob * 2) * 0.006 * sway * calm - low + kick * 0.008 - carried * 0.035,
        HIP.z + (SIGHTS.z - HIP.z) * aimed + kick * 0.045 - slash * 0.1,
      );
      rig.rotation.set(
        kick * 0.07 - reload * 0.55 - draw * 0.5 - carried * 0.12,
        slash * 0.9 + reload * 0.35 + carried * 0.55,
        reload * 0.4,
      );
      flash.visible = flashFor > 0;
      const muzzle = muzzles.get(weapon.name);
      const [up, ahead] = MODELS[weapon.name].muzzle;
      if (muzzle) flash.position.copy(muzzle);
      else flash.position.set(0, up, ahead);
      flash.position.z -= 0.03;
      if (spark) {
        spark.intensity = flash.visible ? 1.6 : 0;
        spark.position.copy(flash.position);
      }
    },
  };
}

export type ViewModel = ReturnType<typeof createViewModel>;
