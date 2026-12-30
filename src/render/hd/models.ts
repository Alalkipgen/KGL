/**
 * The owner's gear, air support, cover, vehicle, house and tree models in the HD Pack, by name, each one
 * geometry and its textured material, with a lighter `far` copy where the file has one. A model that is
 * missing or broken is simply left out, and its stand-in is drawn instead.
 */
import { Mesh, type BufferGeometry, type Material } from 'three';
import { OWNER_MODEL, type HdFiles } from '../graphics-mode';
import { loadModel, type Loaders } from './loader';

export interface OwnerModel {
  geometry: BufferGeometry;
  far?: BufferGeometry;
  material: Material;
}

export async function loadOwnerModels(files: HdFiles, loaders: Loaders) {
  const models = new Map<string, OwnerModel>();
  await Promise.all(
    files.paths().map(async (path) => {
      const name = OWNER_MODEL.exec(path)?.[1];
      if (!name) return;
      const gltf = await loadModel(files, path, loaders);
      if (!gltf) return;
      const meshes = new Map<string, Mesh>();
      gltf.scene.traverse((object) => {
        if (object instanceof Mesh) meshes.set(object.name, object);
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
