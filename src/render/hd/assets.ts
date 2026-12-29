/** Turns the HD Pack's bytes into texture arrays, one layer per surface, and parsed models. */
import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';

/** The layers of both texture arrays, in this order. */
export const LAYERS = ['plaster', 'wood', 'metal', 'asphalt', 'dirt', 'grass'] as const;
export const LAYER = { plaster: 0, wood: 1, metal: 2, asphalt: 3, dirt: 4, grass: 5 } as const;

export interface HdAssets {
  /** sRGB albedo. */
  colour: DataArrayTexture;
  /** Tangent-space normal x and y in red and green, roughness in blue. */
  detail: DataArrayTexture;
  /** Mean linear albedo of each layer, so a texture can tint by detail without changing the paint. */
  means: Vector3[];
  soldier: GLTF;
  rifle: GLTF;
  /** The Bots' lighter soldier and rifle; a pack kept from before them has neither. */
  bots: { soldier: GLTF; rifle: GLTF } | null;
}

/** RGBA bytes of a WebP, bottom row first: texture v runs up the image, as its normal map expects. */
async function pixels(data: ArrayBuffer): Promise<ImageData> {
  const bitmap = await createImageBitmap(new Blob([data], { type: 'image/webp' }), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [bitmap.width, bitmap.height];
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.translate(0, bitmap.height);
  context.scale(1, -1);
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

function array(data: Uint8Array, size: number, anisotropy: number): DataArrayTexture {
  const texture = new DataArrayTexture(data as Uint8Array<ArrayBuffer>, size, size, LAYERS.length);
  texture.format = RGBAFormat;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

const linear = (byte: number) => {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

export async function loadHdAssets(files: Map<string, ArrayBuffer>, anisotropy: number): Promise<HdAssets> {
  const file = (path: string) => {
    const data = files.get(path);
    if (!data) throw new Error(`The HD Pack has no ${path}`);
    return data;
  };
  let size = 0;
  let colour = new Uint8Array(0);
  let detail = new Uint8Array(0);
  const means: Vector3[] = [];
  for (const [layer, name] of LAYERS.entries()) {
    const [albedo, normal, roughness] = await Promise.all(
      ['color', 'normal', 'roughness'].map((map) => pixels(file(`textures/${name}-${map}.webp`))),
    );
    if (!size) {
      size = albedo.width;
      colour = new Uint8Array(size * size * 4 * LAYERS.length);
      detail = new Uint8Array(colour.length);
    }
    if ([albedo, normal, roughness].some((image) => image.width !== size || image.height !== size)) {
      throw new Error(`The ${name} textures are not ${size} px square`);
    }
    const at = layer * size * size * 4;
    colour.set(albedo.data, at);
    const sum = new Vector3();
    for (let i = 0; i < size * size; i++) {
      const k = i * 4;
      detail[at + k] = normal.data[k];
      detail[at + k + 1] = normal.data[k + 1];
      detail[at + k + 2] = roughness.data[k];
      detail[at + k + 3] = 255;
      sum.x += linear(albedo.data[k]);
      sum.y += linear(albedo.data[k + 1]);
      sum.z += linear(albedo.data[k + 2]);
    }
    means.push(sum.divideScalar(size * size));
  }
  const loader = new GLTFLoader();
  const model = (path: string) => loader.parseAsync(file(path), '');
  const [soldier, rifle] = await Promise.all([model('models/soldier.glb'), model('models/rifle.glb')]);
  const bots = files.has('models/bot.glb')
    ? { soldier: await model('models/bot.glb'), rifle: await model('models/bot-rifle.glb') }
    : null;
  const colours = array(colour, size, anisotropy);
  colours.colorSpace = SRGBColorSpace;
  return { colour: colours, detail: array(detail, size, anisotropy), means, soldier, rifle, bots };
}