import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createHdPack, graphicsMode, HD_ROOT } from '../../src/render/graphics-mode.ts';

const BASE = 'https://kgl.test/';
const bytes = (text: string) => new TextEncoder().encode(text);
const sha = (text: string) => createHash('sha256').update(bytes(text)).digest('hex');

/** A tiny HD Pack served from memory, which the tests can change or take offline. */
function server(files: Record<string, string>) {
  const listed = Object.entries(files).map(([path, text]) => ({ path, bytes: bytes(text).length, sha256: sha(text) }));
  const manifest = { version: 1, bytes: listed.reduce((sum, f) => sum + f.bytes, 0), files: listed };
  const asked: string[] = [];
  const state = { online: true };
  const get = (async (input: string) => {
    if (!state.online) throw new TypeError('offline');
    const path = String(input).slice(`${BASE}${HD_ROOT}`.length);
    asked.push(path);
    if (path === 'manifest.json') return new Response(JSON.stringify(manifest));
    return path in files ? new Response(files[path]) : new Response('', { status: 404 });
  }) as typeof fetch;
  return { get, asked, state };
}

/** The parts of CacheStorage that the HD Pack uses. */
function storage() {
  const kept = new Map<string, ArrayBuffer>();
  const cache = {
    match: async (url: string) => (kept.has(url) ? new Response(kept.get(url)!.slice(0)) : undefined),
    put: async (url: string, response: Response) => void kept.set(url, await response.arrayBuffer()),
  };
  return { kept, caches: { open: async () => cache } as unknown as CacheStorage };
}

describe('Graphics Mode', () => {
  it('takes `?hd` over the kept setting', () => {
    expect(graphicsMode(new URLSearchParams(''), 'classic')).toBe('classic');
    expect(graphicsMode(new URLSearchParams(''), 'hd')).toBe('hd');
    expect(graphicsMode(new URLSearchParams('hd=1'), 'classic')).toBe('hd');
    expect(graphicsMode(new URLSearchParams('hd'), 'classic')).toBe('hd');
    expect(graphicsMode(new URLSearchParams('hd=0'), 'hd')).toBe('classic');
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
    expect([...loaded.keys()]).toEqual(Object.keys(files));
    expect(shares.at(-1)).toBe(1);
    expect(await pack.downloaded()).toBe(12);

    net.state.online = false;
    const again = await pack.load();
    expect(new TextDecoder().decode(again.get('textures/b.webp'))).toBe('brick');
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

  it('plays on without a character model that fails, but not without any other file', async () => {
    const net = server({ ...files, 'models/characters/John.glb': 'john' });
    const disk = storage();
    const missing = (async (input: string, init?: RequestInit) =>
      String(input).endsWith('John.glb') ? new Response('', { status: 404 }) : net.get(input, init)) as typeof fetch;
    const pack = createHdPack(BASE, missing, disk.caches);
    const loaded = await pack.load();
    expect([...loaded.keys()]).toEqual(Object.keys(files));
    expect(await pack.downloaded()).toBeGreaterThan(0);
  });

  it('refuses a file that does not match the manifest, and fetches a damaged kept one again', async () => {
    const net = server(files);
    const disk = storage();
    const wrong = (async (input: string, init?: RequestInit) =>
      String(input).endsWith('a.glb') ? new Response('soldiex') : net.get(input, init)) as typeof fetch;
    await expect(createHdPack(BASE, wrong, disk.caches).load()).rejects.toThrow('does not match');

    const pack = createHdPack(BASE, net.get, disk.caches);
    await pack.load();
    disk.kept.set(`${BASE}${HD_ROOT}models/a.glb`, bytes('damaged').buffer);
    net.asked.length = 0;
    const loaded = await pack.load();
    expect(new TextDecoder().decode(loaded.get('models/a.glb'))).toBe('soldier');
    expect(net.asked).toEqual(['manifest.json', 'models/a.glb']);
  });
});