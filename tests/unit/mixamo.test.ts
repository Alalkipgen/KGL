import { Box3, BufferGeometry, MeshStandardMaterial, Quaternion, Vector3, type Object3D } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { createMixamoFigure, skinOf } from '../../src/render/hd/mixamo.ts';
import { muzzleOf } from '../../src/render/hd/weapons.ts';
import type { PlayerPose } from '../../src/render/player.ts';
import { CROUCH_EYE, EYE_HEIGHT, PRONE_EYE } from '../../src/sim/sim-loop.ts';
import { WEAPON } from '../../src/sim/weapons.ts';
import { characterModel, packModel } from './models.ts';

const pose = (over: Partial<PlayerPose> = {}): PlayerPose => ({
  x: 0,
  z: 0,
  yaw: 0,
  eye: EYE_HEIGHT,
  lean: 0,
  weapon: WEAPON.m4,
  down: false,
  ...over,
});

describe.each(['John', 'DeDee'])('Mixamo Rig with %s', (character) => {
  let model: GLTF;
  let weapons: Map<string, BufferGeometry>;

  beforeAll(async () => {
    model = await characterModel(character);
    const guns = await packModel('weapons.glb');
    weapons = new Map();
    guns.scene.traverse((object) => {
      if ('isMesh' in object) weapons.set(object.name, (object as unknown as { geometry: BufferGeometry }).geometry);
    });
  });

  const material = new MeshStandardMaterial();
  const figure = () =>
    createMixamoFigure(model.scene, 1.8, (name) => {
      const geometry = weapons.get(name === 'Mortar' ? 'RPG' : name.replace(' ', '_'));
      return geometry && { geometry, material, muzzle: muzzleOf(geometry) };
    });
  /** Frames of a second of play; `at` gives the pose of each. */
  const play = (made: ReturnType<typeof figure>, at: (k: number) => PlayerPose, frames = 60) => {
    for (let k = 0; k < frames; k++) made.update(at(k), 1 / 60);
  };
  const where = (made: ReturnType<typeof figure>, name: string) =>
    made.root.getObjectByName(`mixamorig${name}`)!.getWorldPosition(new Vector3());
  /** The highest and lowest point of the skinned body. */
  function bounds(made: ReturnType<typeof figure>) {
    let skin: ReturnType<typeof skinOf> | undefined;
    made.root.traverse((o: Object3D) => void (skin ??= 'isSkinnedMesh' in o ? skinOf(o) : undefined));
    const position = skin!.geometry.getAttribute('position');
    const at = new Vector3();
    let [low, high] = [Infinity, -Infinity];
    for (let i = 0; i < position.count; i += 7) {
      skin!.getVertexPosition(i, at).applyMatrix4(skin!.matrixWorld);
      [low, high] = [Math.min(low, at.y), Math.max(high, at.y)];
    }
    return { low, high };
  }

  it('stands at its height on the ground with the arms raised to the rifle, not in its A-pose', () => {
    const made = figure();
    play(made, () => pose());
    const { low, high } = bounds(made);
    expect(low).toBeGreaterThan(-0.08);
    expect(low).toBeLessThan(0.08);
    expect(high).toBeGreaterThan(1.65);
    expect(high).toBeLessThan(1.85);
    // In the A-pose the hands hang by the thighs.
    for (const side of ['Left', 'Right']) expect(where(made, `${side}Hand`).y).toBeGreaterThan(1.05);
  });

  it('is sized to 1.8 m with its feet on the ground', () => {
    const made = figure();
    const box = new Box3().setFromObject(made.root, true);
    expect(box.min.y).toBeCloseTo(0, 2);
    expect(box.max.y).toBeCloseTo(1.8, 2);
  });

  it('breathes while standing still', () => {
    const made = figure();
    play(made, () => pose());
    const before = where(made, 'Spine2');
    play(made, () => pose(), 55);
    expect(where(made, 'Spine2').distanceTo(before)).toBeGreaterThan(0.001);
  });

  it('turns its head no further on a frame of no time', () => {
    const made = figure();
    play(made, () => pose());
    const head = made.root.getObjectByName('mixamorigHead')!;
    const facing = () => {
      made.root.updateMatrixWorld(true);
      return head.getWorldQuaternion(new Quaternion());
    };
    made.update(pose(), 0);
    const before = facing();
    made.update(pose({ idle: true }), 0);
    expect(facing().angleTo(before)).toBeLessThan(1e-3);
    // Given time, an idle mate does look about.
    play(made, () => pose({ idle: true }), 30);
    expect(facing().angleTo(before)).toBeGreaterThan(0.05);
  });

  it('strides while walking', () => {
    const made = figure();
    let apart = 0;
    play(made, (k) => {
      apart = Math.max(apart, Math.abs(where(made, 'LeftFoot').z - where(made, 'RightFoot').z));
      return pose({ z: -k * (3.5 / 60) });
    });
    expect(apart).toBeGreaterThan(0.4);
  });

  it('holds the Weapon in both hands, muzzle ahead', () => {
    const made = figure();
    play(made, () => pose({ aim: true }));
    const muzzle = new Vector3();
    expect(made.muzzle(muzzle)).toBe(true);
    const right = where(made, 'RightHand');
    // Yaw 0 looks along -z.
    expect(muzzle.z).toBeLessThan(right.z - 0.4);
    expect(made.holder.getWorldPosition(new Vector3()).distanceTo(right)).toBeLessThan(0.15);
    expect(where(made, 'LeftHand').distanceTo(right)).toBeLessThan(0.45);
  });

  it('swings empty hands at its sides while the Weapon is holstered', () => {
    const made = figure();
    const armless = { weapon: -1, unarmed: true };
    play(made, () => pose(armless));
    expect(made.muzzle(new Vector3())).toBe(false);
    for (const side of ['Left', 'Right']) expect(where(made, `${side}Hand`).y).toBeLessThan(1.05);
    let [ahead, behind, against] = [0, 0, 0];
    play(made, (k) => {
      const hands = where(made, 'LeftHand').z - where(made, 'RightHand').z;
      const feet = where(made, 'LeftFoot').z - where(made, 'RightFoot').z;
      [ahead, behind] = [Math.max(ahead, hands), Math.min(behind, hands)];
      if (k > 20) against += Math.sign(-hands * feet);
      return pose({ ...armless, z: -k * (6 / 60) });
    });
    // Running towards -z, each hand takes its turn in front, against the leg on its side.
    expect(ahead).toBeGreaterThan(0.25);
    expect(behind).toBeLessThan(-0.25);
    expect(against).toBeGreaterThan(20);
  });

  it('kicks back on a shot', () => {
    const made = figure();
    play(made, () => pose({ aim: true }));
    const [still, kicked] = [new Vector3(), new Vector3()];
    made.muzzle(still);
    made.update(pose({ aim: true, fired: true }), 1 / 60);
    made.muzzle(kicked);
    expect(kicked.y).toBeGreaterThan(still.y + 0.02);
  });

  it('crouches and lies down', () => {
    const made = figure();
    play(made, () => pose({ eye: CROUCH_EYE }));
    expect(bounds(made).high).toBeLessThan(1.45);
    play(made, () => pose({ eye: PRONE_EYE }));
    const flat = bounds(made);
    expect(flat.high).toBeLessThan(0.7);
    expect(flat.low).toBeGreaterThan(-0.15);
  });

  it('falls flat without sinking through the ground', () => {
    const made = figure();
    play(made, () => pose());
    let lowest = 0;
    play(made, () => {
      lowest = Math.min(lowest, bounds(made).low);
      return pose({ down: true });
    });
    expect(bounds(made).high).toBeLessThan(0.7);
    expect(lowest).toBeGreaterThan(-0.15);
  });

  it('shares the geometry of the loaded model between copies', () => {
    const [a, b] = [figure(), figure()];
    const geometry = (made: ReturnType<typeof figure>) => skinOf(made.root).geometry;
    expect(geometry(a)).toBe(geometry(b));
    expect(skinOf(a.root).skeleton).not.toBe(skinOf(b.root).skeleton);
  });
});
