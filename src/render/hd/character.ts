/**
 * The player's figure in HD 3D: the Playable Character chosen, or the soldier while its model is missing.
 * Choosing another loads that model and frees the last one's buffers and textures.
 */
import { Group, Mesh, SkinnedMesh, Texture, type BufferGeometry, type Material, type Vector3 } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { CharacterId } from '../characters';
import type { PlayerModel, PlayerPose } from '../player';
import { createMixamoFigure, type MixamoFigure } from './mixamo';

/** Metres a Playable Character stands. */
const TALL = 1.8;

export interface CharacterModel extends PlayerModel {
  /** Where the shown Weapon's muzzle is in the world, or false while none shows. */
  muzzle(out: Vector3): boolean;
  /** Swaps in that character. A later choice wins over one still loading. */
  choose(id: CharacterId): Promise<void>;
}

/** Frees a model's GPU buffers and textures, and the copy's bone texture. */
function release(model: GLTF | undefined, figure?: MixamoFigure) {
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
  arsenal: { weapons: ReadonlyMap<string, BufferGeometry>; material: Material },
): CharacterModel {
  const root = new Group();
  root.add(...fallback.meshes);
  let figure: MixamoFigure | undefined;
  let model: GLTF | undefined;
  let latest = 0;

  return {
    meshes: [root],
    muzzle: (out) => (figure ?? fallback).muzzle(out),
    hide() {
      fallback.hide();
      figure?.hide();
    },
    update(pose: PlayerPose, seconds: number) {
      (figure ?? fallback).update(pose, seconds);
    },
    async choose(id: CharacterId) {
      const turn = ++latest;
      let loaded: GLTF | undefined;
      let next: MixamoFigure | undefined;
      try {
        loaded = await load(id);
        next = loaded && createMixamoFigure(loaded.scene, TALL, arsenal);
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
