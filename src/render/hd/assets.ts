/** Turns the HD Pack's files into texture arrays, one layer per surface, the foliage atlas and models. */
import {
  CompressedArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector3,
  type BufferGeometry,
  type CompressedPixelFormat,
  type CompressedTexture,
  type CompressedTextureMipmap,
} from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { BOT_VARIANTS, type BotVariant } from '../../sim/combat';
import { BOT_FILES } from '../characters';
import type { HdFiles } from '../graphics-mode';
import { loadModel, parseModel, type Loaders } from './loader';

/** The layers of both texture arrays, in this order. */
export const LAYERS = ['plaster', 'wood', 'metal', 'asphalt', 'dirt', 'grass'] as const;
export const LAYER = { plaster: 0, wood: 1, metal: 2, asphalt: 3, dirt: 4, grass: 5 } as const;

export interface HdAssets {
  /** sRGB albedo. */
  colour: CompressedArrayTexture;
  /** Tangent-space normal x and y in red and green, roughness in blue. */
  detail: CompressedArrayTexture;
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

/** A KTX2 file as the GPU keeps it. The loader takes over the buffer, so it is given a copy. */
const ktx2 = ({ textures }: Loaders, data: ArrayBuffer) =>
  new Promise<CompressedTexture>((done, failed) => textures.parse(data.slice(0), done, failed));

/** One map of every surface as a texture array, each mipmap level stacked layer on layer. */
async function array(files: HdFiles, loaders: Loaders, map: 'color' | 'detail'): Promise<CompressedArrayTexture> {
  const layers = await Promise.all(
    LAYERS.map(async (name) => ktx2(loaders, await files.read(`textures/${name}-${map}.ktx2`))),
  );
  const [first] = layers;
  const { width, height } = first.image as { width: number; height: number };
  const levels = first.mipmaps as CompressedTextureMipmap[];
  const mipmaps = levels.map((level, k) => {
    const bytes = level.data.byteLength;
    const data = new Uint8Array(bytes * layers.length);
    layers.forEach((layer, i) => {
      const own = (layer.mipmaps as CompressedTextureMipmap[])[k]?.data;
      if (own?.byteLength !== bytes) throw new Error(`The ${LAYERS[i]} textures are not ${width} px square`);
      data.set(own, i * bytes);
    });
    return { data, width: level.width, height: level.height };
  });
  const texture = new CompressedArrayTexture(
    mipmaps,
    width,
    height,
    layers.length,
    first.format as CompressedPixelFormat,
    first.type,
  );
  for (const layer of layers) layer.dispose();
  texture.colorSpace = map === 'color' ? SRGBColorSpace : NoColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = loaders.anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/** The foliage atlas, kept as its image so Context Resume can upload it again. */
async function atlas(data: ArrayBuffer, anisotropy: number): Promise<Texture> {
  const bitmap = await createImageBitmap(new Blob([data], { type: 'image/webp' }), { premultiplyAlpha: 'none' });
  const texture = new Texture(bitmap);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/** Each named mesh of a model file as one geometry, in the file's space. */
function geometries(gltf: GLTF, into: Map<string, BufferGeometry>) {
  gltf.scene.traverse((object) => {
    if (object instanceof Mesh) into.set(object.name, object.geometry);
  });
  return into;
}

export async function loadHdAssets(files: HdFiles, loaders: Loaders): Promise<HdAssets> {
  const model = async (name: string) => parseModel(loaders, await files.read(`models/${name}.glb`));
  const [soldier, bot, rifle, weapons, street, trees] = await Promise.all(
    ['soldier', 'bot', 'bot-rifle', 'weapons', 'street', 'trees'].map(model),
  );
  const [colour, detail, means, foliage] = await Promise.all([
    array(files, loaders, 'color'),
    array(files, loaders, 'detail'),
    files.read('textures/means.json').then((data) => JSON.parse(new TextDecoder().decode(data))),
    files.read('textures/foliage.webp').then((data) => atlas(data, loaders.anisotropy)),
  ]);
  const variants: HdAssets['variants'] = {};
  await Promise.all(
    BOT_VARIANTS.map(async (variant) => {
      variants[variant] = await loadModel(files, BOT_FILES[variant], loaders);
    }),
  );
  return {
    colour,
    detail,
    means: LAYERS.map((name) => new Vector3().fromArray((means as Record<string, number[]>)[name])),
    foliage,
    soldier,
    bots: { soldier: bot, rifle },
    variants,
    weapons: geometries(weapons, new Map()),
    things: geometries(trees, geometries(street, new Map())),
  };
}
