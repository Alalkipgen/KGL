/** Where each Weapon model's muzzle is and where the other hand holds it, in the Weapon's own space. */
import { Vector3, type BufferGeometry } from 'three';
import { WEAPONS } from '../../sim/weapons';

/** The name of each Weapon's model; the Mortar is shouldered as the RPG is. */
export const modelName = (weapon: number) => {
  const name = WEAPONS[weapon]?.name ?? 'M4';
  return name === 'Mortar' ? 'RPG' : name.replace(' ', '_');
};

/** The other hand's place from the grip, metres: under the handguard, or around a pistol's grip. */
export const FORE: Record<string, [number, number, number]> = {
  Pistol: [-0.03, -0.03, -0.02],
  Magnum: [-0.03, -0.03, -0.02],
  SMG: [-0.035, 0, -0.18],
  Shotgun: [-0.035, 0, -0.33],
  M4: [-0.035, 0, -0.26],
  MK416: [-0.035, 0, -0.26],
  AK: [-0.035, 0, -0.27],
  Type_81: [-0.035, 0, -0.27],
  G3: [-0.035, 0, -0.27],
  LMG: [-0.035, -0.04, -0.22],
  Sniper: [-0.035, 0, -0.32],
  RPG: [-0.05, -0.02, -0.2],
};

/** The middle of the front face, where the bullets leave. */
export function muzzleOf(geometry: BufferGeometry): Vector3 {
  const position = geometry.getAttribute('position');
  let front = Infinity;
  for (let i = 0; i < position.count; i++) front = Math.min(front, position.getZ(i));
  const sum = new Vector3();
  const at = new Vector3();
  let count = 0;
  for (let i = 0; i < position.count; i++) {
    if (position.getZ(i) > front + 0.02) continue;
    sum.add(at.fromBufferAttribute(position, i));
    count++;
  }
  return sum.divideScalar(Math.max(1, count));
}
