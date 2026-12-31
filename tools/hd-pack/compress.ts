/**
 * The last pass over each model of the HD Pack: textures to KTX2 where asked, then duplicates and leftovers
 * dropped, vertices quantized (KHR_mesh_quantization) and buffers packed with meshopt (EXT_meshopt_compression).
 * The game reads quantized static meshes back into floats as it loads them.
 */
import { Logger, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization, KHRTextureBasisu } from '@gltf-transform/extensions';
import { dedup, listTextureSlots, prune, quantize, reorder } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { encodeKtx2 } from './ktx2.ts';

/** Every attribute of a static mesh, but never the positions of a skinned one: the game sizes characters by them. */
const STATIC = /.*/;
const SKINNED = /^(NORMAL|TEXCOORD|WEIGHTS)(_\d+)?$/;

export async function modelIO() {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  return new NodeIO()
    .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization, KHRTextureBasisu])
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
}

/** Compresses the GLB at `path` in place; `ktx2` also turns its textures into KTX2, as ETC1S when `etc1s`. */
export async function compress(path: string, { ktx2, etc1s = false }: { ktx2: boolean; etc1s?: boolean }) {
  const io = await modelIO();
  const doc = await io.read(path);
  doc.setLogger(new Logger(Logger.Verbosity.WARN));
  const root = doc.getRoot();
  if (ktx2 && root.listTextures().length) {
    doc.createExtension(KHRTextureBasisu).setRequired(true);
    await Promise.all(
      root.listTextures().map(async (texture) => {
        const slots = listTextureSlots(texture);
        const srgb = slots.some((slot) => /baseColor|emissive/i.test(slot));
        const image = sharp(texture.getImage()!).ensureAlpha().raw();
        const { data, info } = await image.toBuffer({ resolveWithObject: true });
        const file = await encodeKtx2({ data, width: info.width, height: info.height, srgb, etc1s });
        texture.setImage(file as Uint8Array<ArrayBuffer>).setMimeType('image/ktx2');
      }),
    );
  }
  await doc.transform(
    // Only identical buffers and images merge: meshes keep the names the game looks them up by.
    dedup({ propertyTypes: ['Accessor', 'Texture'] }),
    // Bones without vertices, and attributes a material does not ask for, are still used by the game.
    prune({ keepLeaves: true, keepAttributes: true, keepSolidTextures: true }),
    reorder({ encoder: MeshoptEncoder }),
    quantize({
      pattern: root.listSkins().length ? SKINNED : STATIC,
      quantizePosition: 14,
      quantizeNormal: 10,
      quantizeTexcoord: 14,
      quantizeColor: 8,
      quantizeWeight: 8,
    }),
  );
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(path, doc);
}
