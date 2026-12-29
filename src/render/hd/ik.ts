/** Small inverse kinematics on a skinned skeleton, with nothing allocated per frame. */
import { Quaternion, Vector3, type Object3D } from 'three';

const parent = new Quaternion();
const turn = new Quaternion();
const local = new Quaternion();
const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const to = new Vector3();
const bend = new Vector3();
const elbow = new Vector3();
const from = new Vector3();
const goal = new Vector3();
const place = new Vector3();

/** Turns a bone by a world rotation, about its own joint. */
export function rotateWorld(bone: Object3D, rotation: Quaternion) {
  bone.parent!.getWorldQuaternion(parent);
  local.copy(parent).invert().multiply(rotation).multiply(parent);
  bone.quaternion.premultiply(local);
  bone.updateMatrixWorld(true);
}

/** Gives a bone the world rotation `world`. */
export function orientWorld(bone: Object3D, world: Quaternion) {
  bone.parent!.getWorldQuaternion(parent);
  bone.quaternion.copy(parent.invert()).multiply(world);
  bone.updateMatrixWorld(true);
}

/** Moves a bone to a world position, whatever its parent's scale. */
export function moveWorld(bone: Object3D, position: Vector3) {
  bone.position.copy(bone.parent!.worldToLocal(place.copy(position)));
  bone.updateMatrixWorld(true);
}

function swing(bone: Object3D, current: Vector3, wanted: Vector3) {
  turn.setFromUnitVectors(current.normalize(), wanted.normalize());
  rotateWorld(bone, turn);
}

/**
 * Bends a two-bone limb so `end` reaches `target`, the middle joint pushed towards the world direction
 * `pole`. Out of reach, the limb points straight at the target.
 */
export function reach(upper: Object3D, lower: Object3D, end: Object3D, target: Vector3, pole: Vector3) {
  upper.getWorldPosition(a);
  lower.getWorldPosition(b);
  end.getWorldPosition(c);
  const first = a.distanceTo(b);
  const second = b.distanceTo(c);
  to.copy(target).sub(a);
  const length = Math.min(first + second - 1e-4, Math.max(Math.abs(first - second) + 1e-4, to.length()));
  to.normalize();
  bend.copy(pole).addScaledVector(to, -pole.dot(to)).normalize();
  const cos = Math.min(1, Math.max(-1, (first * first + length * length - second * second) / (2 * first * length)));
  elbow
    .copy(a)
    .addScaledVector(to, first * cos)
    .addScaledVector(bend, first * Math.sqrt(1 - cos * cos));
  goal.copy(a).addScaledVector(to, length);
  swing(upper, from.copy(b).sub(a), elbow.sub(a));
  lower.getWorldPosition(b);
  end.getWorldPosition(c);
  swing(lower, from.copy(c).sub(b), goal.sub(b));
}