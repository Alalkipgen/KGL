/**
 * The one set of loaders HD 3D reads its pack with: models packed with meshopt and textures in KTX2, read by
 * the Basis transcoder that ships in public/basis/, so nothing comes from anywhere else.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  SkinnedMesh,
  Texture,
  type InterleavedBufferAttribute,
  type Object3D,
  type WebGLRenderer,
} from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import type { HdFiles } from '../graphics-mode';

export interface Loaders {
  models: GLTFLoader;
  textures: KTX2Loader;
  anisotropy: number;
}

export function createLoaders(renderer: WebGLRenderer, anisotropy: number): Loaders {
  const textures = new KTX2Loader()
    .setTranscoderPath(`${import.meta.env.BASE_URL}basis/`)
    .detectSupport(renderer);
  return { models: new GLTFLoader().setKTX2Loader(textures).setMeshoptDecoder(MeshoptDecoder), textures, anisotropy };
}

/** A tight float copy of an attribute that may be quantized, or interleaved with others. */
function floats(attribute: BufferAttribute | InterleavedBufferAttribute): BufferAttribute {
  const { count, itemSize } = attribute;
  const data = new Float32Array(count * itemSize);
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < itemSize; c++) data[i * itemSize + c] = attribute.getComponent(i, c);
  }
  return new BufferAttribute(data, itemSize);
}

/** The attributes a node's transform moves, or that must be floats to be merged with others. */
const BAKED = ['position', 'normal', 'uv'];

/**
 * Turns a still model's quantized vertices back into floats with every node's transform applied, so the game
 * can use its geometries as they are. A skinned model is left alone.
 */
export function bake(scene: Object3D) {
  const meshes: Mesh[] = [];
  let skinned = false;
  scene.traverse((object) => {
    if (object instanceof SkinnedMesh) skinned = true;
    else if (object instanceof Mesh) meshes.push(object);
  });
  if (skinned) return;
  scene.updateMatrixWorld(true);
  for (const mesh of meshes) {
    const source = mesh.geometry as BufferGeometry;
    // A new geometry each time, as meshes may share one and each is moved by its own transform.
    const geometry = new BufferGeometry();
    geometry.setIndex(source.getIndex());
    for (const [name, attribute] of Object.entries(source.attributes)) {
      geometry.setAttribute(name, BAKED.includes(name) ? floats(attribute) : attribute);
    }
    geometry.applyMatrix4(mesh.matrixWorld);
    geometry.computeBoundingSphere();
    mesh.geometry = geometry;
  }
  scene.traverse((object) => {
    object.position.set(0, 0, 0);
    object.quaternion.identity();
    object.scale.set(1, 1, 1);
    object.updateMatrix();
  });
  scene.updateMatrixWorld(true);
}

/** A model, its textures filtered at `anisotropy` and, if it is not skinned, its vertices baked. */
export async function parseModel({ models, anisotropy }: Loaders, data: ArrayBuffer): Promise<GLTF> {
  const gltf = await models.parseAsync(data, '');
  gltf.scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    for (const value of Object.values(object.material)) {
      if (value instanceof Texture) value.anisotropy = anisotropy;
    }
  });
  bake(gltf.scene);
  return gltf;
}

/** A model from the pack that the game can do without: undefined when it is missing or broken. */
export async function loadModel(files: HdFiles, path: string, loaders: Loaders): Promise<GLTF | undefined> {
  if (!files.has(path)) return undefined;
  try {
    return await parseModel(loaders, await files.read(path));
  } catch (error) {
    console.warn(`${path} could not be read`, error);
    return undefined;
  }
}
