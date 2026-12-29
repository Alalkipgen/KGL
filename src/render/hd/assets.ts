/** Turns the HD Pack's bytes into texture arrays, one layer per surface, the foliage atlas and models. */
import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  Texture,
  Vector3,
  type BufferGeometry,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { BOT_VARIANTS, type BotVariant } from '../../sim/combat';
import { BOT_FILES } from '../characters';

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
  /** Leaves in the left half, bark in the right. */
  foliage: Texture;
  soldier: GLTF;
  bots: { soldier: GLTF; rifle: GLTF };
  /** The character models of the Bot Variants, those that loaded. */
  variants: Partial<Record<BotVariant, GLTF>>;
  /** The Weapons by name, spaces as underscores: grip at the origin, muzzle towards −z, metres. */
  weapons: Map<string, BufferGeometry>;
  /** Street things and trees by model name, their fronts towards +x. */
  things: Map<string, BufferGeometry>;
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

/** The foliage atlas, kept as its image so Context Resume can upload it again. */
async function atlas(data: ArrayBuffer, anisotropy: number): Promise<Texture> {
  const bitmap = await createImageBitmap(new Blob([data], { type: 'image/png' }), { premultiplyAlpha: 'none' });
  const texture = new Texture(bitmap);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

const linear = (byte: number) => {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** Each named mesh of a model file as one geometry, in the file's space. */
function geometries(gltf: GLTF, into: Map<string, BufferGeometry>) {
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    object.geometry.applyMatrix4(object.matrixWorld);
    into.set(object.name, object.geometry);
  });
  return into;
}

/** A character model from the pack, or undefined when it is missing or broken. */
export async function loadCharacter(
  files: Map<string, ArrayBuffer>,
  path: string,
  anisotropy: number,
): Promise<GLTF | undefined> {
  const data = files.get(path);
  if (!data) return undefined;
  try {
    const gltf = await new GLTFLoader().parseAsync(data, '');
    gltf.scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      for (const value of Object.values(object.material)) {
        if (value instanceof Texture) value.anisotropy = anisotropy;
      }
    });
    return gltf;
  } catch (error) {
    console.warn(`${path} could not be read`, error);
    return undefined;
  }
}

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
  const [soldier, bot, rifle, weapons, street, trees] = await Promise.all(
    ['soldier', 'bot', 'bot-rifle', 'weapons', 'street', 'trees'].map((name) => model(`models/${name}.glb`)),
  );
  const variants: HdAssets['variants'] = {};
  for (const variant of BOT_VARIANTS) {
    variants[variant] = await loadCharacter(files, BOT_FILES[variant], anisotropy);
  }
  const colours = array(colour, size, anisotropy);
  colours.colorSpace = SRGBColorSpace;
  return {
    colour: colours,
    detail: array(detail, size, anisotropy),
    means,
    foliage: await atlas(file('textures/foliage.png'), anisotropy),
    soldier,
    bots: { soldier: bot, rifle },
    variants,
    weapons: geometries(weapons, new Map()),
    things: geometries(trees, geometries(street, new Map())),
  };
}
