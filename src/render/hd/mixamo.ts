/**
 * The owner's characters in HD 3D: Mixamo-rigged models with no clips of their own, posed in code. The legs
 * step along the way walked by inverse kinematics, the spine breathes, leans and aims, and both arms reach
 * for the Weapon, which rides the right hand. Down, the figure buckles and falls on its face.
 *
 * The figure faces +z, its left towards +x, and stands with its feet on y = 0.
 */
import {
  Group,
  Matrix4,
  Mesh,
  Quaternion,
  SkinnedMesh,
  Vector3,
  type Object3D,
} from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { CROUCH_EYE, EYE_HEIGHT, LEAN, PRONE_EYE } from '../../sim/sim-loop';
import { WEAPONS } from '../../sim/weapons';
import type { PlayerPose } from '../player';
import { moveWorld, orientWorld, reach, rotateWorld } from './ik';
import type { Gun, Rack } from './arsenal';
import { FORE, modelName } from './weapons';

/**
 * Where the Weapon's grip sits from the upper chest (to the right, up and ahead, metres), how far it turns
 * to the left and how far its muzzle tilts up.
 */
interface Hold {
  right: number;
  up: number;
  ahead: number;
  left: number;
  tilt: number;
}
const hold = (right: number, up: number, ahead: number, left: number, tilt: number): Hold => ({
  right,
  up,
  ahead,
  left,
  tilt,
});
const LONG = {
  ready: hold(0.12, 0.02, 0.22, 0.24, -0.38),
  aim: hold(0.1, 0.15, 0.22, 0, 0),
  sprint: hold(0.06, -0.06, 0.2, 1.05, 0.5),
  prone: hold(0.11, 0.04, 0.36, 0.04, 0),
};
/** A pistol is held out in both hands, away from the chest. */
const SHORT = {
  ready: hold(0.05, -0.02, 0.32, 0.02, -0.55),
  aim: hold(0.03, 0.16, 0.42, 0, 0),
  sprint: hold(0.2, -0.22, 0.14, 0.2, -0.9),
  prone: hold(0.05, 0.04, 0.42, 0, 0),
};
const KNIFE_HOLD = hold(0.24, -0.24, 0.24, 0.15, 0.2);
/** The RPG rides on the shoulder, higher than a rifle. */
const SHOULDERED = 0.12;
const KNIFE = WEAPONS.findIndex((weapon) => weapon.name === 'Knife');

const UP = new Vector3(0, 1, 0);
const X = new Vector3(1, 0, 0);
const Z = new Vector3(0, 0, 1);
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (t: number) => t * t * (3 - 2 * t);
const ease = (from: number, to: number, seconds: number, rate: number) =>
  from + (to - from) * Math.min(1, seconds * rate);

/** The bones posed each frame; every one is first put back to its rest. */
const SPINE = ['Spine', 'Spine1', 'Spine2', 'Neck', 'Head'];
const ARMS = ['LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand'];
const LEGS = ['LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'];
const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'];
/** Radians each finger joint closes, from the knuckle out; the trigger finger stays straighter. */
const CURL = [0.6, 0.85, 0.6];
const TRIGGER_CURL = [0.2, 0.45, 0.35];

/** Bones by their Mixamo name, without the `mixamorig` prefix the loader leaves on. */
function bonesOf(figure: Object3D) {
  const bones = new Map<string, Object3D>();
  figure.traverse((object) => bones.set(object.name.replace(/^mixamorig:?/, ''), object));
  return (name: string) => {
    const found = bones.get(name);
    if (!found) throw new Error(`The character has no ${name} bone`);
    return found;
  };
}

/** The first skinned mesh of a model. */
export function skinOf(model: Object3D): SkinnedMesh {
  let found: SkinnedMesh | undefined;
  model.traverse((object) => {
    if (!found && object instanceof SkinnedMesh) found = object;
  });
  if (!found) throw new Error('The character has no skin');
  return found;
}

const frame = new Matrix4();
/** The turn that carries x to `fingers` and y to `knuckles`, made square to it. */
function basis(fingers: Vector3, knuckles: Vector3, out = new Quaternion()) {
  const f = fingers.clone().normalize();
  const k = knuckles.clone().addScaledVector(f, -knuckles.dot(f)).normalize();
  return out.setFromRotationMatrix(frame.makeBasis(f, k, f.clone().cross(k)));
}

/**
 * Takes a copy of the skeleton in `model`, sharing its geometry, materials and textures, and scales it to
 * `height` metres. The Weapons in `arsenal` ride in its right hand, one shown at a time; without them,
 * `holder` still marks where one would sit, as the Bots' instanced rifle needs.
 */
export function createMixamoFigure(
  model: Object3D,
  height: number,
  rack: Rack | null,
) {
  const figure = clone(model);
  const skin = skinOf(figure);
  const bone = bonesOf(figure);
  figure.traverse((object) => {
    if (!(object instanceof SkinnedMesh)) return;
    object.castShadow = object.receiveShadow = true;
    // Its bounds are those of the bind pose; the figure is never far from the middle of the view.
    object.frustumCulled = false;
  });
  figure.updateMatrixWorld(true);
  if (!skin.geometry.boundingBox) skin.geometry.computeBoundingBox();
  const box = skin.geometry.boundingBox!;
  const scale = height / (box.max.y - box.min.y);
  const middle = bone('Hips').getWorldPosition(new Vector3());
  /** How far the front of the body reaches from the hips, which lifts it when lying on its face. */
  const front = (box.max.z - middle.z) * scale;

  // Centred on the hips, not the bounds: a pack on the back must not push the body forward.
  const sized = new Group();
  sized.scale.setScalar(scale);
  sized.position.set(-middle.x * scale, -box.min.y * scale, -middle.z * scale);
  sized.add(figure);
  const root = new Group();
  root.rotation.order = 'YXZ';
  root.add(sized);
  root.updateMatrixWorld(true);

  const place = (name: string) => bone(name).getWorldPosition(new Vector3());
  const turnOf = (name: string) => bone(name).getWorldQuaternion(new Quaternion());

  /** A hand's own directions at rest, and how to turn it so that its fingers lie along a given way. */
  function handOf(side: 'Left' | 'Right') {
    const wrist = place(`${side}Hand`);
    const fingers = place(`${side}HandMiddle1`).sub(wrist);
    const knuckles = place(`${side}HandIndex1`).sub(place(`${side}HandPinky1`));
    const length = fingers.length();
    const rest = turnOf(`${side}Hand`);
    const own = basis(fingers, knuckles).invert().multiply(rest);
    // The palm faces in for the right hand and up for the left, once held as below.
    const palm = fingers.clone().normalize().cross(knuckles).normalize();
    if (side === 'Right') palm.negate();
    return { side, fingers: fingers.clone().normalize(), palm, length, own };
  }
  const hands = [handOf('Left'), handOf('Right')] as const;

  // The hands close once; the fingers then stay as they are.
  for (const hand of hands) {
    const axis = hand.fingers.clone().cross(hand.palm).normalize();
    for (const finger of FINGERS) {
      const angles = hand.side === 'Right' && finger === 'Index' ? TRIGGER_CURL : CURL;
      angles.forEach((angle, i) =>
        rotateWorld(bone(`${hand.side}Hand${finger}${i + 1}`), new Quaternion().setFromAxisAngle(axis, angle)),
      );
    }
  }

  /**
   * A hand set on a Weapon, in the Weapon's own space (muzzle towards −z): `turn` of the hand, and the wrist
   * from the point its palm closes on.
   */
  function gripping(hand: (typeof hands)[number], fingers: Vector3, knuckles: Vector3) {
    const turn = basis(fingers, knuckles).multiply(hand.own);
    const wrist = fingers.clone().normalize().multiplyScalar(-0.55 * hand.length);
    return { turn, wrist };
  }
  const rightGrip = gripping(hands[1], new Vector3(0, -0.25, -1), UP);
  rightGrip.wrist.x += 0.02;
  const leftGrip = gripping(hands[0], new Vector3(1, 0.1, -0.35), new Vector3(0, 0, -1));
  leftGrip.wrist.y -= 0.015;

  const posed = ['Hips', ...SPINE, ...ARMS, ...LEGS].map((name) => {
    const target = bone(name);
    return { name, bone: target, position: target.position.clone(), rest: target.quaternion.clone() };
  });
  /** The arms hanging by the sides, for a fallen figure and an empty hand. */
  const hang = new Map<string, Quaternion>();
  for (const [name, angle] of [['LeftArm', -0.45], ['RightArm', 0.45]] as const) {
    const arm = bone(name);
    const rest = arm.quaternion.clone();
    rotateWorld(arm, new Quaternion().setFromAxisAngle(Z, angle));
    hang.set(name, arm.quaternion.clone());
    arm.quaternion.copy(rest);
  }
  root.updateMatrixWorld(true);

  const legs = (['Left', 'Right'] as const).map((side, i) => {
    const foot = place(`${side}Foot`);
    return {
      thigh: bone(`${side}UpLeg`),
      shin: bone(`${side}Leg`),
      foot: bone(`${side}Foot`),
      /** +1 on the left, −1 on the right. */
      side: i ? -1 : 1,
      across: Math.abs(place(`${side}UpLeg`).x),
      ankle: foot.y,
      ahead: foot.z,
      flat: turnOf(`${side}Foot`),
    };
  });
  const armLength =
    place('LeftArm').distanceTo(place('LeftForeArm')) + place('LeftForeArm').distanceTo(place('LeftHand'));

  // The Weapon rides the right hand, placed so that it is on target when the hand is turned to grip it.
  const holder = new Group();
  holder.quaternion.copy(rightGrip.turn).invert();
  holder.position.copy(rightGrip.wrist).negate().applyQuaternion(holder.quaternion).divideScalar(scale);
  holder.scale.setScalar(1 / scale);
  bone('RightHand').add(holder);
  /** One mesh for whichever Weapon is held. */
  const carried = new Mesh();
  carried.castShadow = carried.receiveShadow = true;
  carried.visible = false;
  holder.add(carried);
  let inHand: Gun | undefined;
  root.visible = false;

  const heading = new Quaternion();
  const gun = new Quaternion();
  const turn = new Quaternion();
  const axis = new Vector3();
  const chest = new Vector3();
  const grip = new Vector3();
  const target = new Vector3();
  const pole = new Vector3();
  const shoulder = new Vector3();
  const barrel = new Vector3();
  const way = new Vector3(0, 0, 1);
  const wanted = new Vector3();

  let lastX = 0;
  let lastZ = 0;
  let pace = 0;
  let phase = 0;
  let time = 0;
  let aiming = 0;
  let sprinting = 0;
  let kick = 0;
  let fall = 0;
  let glancing = 0;

  /** Turns a bone about an axis of the figure's heading. */
  function rotate(name: string, about: Vector3, angle: number) {
    if (!angle) return;
    axis.copy(about).applyQuaternion(heading);
    rotateWorld(bone(name), turn.setFromAxisAngle(axis, angle));
  }

  function step(p: PlayerPose, moving: number, running: number, crouch: number, rise: number) {
    const duty = mix(0.62, 0.42, running);
    const span = mix(0.62, 0.95, running) * moving * (1 - 0.35 * crouch);
    for (const leg of legs) {
      const u = (phase / (2 * Math.PI) + (leg.side > 0 ? 0 : 0.5)) % 1;
      const swing = u < duty ? 0 : (u - duty) / (1 - duty);
      const along = u < duty ? 0.5 - u / duty : -0.5 + smoothstep(swing);
      const lift = Math.sin(Math.PI * swing) * moving;
      // Standing, the left foot is a little ahead of the right, more so crouched.
      const stance = (leg.side > 0 ? 0.08 : -0.08) * (1 - moving) + leg.side * 0.2 * crouch;
      target.set(
        leg.side * (leg.across + 0.03 + 0.04 * crouch) + way.x * along * span,
        leg.ankle + lift * mix(0.1, 0.24, running) + Math.min(0.25, rise * 0.5),
        leg.ahead + stance + way.z * along * span,
      );
      target.applyQuaternion(heading);
      target.x += p.x;
      target.y += rise;
      target.z += p.z;
      pole.set(0.15 * leg.side, 0, 1).applyQuaternion(heading);
      reach(leg.thigh, leg.shin, leg.foot, target, pole);
      orientWorld(leg.foot, turn.copy(heading).multiply(leg.flat));
      axis.copy(X).applyQuaternion(heading);
      rotateWorld(leg.foot, turn.setFromAxisAngle(axis, 0.5 * lift));
    }
  }

  /** Empty hands: the arms hang and swing against the legs, the elbows bending more at a run. */
  function swing(moving: number, running: number, prone: number) {
    const reach = Math.cos(phase) * mix(0.45, 0.8, running) * moving * (1 - prone);
    for (const [upper, lower, way] of [
      ['LeftArm', 'LeftForeArm', 1],
      ['RightArm', 'RightForeArm', -1],
    ] as const) {
      bone(upper).quaternion.copy(hang.get(upper)!);
      bone(upper).updateMatrixWorld(true);
      // A turn about +X carries a hanging arm back, the same way the left leg is ahead.
      rotate(upper, X, reach * way);
      rotate(lower, X, -(0.15 + 1.1 * running) * moving * (1 - prone));
    }
  }

  function arms(p: PlayerPose, prone: number) {
    const name = modelName(p.weapon);
    const knife = p.weapon === KNIFE;
    if (p.empty) {
      for (const arm of ['LeftArm', 'RightArm']) {
        bone(arm).quaternion.copy(hang.get(arm)!);
        bone(arm).updateMatrixWorld(true);
      }
      return;
    }
    const holds = name === 'Pistol' || name === 'Magnum' ? SHORT : LONG;
    const of = (key: keyof Hold) =>
      knife
        ? KNIFE_HOLD[key]
        : mix(
            mix(mix(holds.ready[key], holds.aim[key], aiming), holds.sprint[key], sprinting),
            holds.prone[key],
            prone,
          );
    const look = (p.pitch ?? 0) * Math.max(aiming, prone);
    bone('Spine2').getWorldPosition(chest);
    grip.set(-of('right'), of('up') + (name === 'RPG' ? SHOULDERED : 0), of('ahead'));
    // Aiming up or down swings the hold about the chest.
    grip.applyAxisAngle(X, -look).applyQuaternion(heading).add(chest);
    gun.copy(heading)
      .multiply(turn.setFromAxisAngle(UP, Math.PI + of('left')))
      .multiply(turn.setFromAxisAngle(X, of('tilt') + look + 0.09 * kick));
    barrel.set(0, 0, -1).applyQuaternion(gun);
    grip.addScaledVector(barrel, -0.05 * kick);

    target.copy(rightGrip.wrist).applyQuaternion(gun).add(grip);
    pole.set(-1, -0.8, -0.3).applyQuaternion(heading);
    reach(bone('RightArm'), bone('RightForeArm'), bone('RightHand'), target, pole);
    orientWorld(bone('RightHand'), turn.copy(gun).multiply(rightGrip.turn));

    if (knife) {
      bone('LeftArm').quaternion.copy(hang.get('LeftArm')!);
      bone('LeftArm').updateMatrixWorld(true);
      return;
    }
    target.fromArray(p.fore ?? inHand?.fore ?? FORE[name] ?? FORE.M4).add(leftGrip.wrist).applyQuaternion(gun).add(grip);
    // A foregrip past the arm's reach is taken a little further back.
    bone('LeftArm').getWorldPosition(shoulder);
    for (let i = 0; i < 6 && target.distanceTo(shoulder) > armLength * 0.98; i++) {
      target.addScaledVector(barrel, -0.04);
    }
    pole.set(0.9, -1, -0.1).applyQuaternion(heading);
    reach(bone('LeftArm'), bone('LeftForeArm'), bone('LeftHand'), target, pole);
    orientWorld(bone('LeftHand'), turn.copy(gun).multiply(leftGrip.turn));
  }

  return {
    meshes: [root],
    root,
    holder,
    /** Where the shown Weapon's muzzle is in the world, or false while none shows. */
    muzzle(out: Vector3): boolean {
      if (!inHand || !carried.visible || !root.visible) return false;
      holder.updateWorldMatrix(true, false);
      out.copy(inHand.muzzle).applyMatrix4(holder.matrixWorld);
      return true;
    },
    hide() {
      root.visible = false;
    },
    update(p: PlayerPose, seconds: number) {
      const dx = p.x - lastX;
      const dz = p.z - lastZ;
      const moved = Math.hypot(dx, dz);
      lastX = p.x;
      lastZ = p.z;
      // A jump of more than a step is a new start, not running.
      const speed = seconds > 0 && moved < 1 ? moved / seconds : 0;
      pace = ease(pace, speed, seconds, 10);
      const crouched = clamp((EYE_HEIGHT - p.eye) / (EYE_HEIGHT - CROUCH_EYE));
      const prone = clamp((CROUCH_EYE - p.eye) / (CROUCH_EYE - PRONE_EYE));
      const crouch = crouched * (1 - prone);
      const moving = clamp(pace / 0.6);
      const running = clamp((pace - 2) / 2);
      const rise = Math.max(0, p.eye - EYE_HEIGHT);
      time += seconds;

      // The legs step the way walked, sideways and backwards too; the body keeps facing the aim.
      if (moved > 0 && moved < 1) {
        const ahead = -dx * Math.sin(p.yaw) - dz * Math.cos(p.yaw);
        const right = dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw);
        wanted.set(-right, 0, ahead).normalize();
        way.lerp(wanted, Math.min(1, seconds * 10));
        if (way.lengthSq() < 0.01) way.copy(wanted);
        way.normalize();
        phase = (phase + (moved / mix(1.3, 2.3, running)) * 2 * Math.PI) % (2 * Math.PI);
      }
      aiming = ease(aiming, p.aim ? 1 : 0, seconds || 1, 12);
      sprinting = ease(sprinting, pace > 4.5 && !p.aim ? 1 : 0, seconds || 1, 8);
      kick = p.fired ? 1 : kick * Math.exp(-16 * seconds);
      fall = p.down ? Math.min(1, fall + seconds / 0.8) : 0;

      for (const entry of posed) {
        entry.bone.position.copy(entry.position);
        entry.bone.quaternion.copy(entry.rest);
      }
      // The figure faces +z; the player at yaw 0 looks along -z.
      const facing = p.yaw + Math.PI;
      // Lying down, the hips sit a little behind the eye and the body lies flat, face down.
      const back = 1.15 * prone;
      root.position.set(p.x + Math.sin(p.yaw) * back, rise + front * prone, p.z + Math.cos(p.yaw) * back);
      root.rotation.set((Math.PI / 2) * prone, facing, 0);
      root.visible = true;
      root.updateMatrixWorld(true);
      heading.setFromAxisAngle(UP, facing);

      inHand = p.empty || p.unarmed ? undefined : rack?.(WEAPONS[p.weapon]?.name ?? 'M4');
      carried.visible = !!inHand;
      if (inHand) {
        carried.geometry = inHand.geometry;
        carried.material = inHand.material;
      }

      // Squadmates breathe and glance each to their own beat.
      const beat = (p.seed ?? 0) * 2.4;
      const breath = Math.sin(time * 1.7 + beat);
      // A frame of no time, say while paused, turns no heads.
      if (seconds > 0) glancing = ease(glancing, p.idle ? 1 : 0, seconds, 2);
      const standing = 1 - prone;
      /** The knees give way first as the figure goes down. */
      const buckle = Math.sin(Math.PI * clamp(fall / 0.6));
      const hips = bone('Hips');
      hips.getWorldPosition(target);
      const bob = Math.cos(2 * phase) * mix(0.02, 0.045, running) * moving;
      target.y -= (0.035 + 0.05 * moving + bob + 0.4 * crouch + 0.3 * buckle - 0.004 * breath) * standing;
      moveWorld(hips, target);
      const sway = Math.sin(phase) * 0.09 * moving * standing;
      rotate('Hips', UP, sway);

      // Rifle stance: the left shoulder leads and the head stays on the target.
      const blade = p.weapon === KNIFE || p.unarmed ? 0 : -0.26 * (1 - sprinting) * standing;
      rotate('Spine', Z, (p.lean / LEAN) * 0.3);
      rotate('Spine', X, (0.3 * crouch + 0.06 + 0.16 * running) * standing);
      rotate('Spine1', UP, blade * 0.5 - sway);
      const glance = (Math.sin(time * 0.6 + beat) + 0.4 * Math.sin(time * 1.3 + beat)) * 0.3 * glancing;
      rotate('Spine2', UP, blade * 0.5 - sway * 0.6 + glance * 0.3);
      const look = (p.pitch ?? 0) * aiming * standing;
      rotate('Spine1', X, -look * 0.3);
      rotate('Spine2', X, -look * 0.3 + 0.018 * breath - 0.045 * kick);
      rotate('Neck', UP, -blade + sway * 0.6 + glance * 0.4);
      rotate('Neck', X, -(0.2 * crouch + 0.1 * running) * standing - 0.7 * prone);
      rotate('Head', X, -look * 0.3 - 0.6 * prone);
      rotate('Head', UP, glance * 0.5);

      if (prone > 0.5) {
        rotate('LeftUpLeg', UP, 0.12);
        rotate('RightUpLeg', UP, -0.12);
      } else step(p, moving, running, crouch, rise);
      if (p.unarmed) swing(moving, running, prone);
      else arms(p, prone);

      if (fall <= 0) return;
      // Buckle, then topple onto the face, limbs going slack on the way down.
      const slack = clamp(fall / 0.4);
      const tip = smoothstep(clamp((fall - 0.25) / 0.75));
      for (const entry of posed) {
        const loose = ARMS.includes(entry.name);
        entry.bone.quaternion.slerp(hang.get(entry.name) ?? entry.rest, loose ? slack : tip);
        if (entry.name === 'Hips') entry.bone.position.lerp(entry.position, tip);
      }
      root.rotation.x = (Math.PI / 2) * Math.max(prone, tip);
      root.position.y = Math.max(root.position.y, rise + front * tip);
      root.updateMatrixWorld(true);
    },
  };
}

export type MixamoFigure = ReturnType<typeof createMixamoFigure>;