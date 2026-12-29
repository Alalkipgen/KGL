/**
 * A figure in HD 3D, the player's and each Bot's: a rigged soldier who walks and runs from the pack's clips
 * while the arms hold the Weapon, placed by inverse kinematics. Crouching bends the legs, lying down tips the
 * whole figure flat. The player's shows the model of the Weapon held.
 */
import {
  AnimationMixer,
  Group,
  LoopOnce,
  Matrix4,
  Mesh,
  Quaternion,
  SkinnedMesh,
  Vector3,
  type AnimationAction,
  type AnimationClip,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import { CROUCH_EYE, EYE_HEIGHT, LEAN, PRONE_EYE } from '../../sim/sim-loop';
import { WEAPONS } from '../../sim/weapons';
import type { PlayerModel, PlayerPose } from '../player';
import type { HdAssets } from './assets';
import { moveWorld, orientWorld, reach, rotateWorld } from './ik';
import { FORE, modelName, muzzleOf } from './weapons';

/** Bones the code moves after the mixer, so each frame first puts back what the clips wrote. */
const POSED = [
  'Body',
  'Abdomen',
  'Torso',
  'Neck',
  'FootL',
  'FootR',
  'UpperLegL',
  'UpperLegR',
  'LowerLegL',
  'LowerLegR',
  'UpperArmL',
  'UpperArmR',
  'LowerArmL',
  'LowerArmR',
  'WristL',
  'WristR',
];

/** Where the rifle's grip sits from the chest (right, up, forward), its turn to the left and its tilt. */
const HOLDS = {
  ready: { right: 0.21, up: -0.14, ahead: 0.24, left: 0.24, tilt: -0.4 },
  aim: { right: 0.18, up: 0.06, ahead: 0.25, left: 0.02, tilt: 0 },
  sprint: { right: 0.1, up: -0.2, ahead: 0.2, left: 1.15, tilt: 0.55 },
  prone: { right: 0.12, up: 0.02, ahead: 0.38, left: 0.05, tilt: 0 },
};
/** The RPG rides on the shoulder, higher than a rifle. */
const SHOULDERED = 0.12;
const UP = new Vector3(0, 1, 0);
const X = new Vector3(1, 0, 0);
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (from: number, to: number, seconds: number, rate: number) =>
  from + (to - from) * Math.min(1, seconds * rate);
const KNIFE = WEAPONS.findIndex((weapon) => weapon.name === 'Knife');

export function createSoldier({ soldier, weapons }: HdAssets, material: Material) {
  return createFigure(soldier.scene, soldier.animations, { weapons, material }) satisfies PlayerModel;
}

/**
 * Takes over the skeleton in `figure`. The Weapons in `arsenal` ride in its right hand, one shown at a
 * time; without them, `holder` still marks where one would sit, as the Bots' merged rifle needs.
 */
export function createFigure(
  figure: Object3D,
  clips: AnimationClip[],
  arsenal: { weapons: ReadonlyMap<string, BufferGeometry>; material: Material } | null,
) {
  const root = new Group();
  root.rotation.order = 'YXZ';
  root.add(figure);
  const bones = new Map<string, Object3D>();
  figure.traverse((object) => {
    bones.set(object.name, object);
    if (!(object instanceof SkinnedMesh)) return;
    object.castShadow = object.receiveShadow = true;
    // Its bounds are those of the bind pose; the figure is never far from the middle of the view.
    object.frustumCulled = false;
  });
  const bone = (name: string) => {
    const found = bones.get(name);
    if (!found) throw new Error(`The soldier has no ${name} bone`);
    return found;
  };
  const posed = POSED.map((name) => ({ bone: bone(name), position: new Vector3(), rotation: new Quaternion() }));

  const mixer = new AnimationMixer(figure);
  const action = (name: string): AnimationAction => {
    const clip = clips.find((c) => c.name === name);
    if (!clip) throw new Error(`The soldier has no ${name} clip`);
    return mixer.clipAction(clip);
  };

  // The Weapon rides the right hand, its place in the hand measured from the pose that points a gun ahead.
  const holder = new Group();
  const guns = new Map<string, { mesh: Mesh; muzzle: Vector3 }>();
  for (const [name, geometry] of arsenal?.weapons ?? []) {
    const mesh = new Mesh(geometry, arsenal!.material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.visible = false;
    holder.add(mesh);
    guns.set(name, { mesh, muzzle: muzzleOf(geometry) });
  }
  let drawn = '';
  let held = 'M4';
  const fore = new Vector3();
  const wrist = bone('WristR');
  {
    const pointing = action('Idle_Gun_Pointing').play();
    mixer.update(0.3);
    root.updateMatrixWorld(true);
    const palm = bone('Middle1R').getWorldPosition(new Vector3());
    palm.lerp(wrist.getWorldPosition(new Vector3()), 0.25);
    // Muzzle to the figure's front, which is +z.
    const ahead = new Quaternion().setFromAxisAngle(UP, Math.PI);
    const world = new Matrix4().compose(palm, ahead, new Vector3(1, 1, 1));
    const local = new Matrix4().copy(wrist.matrixWorld).invert().multiply(world);
    local.decompose(holder.position, holder.quaternion, holder.scale);
    wrist.add(holder);
    pointing.stop();
    mixer.uncacheAction(pointing.getClip());
  }
  holder.updateMatrix();
  const unheld = new Matrix4().copy(holder.matrix).invert();

  const idle = action('Idle').play();
  const walk = action('Walk').play();
  const run = action('Run').play();
  const death = action('Death');
  death.setLoop(LoopOnce, 1);
  death.clampWhenFinished = true;
  for (const a of [walk, run]) a.setEffectiveWeight(0);
  root.visible = false;

  const heading = new Quaternion();
  const gun = new Quaternion();
  const step = new Quaternion();
  const chest = new Vector3();
  const grip = new Vector3();
  const target = new Vector3();
  const pole = new Vector3();
  const axis = new Vector3();
  const hand = new Matrix4();
  const handAt = new Vector3();
  const handTurn = new Quaternion();
  const unit = new Vector3();
  const footL = new Vector3();
  const footR = new Vector3();
  const ankleL = new Vector3();
  const ankleR = new Vector3();
  const feet = [
    [bone('FootL'), footL, ankleL, bone('LowerLegL_end'), bone('UpperLegL'), bone('LowerLegL'), 1],
    [bone('FootR'), footR, ankleR, bone('LowerLegR_end'), bone('UpperLegR'), bone('LowerLegR'), -1],
  ] as const;

  let lastX = 0;
  let lastZ = 0;
  let pace = 0;
  let legs = 0;
  let back = false;
  let aiming = 0;
  let sprinting = 0;
  let fallen = false;
  let saved = false;

  /** Turns a bone about a horizontal axis of the figure's heading. */
  const pitch = (name: string, angle: number) => {
    if (!angle) return;
    axis.copy(X).applyQuaternion(heading);
    rotateWorld(bone(name), step.setFromAxisAngle(axis, -angle));
  };

  function crouch(amount: number) {
    if (amount <= 0) return;
    for (const [foot, at, ankle, end] of feet) {
      foot.getWorldPosition(at);
      end.getWorldPosition(ankle);
    }
    const body = bone('Body');
    body.getWorldPosition(target);
    target.y -= 0.42 * amount;
    moveWorld(body, target);
    for (const [foot, at, ankle, end, thigh, shin, side] of feet) {
      // One foot forward and one back.
      axis.set(0, 0, 0.22 * side * amount).applyQuaternion(heading);
      at.add(axis);
      ankle.add(axis);
      moveWorld(foot, at);
      pole.set(0.2 * side, 0, 1).applyQuaternion(heading);
      reach(thigh, shin, end, ankle, pole);
    }
    pitch('Abdomen', -0.35 * amount);
  }

  function arms(p: PlayerPose, prone: number) {
    bone('Chest').getWorldPosition(chest);
    const look = p.pitch ?? 0;
    const of = (key: keyof (typeof HOLDS)['ready']) =>
      mix(
        mix(mix(HOLDS.ready[key], HOLDS.aim[key], aiming), HOLDS.sprint[key], sprinting),
        HOLDS.prone[key],
        prone,
      );
    const tilt = of('tilt') + look * Math.max(aiming, prone);
    grip.set(-of('right'), of('up') + (held === 'RPG' ? SHOULDERED : 0), of('ahead'));
    // Aiming up or down swings the hold about the chest.
    grip.applyAxisAngle(X, -look * Math.max(aiming, prone)).applyQuaternion(heading);
    grip.add(chest);
    gun.copy(heading)
      .multiply(step.setFromAxisAngle(UP, Math.PI + of('left')))
      .multiply(step.setFromAxisAngle(X, tilt));
    hand.compose(grip, gun, unit.setScalar(1)).multiply(unheld);
    hand.decompose(handAt, handTurn, unit);
    pole.set(-1, -0.7, -0.25).applyQuaternion(heading);
    reach(bone('UpperArmR'), bone('LowerArmR'), wrist, handAt, pole);
    orientWorld(wrist, handTurn);
    target.copy(fore.fromArray(FORE[held] ?? FORE.M4)).applyQuaternion(gun).add(grip);
    pole.set(0.9, -1, -0.1).applyQuaternion(heading);
    reach(bone('UpperArmL'), bone('LowerArmL'), bone('WristL'), target, pole);
  }

  return {
    meshes: [root],
    root,
    holder,
    /** Where the shown Weapon's muzzle is in the world, or false while none shows. */
    muzzle(out: Vector3): boolean {
      const shown = guns.get(drawn);
      if (!shown || !root.visible) return false;
      holder.updateWorldMatrix(true, false);
      out.copy(shown.muzzle).applyMatrix4(holder.matrixWorld);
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
      const moving = clamp(pace / 0.6);
      const running = clamp((pace - 1.6) / 1.4);

      // Legs follow the way of walking; the body and rifle keep facing where the player looks.
      let turnTo = 0;
      if (moving > 0.1 && moved > 0) {
        const ahead = -dx * Math.sin(p.yaw) - dz * Math.cos(p.yaw);
        const right = dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw);
        let angle = Math.atan2(right, ahead);
        back = Math.abs(angle) > 2;
        if (back) angle -= Math.sign(angle) * Math.PI;
        turnTo = Math.max(-0.9, Math.min(0.9, angle));
      }
      legs = ease(legs, turnTo * (1 - prone), seconds, 8);
      aiming = ease(aiming, p.aim ? 1 : 0, seconds || 1, 12);
      sprinting = ease(sprinting, pace > 4.5 && !p.aim ? 1 : 0, seconds || 1, 8);

      if (saved) {
        for (const entry of posed) {
          entry.bone.position.copy(entry.position);
          entry.bone.quaternion.copy(entry.rotation);
        }
      }
      if (p.down && !fallen) {
        fallen = true;
        death.reset().play();
        for (const a of [idle, walk, run]) a.fadeOut(0.15);
      } else if (!p.down && fallen) {
        fallen = false;
        death.stop();
        for (const a of [idle, walk, run]) a.reset().play();
      }
      if (!fallen) {
        idle.setEffectiveWeight(1 - moving);
        walk.setEffectiveWeight(moving * (1 - running));
        run.setEffectiveWeight(moving * running);
        const way = back ? -1 : 1;
        walk.setEffectiveTimeScale(way * Math.max(0.7, Math.min(1.8, pace / 1.7)));
        run.setEffectiveTimeScale(way * Math.max(0.7, Math.min(1.5, pace / 4.2)));
      }
      mixer.update(seconds);
      for (const entry of posed) {
        entry.position.copy(entry.bone.position);
        entry.rotation.copy(entry.bone.quaternion);
      }
      saved = true;

      // The figure faces +z; the player at yaw 0 looks along -z.
      const facing = p.yaw + Math.PI;
      const rise = Math.max(0, p.eye - EYE_HEIGHT);
      // Lying down, the hips sit a little behind the eye and the body lies flat, face down.
      const hips = 1.15 * prone;
      root.position.set(p.x + Math.sin(p.yaw) * hips, rise + 0.2 * prone, p.z + Math.cos(p.yaw) * hips);
      root.rotation.set((Math.PI / 2) * prone, facing - legs, 0);
      root.visible = true;
      root.updateMatrixWorld(true);
      heading.setFromAxisAngle(UP, facing);
      held = modelName(p.weapon);
      if (held !== drawn) {
        const next = guns.get(held);
        const last = guns.get(drawn);
        if (last) last.mesh.visible = false;
        if (next) next.mesh.visible = true;
        drawn = held;
      }
      if (fallen) return;

      if (legs) rotateWorld(bone('Abdomen'), step.setFromAxisAngle(UP, legs));
      crouch(crouched * (1 - prone));
      if (p.lean) {
        axis.set(0, 0, 1).applyQuaternion(heading);
        rotateWorld(bone('Abdomen'), step.setFromAxisAngle(axis, (p.lean / LEAN) * 0.3));
      }
      pitch('Torso', (p.pitch ?? 0) * 0.45 * aiming);
      pitch('Neck', 1.2 * prone);
      if (p.weapon !== KNIFE) arms(p, prone);
    },
  };
}