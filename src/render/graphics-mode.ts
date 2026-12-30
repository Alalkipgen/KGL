/**
 * Graphics Mode: Classic, the precached unlit city, or HD 3D, which also needs the HD Pack. The pack is kept
 * in the Cache API beside the precache, so HD 3D runs offline once it is downloaded.
 */
import { CHARACTER_ROOT } from './characters';

export type GraphicsMode = 'classic' | 'hd';

export const HD_ROOT = 'hd-pack/v1/';
export const HD_CACHE = 'kgl-hd-v1';

/** The HD Pack's folders of the owner's prop and vehicle models; each file is named after its model. */
export const OWNER_MODEL = /^models\/(?:gear|air|props|vehicles|world)\/(\w+)\.glb$/;

/** A character or prop model that fails to download leaves HD 3D with its stand-in, rather than without it. */
const optional = (path: string) => path.startsWith(CHARACTER_ROOT) || OWNER_MODEL.test(path);

export interface HdFile {
  path: string;
  bytes: number;
  sha256: string;
}

export interface HdManifest {
  version: number;
  bytes: number;
  files: HdFile[];
}

/** `?hd=1` or `?hd=0` wins over the setting, so a test or a phone link can name the mode. */
export function graphicsMode(params: URLSearchParams, kept: GraphicsMode): GraphicsMode {
  const hd = params.get('hd');
  if (hd === null) return kept;
  return hd === '0' ? 'classic' : 'hd';
}

async function digest(data: ArrayBuffer): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function createHdPack(
  base: string,
  get: typeof fetch = (input, init) => fetch(input, init),
  storage: CacheStorage | undefined = globalThis.caches,
) {
  const url = (path: string) => `${base}${HD_ROOT}${path}`;
  const open = () => storage?.open(HD_CACHE);

  const fresh = async (path: string) => {
    const response = await get(url(path), { cache: 'no-store' });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return response;
  };

  /** The newest manifest the network gives, else the one kept with a finished download. */
  async function manifest(): Promise<HdManifest> {
    try {
      return (await (await fresh('manifest.json')).json()) as HdManifest;
    } catch (error) {
      const kept = await (await open())?.match(url('manifest.json'));
      if (!kept) throw error;
      return (await kept.json()) as HdManifest;
    }
  }

  /** One file, from the cache when the kept bytes still match, else from the network into the cache. */
  async function file({ path, bytes, sha256 }: HdFile): Promise<ArrayBuffer> {
    const cache = await open();
    const kept = await cache?.match(url(path));
    if (kept) {
      const data = await kept.arrayBuffer();
      if (data.byteLength === bytes && (await digest(data)) === sha256) return data;
    }
    const data = await (await fresh(path)).arrayBuffer();
    if (data.byteLength !== bytes || (await digest(data)) !== sha256) {
      throw new Error(`${path} does not match the HD Pack manifest`);
    }
    await cache?.put(url(path), new Response(data));
    return data;
  }

  return {
    manifest,
    /**
     * Every file of the pack, downloading what is missing; the manifest is kept last, so a half download is
     * never taken for a whole one. `progress` runs from 0 to 1.
     */
    async load(progress?: (share: number) => void): Promise<Map<string, ArrayBuffer>> {
      const listed = await manifest();
      const files = new Map<string, ArrayBuffer>();
      let done = 0;
      progress?.(0);
      for (const entry of listed.files) {
        try {
          files.set(entry.path, await file(entry));
        } catch (error) {
          if (!optional(entry.path)) throw error;
          console.warn(error);
        }
        done += entry.bytes;
        progress?.(done / listed.bytes);
      }
      await (await open())?.put(url('manifest.json'), new Response(JSON.stringify(listed)));
      return files;
    },
    /** Bytes of a whole download kept on the phone, or 0 without one. */
    async downloaded(): Promise<number> {
      const cache = await open();
      const kept = await cache?.match(url('manifest.json'));
      if (!cache || !kept) return 0;
      const { files, bytes } = (await kept.json()) as HdManifest;
      for (const { path } of files) if (!optional(path) && !(await cache.match(url(path)))) return 0;
      return bytes;
    },
  };
}

export type HdPack = ReturnType<typeof createHdPack>;