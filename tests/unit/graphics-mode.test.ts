import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  askClassicOnce,
  createHdPack,
  graphicsMode,
  HD_ROOT,
  takeClassicOnce,
} from '../../src/render/graphics-mode.ts';

const BASE = 'https://kgl.test/';
const bytes = (text: string) => new TextEncoder().encode(text);
const sha = (text: string) => createHash('sha256').update(bytes(text)).digest('hex');

/** A tiny HD Pack served from memory, which the tests can change or take offline. */
function server(files: Record<string, string>) {
  const manifest = () => {
    const listed = Object.entries(files).map(([path, text]) => ({ path, bytes: bytes(text).length, sha256: sha(text) }));
    return { version: 1, bytes: listed.reduce((sum, f) => sum + f.bytes, 0), files: listed };
  };
  const asked: string[] = [];
  const state = { online: true };
  const get = (async (input: string) => {
    if (!state.online) throw new TypeError('offline');
    const path = String(input).slice(`${BASE}${HD_ROOT}`.length);
    asked.push(path);
    if (path === 'manifest.json') return new Response(JSON.stringify(manifest()));
    return path in files ? new Response(files[path]) : new Response('', { status: 404 });
  }) as typeof fetch;
  return { get, asked, state, files };
}

/** The parts of CacheStorage that the HD Pack uses. */
function storage() {
  const kept = new Map<string, ArrayBuffer>();
  const cache = {
    match: async (url: string) => (kept.has(url) ? new Response(kept.get(url)!.slice(0)) : undefined),
    put: async (url: string, response: Response) => void kept.set(url, await response.arrayBuffer()),
    keys: async () => [...kept.keys()].map((url) => ({ url })),
  };
  const deleted: string[] = [];
  const caches = { open: async () => cache, delete: async (name: string) => !!deleted.push(name) };
  /** The manifest kept with a finished download. */
  const manifest = () => JSON.parse(new TextDecoder().decode(kept.get(`${BASE}${HD_ROOT}manifest.json`)));
  return { kept, deleted, manifest, caches: caches as unknown as CacheStorage };
}

const text = (data: ArrayBuffer) => new TextDecoder().decode(data);

describe('Graphics Mode', () => {
  it('takes `?hd` over the kept setting', () => {
    expect(graphicsMode(new URLSearchParams(''), 'classic')).toBe('classic');
    expect(graphicsMode(new URLSearchParams(''), 'hd')).toBe('hd');
    expect(graphicsMode(new URLSearchParams('hd=1'), 'classic')).toBe('hd');
    expect(graphicsMode(new URLSearchParams('hd'), 'classic')).toBe('hd');
    expect(graphicsMode(new URLSearchParams('hd=0'), 'hd')).toBe('classic');
  });

  it('draws Classic for one load after HD 3D failed, then tries HD 3D again', () => {
    const kept = new Map<string, string>();
    const session = {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    };
    expect(takeClassicOnce(session)).toBe(false);
    expect(askClassicOnce(session)).toBe(true);
    expect(takeClassicOnce(session)).toBe(true);
    expect(takeClassicOnce(session)).toBe(false);
    const full = {
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(askClassicOnce(full)).toBe(false);
  });
});

describe('HD Pack', () => {
  const files = { 'models/a.glb': 'soldier', 'textures/b.webp': 'brick' };

  it('downloads once, then works offline', async () => {
    const net = server(files);
    const disk = storage();
    const pack = createHdPack(BASE, net.get, disk.caches);
    expect(await pack.downloaded()).toBe(0);

    const shares: number[] = [];
    const loaded = await pack.load((share) => shares.push(share));
    expect(loaded.paths()).toEqual(Object.keys(files));
    expect(shares.at(-1)).toBe(1);
    expect(await pack.downloaded()).toBe(12);
    // The last pack's cache goes once this one is whole.
    expect(disk.deleted).toEqual(['kgl-hd-v1']);

    net.state.online = false;
    const again = await pack.load();
    expect(text(await again.read('textures/b.webp'))).toBe('brick');
  });

  it('does not hash a checked file again when it is read back from the cache', async () => {
    const net = server(files);
    const disk = storage();
    const pack = createHdPack(BASE, net.get, disk.caches);
    const hashed = vi.spyOn(crypto.subtle, 'digest');
    const loaded = await pack.load();
    const checked = hashed.mock.calls.length;
    loaded.release();
    expect(text(await loaded.read('textures/b.webp'))).toBe('brick');
    expect(hashed.mock.calls.length).toBe(checked);
    // A cut-short copy is still caught by its size, and fetched again.
    disk.kept.set(`${BASE}${HD_ROOT}textures/b.webp`, bytes('br').buffer as ArrayBuffer);
    expect(text(await loaded.read('textures/b.webp'))).toBe('brick');
    expect(hashed.mock.calls.length).toBe(checked + 1);
    hashed.mockRestore();
  });

  it('fetches four files at once and reports progress that only grows', async () => {
    const net = server(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`textures/${i}.ktx2`, 'x'.repeat(i)])));
    let busy = 0;
    let most = 0;
    const slow = (async (input: string, init?: RequestInit) => {
      most = Math.max(most, ++busy);
      await new Promise((resolve) => setTimeout(resolve, (String(input).length * 7) % 11));
      busy--;
      return net.get(input, init);
    }) as typeof fetch;
    const shares: number[] = [];
    const loaded = await createHdPack(BASE, slow, storage().caches).load((share) => shares.push(share));
    expect(most).toBe(4);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(shares.at(-1)).toBe(1);
    expect(loaded.paths()).toHaveLength(12);
  });

  it('reads a released file back from the cache', async () => {
    const net = server({ ...files, 'models/weapons/AK.glb': 'ak' });
    const loaded = await createHdPack(BASE, net.get, storage().caches).load();
    loaded.release();
    net.asked.length = 0;
    expect(text(await loaded.read('models/weapons/AK.glb'))).toBe('ak');
    expect(net.asked).toEqual([]);
  });

  it('keeps what is read later in memory where there is no Cache API', async () => {
    const net = server({ ...files, 'models/weapons/AK.glb': 'ak', 'models/characters/John.glb': 'john' });
    const loaded = await createHdPack(BASE, net.get, undefined).load();
    loaded.release();
    net.asked.length = 0;
    expect(text(await loaded.read('models/weapons/AK.glb'))).toBe('ak');
    expect(text(await loaded.read('models/characters/John.glb'))).toBe('john');
    expect(net.asked).toEqual([]);
    // Anything else was read at startup; asking again fetches it.
    expect(text(await loaded.read('textures/b.webp'))).toBe('brick');
    expect(net.asked).toEqual(['textures/b.webp']);
  });

  it('does not count a half download as a whole one', async () => {
    const net = server(files);
    const disk = storage();
    const broken = (async (input: string, init?: RequestInit) =>
      String(input).endsWith('b.webp') ? new Response('', { status: 500 }) : net.get(input, init)) as typeof fetch;
    const pack = createHdPack(BASE, broken, disk.caches);
    await expect(pack.load()).rejects.toThrow('textures/b.webp: HTTP 500');
    expect(await pack.downloaded()).toBe(0);
  });

  it.each([
    'models/characters/John.glb',
    'models/weapons/AK.glb',
    'models/gear/Medkit.glb',
  ])('plays on without %s', async (path) => {
    const net = server({ ...files, [path]: 'model' });
    const disk = storage();
    const missing = (async (input: string, init?: RequestInit) =>
      String(input).endsWith(path) ? new Response('', { status: 404 }) : net.get(input, init)) as typeof fetch;
    const pack = createHdPack(BASE, missing, disk.caches);
    const loaded = await pack.load();
    expect(loaded.paths()).toEqual(Object.keys(files));
    expect(loaded.has(path)).toBe(false);
    expect(await pack.downloaded()).toBeGreaterThan(0);
  });

  it('tries a dropped model download once more', async () => {
    const path = 'models/characters/John.glb';
    const net = server({ ...files, [path]: 'john' });
    let drops = 1;
    const flaky = (async (input: string, init?: RequestInit) => {
      if (String(input).endsWith(path) && drops-- > 0) throw new TypeError('connection lost');
      return net.get(input, init);
    }) as typeof fetch;
    const shares: number[] = [];
    const loaded = await createHdPack(BASE, flaky, storage().caches).load((share) => shares.push(share));
    expect(loaded.has(path)).toBe(true);
    expect(text(await loaded.read(path))).toBe('john');
    expect(shares.at(-1)).toBe(1);
  });

  it('refuses a file that does not match the manifest, and fetches a damaged kept one again', async () => {
    const net = server(files);
    const disk = storage();
    const wrong = (async (input: string, init?: RequestInit) =>
      String(input).endsWith('a.glb') ? new Response('soldiex') : net.get(input, init)) as typeof fetch;
    await expect(createHdPack(BASE, wrong, disk.caches).load()).rejects.toThrow('does not match');

    const pack = createHdPack(BASE, net.get, disk.caches);
    await pack.load();
    disk.kept.set(`${BASE}${HD_ROOT}models/a.glb`, bytes('cut').buffer as ArrayBuffer);
    net.asked.length = 0;
    const loaded = await pack.load();
    expect(text(await loaded.read('models/a.glb'))).toBe('soldier');
    expect(net.asked).toEqual(['manifest.json', 'models/a.glb']);
  });

  it('starts from the kept manifest without reading or hashing the files again', async () => {
    const net = server(files);
    const disk = storage();
    await createHdPack(BASE, net.get, disk.caches).load();
    net.asked.length = 0;
    const hashed = vi.spyOn(crypto.subtle, 'digest');
    const match = vi.spyOn(await disk.caches.open(''), 'match');
    const shares: number[] = [];
    const loaded = await createHdPack(BASE, net.get, disk.caches).load((share) => shares.push(share));
    expect(shares).toEqual([1]);
    expect(match.mock.calls.every(([asked]) => String(asked).endsWith('manifest.json'))).toBe(true);
    expect(text(await loaded.read('models/a.glb'))).toBe('soldier');
    expect(hashed).not.toHaveBeenCalled();
    // Only the manifest is looked at on the network, behind.
    expect(net.asked).toEqual(['manifest.json']);
    hashed.mockRestore();
  });

  it('fetches a kept file again when it has gone from the cache', async () => {
    const net = server(files);
    const disk = storage();
    await createHdPack(BASE, net.get, disk.caches).load();
    disk.kept.delete(`${BASE}${HD_ROOT}models/a.glb`);
    net.asked.length = 0;
    const loaded = await createHdPack(BASE, net.get, disk.caches).load();
    expect(net.asked).toContain('models/a.glb');
    expect(net.asked).not.toContain('textures/b.webp');
    expect(text(await loaded.read('models/a.glb'))).toBe('soldier');
    // Gone after loading, it is fetched as it is read.
    loaded.release();
    disk.kept.delete(`${BASE}${HD_ROOT}textures/b.webp`);
    net.asked.length = 0;
    expect(text(await loaded.read('textures/b.webp'))).toBe('brick');
    expect(net.asked).toEqual(['textures/b.webp']);
  });

  it('picks up a changed pack: behind the same build at the next load, with a new one at once', async () => {
    const net = server({ ...files });
    const disk = storage();
    await createHdPack(BASE, net.get, disk.caches, 'first').load();
    net.files['models/a.glb'] = 'soldier two';

    // The same build starts from what is kept, and notes the newer manifest.
    const before = await createHdPack(BASE, net.get, disk.caches, 'first').load();
    expect(text(await before.read('models/a.glb'))).toBe('soldier');
    await vi.waitFor(() => expect(disk.manifest().recheck).toBe(true));
    const after = await createHdPack(BASE, net.get, disk.caches, 'first').load();
    expect(text(await after.read('models/a.glb'))).toBe('soldier two');
    expect(disk.manifest().recheck).toBeUndefined();

    net.files['models/a.glb'] = 'soldier three';
    const updated = await createHdPack(BASE, net.get, disk.caches, 'second').load();
    expect(text(await updated.read('models/a.glb'))).toBe('soldier three');
    expect(disk.manifest().build).toBe('second');
  });

  it('keeps the old build on an offline fallback after an update, and looks again once online', async () => {
    const net = server({ ...files });
    const disk = storage();
    await createHdPack(BASE, net.get, disk.caches, 'first').load();
    net.files['models/a.glb'] = 'soldier two';

    net.state.online = false;
    const offline = await createHdPack(BASE, net.get, disk.caches, 'second').load();
    expect(text(await offline.read('models/a.glb'))).toBe('soldier');
    expect(disk.manifest().build).toBe('first');

    net.state.online = true;
    const online = await createHdPack(BASE, net.get, disk.caches, 'second').load();
    expect(text(await online.read('models/a.glb'))).toBe('soldier two');
    expect(disk.manifest().build).toBe('second');
  });

  it('keeps a pending recheck flag across an offline start until back online', async () => {
    const net = server({ ...files });
    const disk = storage();
    await createHdPack(BASE, net.get, disk.caches, 'first').load();
    net.files['models/a.glb'] = 'soldier two';
    await createHdPack(BASE, net.get, disk.caches, 'first').load();
    await vi.waitFor(() => expect(disk.manifest().recheck).toBe(true));

    net.state.online = false;
    const offline = await createHdPack(BASE, net.get, disk.caches, 'first').load();
    expect(text(await offline.read('models/a.glb'))).toBe('soldier');
    expect(disk.manifest().recheck).toBe(true);

    net.state.online = true;
    const online = await createHdPack(BASE, net.get, disk.caches, 'first').load();
    expect(text(await online.read('models/a.glb'))).toBe('soldier two');
    expect(disk.manifest().recheck).toBeUndefined();
  });

  it('starts fast with an optional file missing, and fetches it when first read', async () => {
    const path = 'models/characters/John.glb';
    const net = server({ ...files, [path]: 'john' });
    const disk = storage();
    const missing = (async (input: string, init?: RequestInit) =>
      String(input).endsWith(path) ? new Response('', { status: 404 }) : net.get(input, init)) as typeof fetch;
    await createHdPack(BASE, missing, disk.caches).load();
    net.asked.length = 0;
    const hashed = vi.spyOn(crypto.subtle, 'digest');
    const shares: number[] = [];
    const loaded = await createHdPack(BASE, net.get, disk.caches).load((share) => shares.push(share));
    expect(shares).toEqual([1]);
    expect(hashed).not.toHaveBeenCalled();
    expect(net.asked).toEqual(['manifest.json']);
    expect(text(await loaded.read(path))).toBe('john');
    expect(net.asked).toEqual(['manifest.json', path]);
    hashed.mockRestore();
  });

  it('checks every kept file again after HD 3D failed on them', async () => {
    const net = server(files);
    const disk = storage();
    await createHdPack(BASE, net.get, disk.caches).load();
    // Damaged without changing size.
    disk.kept.set(`${BASE}${HD_ROOT}models/a.glb`, bytes('damaged').buffer as ArrayBuffer);
    await createHdPack(BASE, net.get, disk.caches).recheck();
    const loaded = await createHdPack(BASE, net.get, disk.caches).load();
    expect(text(await loaded.read('models/a.glb'))).toBe('soldier');
  });
});
