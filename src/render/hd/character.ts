/**
 * The player's figure in HD 3D: the Playable Character chosen, or the soldier while its model is missing.
 * Choosing another loads that model and frees the last one's buffers and textures.
 */
import { Group, Mesh, SkinnedMesh, Texture, type Material, type Vector3 } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { CharacterId } from '../characters';
import { WEAPONS } from '../../sim/weapons';
import type { PlayerModel, PlayerPose } from '../player';
import type { Gun, Rack } from './arsenal';
import { createMixamoFigure, type MixamoFigure } from './mixamo';

/** Metres a Playable Character stands. */
export const TALL = 1.8;
/** Metres in front of the figure, and to its right, that the Mortar is set down, clear of it from behind. */
const SET_DOWN = 0.9;
const ASIDE = 0.45;

export interface CharacterModel extends PlayerModel {
  /** Where the shown Weapon's muzzle is in the world, or false while none shows. */
  muzzle(out: Vector3): boolean;
  /** Swaps in that character. A later choice wins over one still loading. */
  choose(id: CharacterId): Promise<void>;
}

/** Frees a model's GPU buffers and textures, and the copy's bone texture. */
export function release(model: GLTF | undefined, figure?: MixamoFigure) {
  figure?.root.traverse((object) => {
    if (object instanceof SkinnedMesh) object.skeleton.dispose();
  });
  model?.scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    object.geometry.dispose();
    for (const material of [object.material as Material | Material[]].flat()) {
      for (const value of Object.values(material)) if (value instanceof Texture) value.dispose();
      material.dispose();
    }
  });
}

export function createCharacterModel(
  fallback: PlayerModel & { muzzle(out: Vector3): boolean },
  load: (id: CharacterId) => Promise<GLTF | undefined>,
  rack: Rack,
  mortar: () => Gun | undefined,
): CharacterModel {
  const root = new Group();
  root.add(...fallback.meshes);
  // The Mortar stands on the ground before the figure, whose hands are then free.
  const deployed = new Mesh();
  deployed.castShadow = deployed.receiveShadow = true;
  deployed.visible = false;
  root.add(deployed);
  let gun: Gun | undefined;
  let figure: MixamoFigure | undefined;
  let model: GLTF | undefined;
  let latest = 0;

  return {
    meshes: [root],
    muzzle(out) {
      if (!deployed.visible || !gun) return (figure ?? fallback).muzzle(out);
      deployed.updateWorldMatrix(true, false);
      out.copy(gun.muzzle).applyMatrix4(deployed.matrixWorld);
      return true;
    },
    hide() {
      deployed.visible = false;
      fallback.hide();
      figure?.hide();
    },
    update(pose: PlayerPose, seconds: number) {
      gun = !pose.down && WEAPONS[pose.weapon]?.kind === 'mortar' ? mortar() : undefined;
      pose.empty = !!gun;
      deployed.visible = !!gun;
      if (gun) {
        deployed.geometry = gun.geometry;
        deployed.material = gun.material;
        const sin = Math.sin(pose.yaw);
        const cos = Math.cos(pose.yaw);
        deployed.position.set(pose.x - sin * SET_DOWN + cos * ASIDE, 0, pose.z - cos * SET_DOWN - sin * ASIDE);
        deployed.rotation.y = pose.yaw;
      }
      (figure ?? fallback).update(pose, seconds);
    },
    async choose(id: CharacterId) {
      const turn = ++latest;
      let loaded: GLTF | undefined;
      let next: MixamoFigure | undefined;
      try {
        loaded = await load(id);
        next = loaded && createMixamoFigure(loaded.scene, TALL, rack);
      } catch (error) {
        console.warn(error);
      }
      if (turn !== latest) return release(loaded, next);
      if (figure) root.remove(figure.root);
      release(model, figure);
      if (next) {
        fallback.hide();
        root.add(next.root);
      }
      figure = next;
      model = loaded;
    },
  };
}
