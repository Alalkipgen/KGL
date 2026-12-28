/** Loads the Render Pack and the Ground Raster and checks what they are before Three.js reads them. */
import { LinearMipmapLinearFilter, Mesh, SRGBColorSpace, Texture, type Group, type Material } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadPack } from '../world/load';
import { cityMaterial } from './materials';
import { addProps } from './props';

export interface City {
  /** One child node per chunk. */
  chunks: Group;
  ground: Texture;
}

function expect(buffer: ArrayBuffer, file: string, at: number, magic: string) {
  const found = String.fromCharCode(...new Uint8Array(buffer, at, magic.length));
  if (found !== magic) throw new Error(`${file} is not a ${magic.trim()} file`);
}

export async function loadCity(base: string): Promise<City> {
  const [glb, webp] = await Promise.all([loadPack(base, 'render-pack.glb'), loadPack(base, 'ground.webp')]);
  expect(glb, 'render-pack.glb', 0, 'glTF');
  expect(webp, 'ground.webp', 8, 'WEBP');
  const { scene } = await new GLTFLoader().parseAsync(glb, '');
  const material = cityMaterial();
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    (object.material as Material).dispose();
    object.material = material;
  });
  addProps(scene, material);
  // Kept as the texture's image, so Context Resume can upload it again.
  const ground = new Texture(await createImageBitmap(new Blob([webp], { type: 'image/webp' })));
  ground.colorSpace = SRGBColorSpace;
  ground.flipY = false;
  ground.minFilter = LinearMipmapLinearFilter;
  ground.needsUpdate = true;
  return { chunks: scene, ground };
}
