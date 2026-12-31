/**
 * KTX2 textures, UASTC with Zstandard supercompression: the GPU keeps them compressed, at a quarter of the
 * memory of RGBA. A large texture of a model seen from afar may take ETC1S instead, a fifth of the download at
 * full size. Encoding takes a few seconds a texture, so it runs on one worker for each CPU.
 */
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';

export interface Pixels {
  /** RGBA bytes, top row first. */
  data: Uint8Array;
  width: number;
  height: number;
  /** Colour in sRGB; normals, roughness and metalness are linear. Mipmaps are filtered to match. */
  srgb: boolean;
  /** ETC1S at its highest quality in place of UASTC. */
  etc1s?: boolean;
}

interface Job extends Pixels {
  done: (file: Uint8Array) => void;
  failed: (error: Error) => void;
}

const queue: Job[] = [];
const idle: Worker[] = [];
const workers: Worker[] = [];

function next() {
  while (queue.length) {
    let free = idle.pop();
    if (!free) {
      if (workers.length >= Math.min(4, availableParallelism())) return;
      free = new Worker(new URL('./ktx2-worker.ts', import.meta.url));
      workers.push(free);
    }
    const worker = free;
    const { done, failed, ...pixels } = queue.shift()!;
    // Only these listeners come off: removing all would also stop Node from delivering messages.
    const message = (file: Uint8Array) => {
      worker.off('error', error);
      done(file);
      idle.push(worker);
      next();
    };
    // A worker that threw has ended, so it is never used again.
    const error = (reason: Error) => {
      worker.off('message', message);
      workers.splice(workers.indexOf(worker), 1);
      failed(reason);
      next();
    };
    worker.once('message', message).once('error', error);
    worker.postMessage(pixels);
  }
}

/** The pixels as a KTX2 file with its mipmaps. */
export function encodeKtx2(pixels: Pixels): Promise<Uint8Array> {
  return new Promise((done, failed) => {
    queue.push({ ...pixels, done, failed });
    next();
  });
}

/** Ends the workers, so the builder can finish. */
export async function closeKtx2() {
  await Promise.all(workers.splice(0).map((worker) => worker.terminate()));
  idle.length = 0;
}
