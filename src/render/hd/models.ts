/**
 * The owner's gear, air support, cover, vehicle, house and tree models in the HD Pack, by name, each one
 * geometry and its textured material, with a lighter `far` copy where the file has one. A model that is
 * missing or broken is simply left out, and its stand-in is drawn instead.
 */
import { Mesh, type BufferGeometry, type Material } from 'three';
import { OWNER_MODEL } from '../graphics-mode';
import { loadCharacter as loadModel } from './assets';

export interface OwnerModel {
  geometry: BufferGeometry;
  far?: BufferGeometry;
  material: Material;
}


export async function loadOwnerModels(files: Map<string, ArrayBuffer>, anisotropy: number) {
  const models = new Map<string, OwnerModel>();
  await Promise.all(
    [...files.keys()].map(async (path) => {
      const name = OWNER_MODEL.exec(path)?.[1];
      if (!name) return;
      const gltf = await loadModel(files, path, anisotropy);
      if (!gltf) return;
      gltf.scene.updateMatrixWorld(true);
      const meshes = new Map<string, Mesh>();
      gltf.scene.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        object.geometry.applyMatrix4(object.matrixWorld);
        meshes.set(object.name, object);
      });
      const near = meshes.get(name);
      if (!near) return;
      models.set(name, {
        geometry: near.geometry,
        far: meshes.get(`${name}_far`)?.geometry,
        material: near.material as Material,
      });
    }),
  );
  return models;
}
