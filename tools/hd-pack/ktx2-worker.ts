/** Encodes one texture at a time for ktx2.ts, with the Basis Universal encoder of ktx2-encoder. */
import { parentPort } from 'node:worker_threads';
import { constants, zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { read, write } from 'ktx-parse';
import type { Pixels } from './ktx2.ts';

// The package keeps its WebAssembly encoder beside its entry point, not exported.
const { default: BASIS } = await import(new URL('../basis/basis_encoder.js', import.meta.resolve('ktx2-encoder')).href);
const basis = await BASIS({ print: () => {}, printErr: () => {} });
basis.initializeBasis();

/** Zstandard again at its strongest, which costs the game nothing and shortens the download. */
function squeeze(file: Uint8Array): Uint8Array {
  const container = read(file);
  for (const level of container.levels) {
    level.levelData = new Uint8Array(
      zstdCompressSync(zstdDecompressSync(level.levelData), {
        params: { [constants.ZSTD_c_compressionLevel]: 19 },
      }),
    );
  }
  return write(container, { keepWriter: true });
}

function encode({ data, width, height, srgb }: Pixels): Uint8Array {
  const encoder = new basis.BasisEncoder();
  try {
    encoder.setCreateKTX2File(true);
    encoder.setUASTC(true);
    // The encoder's own default effort: its next level takes four times as long for a fraction of a decibel.
    encoder.setPackUASTCFlags(2);
    encoder.setKTX2UASTCSupercompression(true);
    encoder.setMipGen(true);
    encoder.setMipSRGB(srgb);
    // A box filter, as the GPU's own mipmaps were filtered.
    encoder.setMipFilter('box');
    encoder.setPerceptual(srgb);
    encoder.setKTX2AndBasisSRGBTransferFunc(srgb);
    encoder.setDebug(false);
    if (!encoder.setSliceSourceImage(0, data, width, height, 0)) throw new Error('the encoder refused the image');
    const out = new Uint8Array(width * height * 6 + 65_536);
    const bytes = encoder.encode(out);
    if (!bytes) throw new Error(`a ${width}x${height} texture could not be encoded`);
    return squeeze(out.subarray(0, bytes));
  } finally {
    encoder.delete();
  }
}

parentPort!.on('message', (pixels: Pixels) => parentPort!.postMessage(encode(pixels)));
