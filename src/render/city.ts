/** Loads the Render Pack and the Ground Raster and checks what they are before Three.js reads them. */
import { LinearMipmapLinearFilter, Mesh, SRGBColorSpace, Texture, type Group, type Material } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadPack } from '../world/load';
import { createDetail, type Detail, type Piece } from './detail';
import { withEaves } from './eaves';
import { cityMaterial } from './materials';
import { addProps } from './props';
import type { Swapped } from './swap';

export interface City {
  /** One child node per chunk. */
  chunks: Group;
  ground: Texture;
  /** Street detail, drawn only near the camera. */
  detail: Detail;
  /** The plants and street things that HD 3D draws as models; empty unless asked for. */
  swaps: Swapped[];
}

function expect(buffer: ArrayBuffer, file: string, at: number, magic: string) {
  const found = String.fromCharCode(...new Uint8Array(buffer, at, magic.length));
  if (found !== magic) throw new Error(`${file} is not a ${magic.trim()} file`);
}

/** With `swaps`, the city marks what HD 3D will draw as models. */
export async function loadCity(base: string, { swaps: marked = false } = {}): Promise<City> {
  const [glb, webp] = await Promise.all([loadPack(base, 'render-pack.glb'), loadPack(base, 'ground.webp')]);
  expect(glb, 'render-pack.glb', 0, 'glTF');
  expect(webp, 'ground.webp', 8, 'WEBP');
  const { scene } = await new GLTFLoader().parseAsync(glb, '');
  const material = cityMaterial();
  const detail = new Map<Mesh, Piece[]>();
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    (object.material as Material).dispose();
    object.material = material;
    const { geometry, pieces } = withEaves(object.geometry);
    object.geometry = geometry;
    detail.set(object, pieces);
  });
  const swaps: Swapped[] = [];
  addProps(scene, material, detail, marked ? swaps : undefined);
  // Kept as the texture's image, so Context Resume can upload it again.
  const ground = new Texture(await createImageBitmap(new Blob([webp], { type: 'image/webp' })));
  ground.colorSpace = SRGBColorSpace;
  ground.flipY = false;
  ground.minFilter = LinearMipmapLinearFilter;
  ground.needsUpdate = true;
  return { chunks: scene, ground, detail: createDetail(detail), swaps };
}
