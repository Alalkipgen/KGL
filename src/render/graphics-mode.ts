/**
 * Graphics Mode: Classic, the precached unlit city, or HD 3D, which also needs the HD Pack. The pack is kept
 * in the Cache API beside the precache, so HD 3D runs offline once it is downloaded.
 */
import { CHARACTER_ROOT } from './characters';

export type GraphicsMode = 'classic' | 'hd';

export const HD_ROOT = 'hd-pack/v2/';
export const HD_CACHE = 'kgl-hd-v2';
/** Caches of earlier HD Packs, dropped once this one is whole. */
const OLD_CACHES = ['kgl-hd-v1'];
/** The Weapon and throwable models. */
export const WEAPON_ROOT = 'models/weapons/';
/** Files fetched and checked at once. */
const CONCURRENT = 4;

/** The HD Pack's folders of the owner's prop and vehicle models; each file is named after its model. */
export const OWNER_MODEL = /^models\/(?:gear|air|props|vehicles|world)\/(\w+)\.glb$/;

/**
 * A character, Weapon or prop model that fails to download twice leaves HD 3D with its stand-in, rather than
 * without it.
 */
const optional = (path: string) =>
  path.startsWith(CHARACTER_ROOT) || path.startsWith(WEAPON_ROOT) || OWNER_MODEL.test(path);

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

/** The files of a loaded HD Pack. */
export interface HdFiles {
  has(path: string): boolean;
  /** Every file that loaded, in the manifest's order. */
  paths(): string[];
  /** One file's bytes, from memory until `release`, then from the cache kept on the phone. */
  read(path: string): Promise<ArrayBuffer>;
  /** Lets go of the downloaded bytes. Without the Cache API, those read later are kept. */
  release(): void;
}

/** Read after startup: another character, or a Weapon first held. */
const onDemand = (path: string) => path.startsWith(CHARACTER_ROOT) || path.startsWith(WEAPON_ROOT);

/** `?hd=1` or `?hd=0` wins over the setting, so a test or a phone link can name the mode. */
export function graphicsMode(params: URLSearchParams, kept: GraphicsMode): GraphicsMode {
  const hd = params.get('hd');
  if (hd === null) return kept;
  return hd === '0' ? 'classic' : 'hd';
}

const CLASSIC_ONCE = 'kgl.classic-once';

/**
 * Asks the next load to draw Classic, for when HD 3D fails on a canvas made without multisampling; a reload
 * then gives Classic its smooth edges. Returns false where nothing can be remembered.
 */
export function askClassicOnce(storage?: Pick<Storage, 'setItem'>): boolean {
  try {
    (storage ?? sessionStorage).setItem(CLASSIC_ONCE, '1');
    return true;
  } catch {
    return false;
  }
}

/** Whether this load was asked for Classic; the asking is used up, so the next load tries HD 3D again. */
export function takeClassicOnce(storage?: Pick<Storage, 'getItem' | 'removeItem'>): boolean {
  try {
    const kept = storage ?? sessionStorage;
    const asked = kept.getItem(CLASSIC_ONCE) !== null;
    kept.removeItem(CLASSIC_ONCE);
    return asked;
  } catch {
    return false;
  }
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
  /** Paths whose kept bytes have already been checked, so reading one again skips the hash. */
  const verified = new Set<string>();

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
      if (data.byteLength === bytes && (verified.has(path) || (await digest(data)) === sha256)) {
        verified.add(path);
        return data;
      }
    }
    const data = await (await fresh(path)).arrayBuffer();
    if (data.byteLength !== bytes || (await digest(data)) !== sha256) {
      throw new Error(`${path} does not match the HD Pack manifest`);
    }
    await cache?.put(url(path), new Response(data));
    verified.add(path);
    return data;
  }

  return {
    manifest,
    /**
     * Every file of the pack, downloading what is missing; the manifest is kept last, so a half download is
     * never taken for a whole one. `progress` runs from 0 to 1.
     */
    async load(progress?: (share: number) => void): Promise<HdFiles> {
      const listed = await manifest();
      // The manifest may have changed, so every file is checked against it again.
      verified.clear();
      const held = new Map<string, ArrayBuffer>();
      const queue = [...listed.files];
      const retried = new Set<HdFile>();
      let next = 0;
      let done = 0;
      let failed = false;
      progress?.(0);
      const download = async () => {
        while (!failed && next < queue.length) {
          const entry = queue[next++];
          try {
            held.set(entry.path, await file(entry));
          } catch (error) {
            if (!optional(entry.path)) {
              failed = true;
              throw error;
            }
            console.warn(error);
            // A dropped download gets one more go, after the files still waiting.
            if (!retried.has(entry)) {
              retried.add(entry);
              queue.push(entry);
              continue;
            }
          }
          done += entry.bytes;
          if (!failed) progress?.(done / listed.bytes);
        }
      };
      // Waits for every download to stop before giving up, so none reports progress after that.
      const ended = await Promise.allSettled(Array.from({ length: CONCURRENT }, download));
      const broken = ended.find((result) => result.status === 'rejected');
      if (broken) throw broken.reason;
      await (await open())?.put(url('manifest.json'), new Response(JSON.stringify(listed)));
      for (const name of OLD_CACHES) await storage?.delete(name);
      const loaded = new Map(listed.files.filter(({ path }) => held.has(path)).map((entry) => [entry.path, entry]));
      return {
        has: (path) => loaded.has(path),
        paths: () => [...loaded.keys()],
        async read(path) {
          const entry = loaded.get(path);
          if (!entry) throw new Error(`The HD Pack has no ${path}`);
          return held.get(path) ?? file(entry);
        },
        release() {
          for (const path of held.keys()) if (storage || !onDemand(path)) held.delete(path);
        },
      };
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