import { BoxGeometry, Mesh, MeshStandardMaterial, Texture, Group } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createArsenal, weaponPath } from '../../src/render/hd/arsenal.ts';
import type { HdFiles } from '../../src/render/graphics-mode.ts';
import type { Loaders } from '../../src/render/hd/loader.ts';

const NAMES = ['AK', 'SMG', 'Sniper', 'LMG'];

/** An arsenal whose files are one-box models, each with a texture that counts its disposals. */
function arsenal(now?: () => number) {
  const textures: Record<string, Texture> = {};
  /** Reads held back until let go, and paths whose next reads fail. */
  const gates = new Map<string, () => void>();
  const gated = new Set<string>();
  const broken = new Map<string, number>();
  const reads: string[] = [];
  const files = {
    has: () => true,
    read: async (path: string) => {
      reads.push(path);
      if (gated.has(path)) await new Promise<void>((open) => gates.set(path, open));
      const failures = broken.get(path) ?? 0;
      if (failures) {
        broken.set(path, failures - 1);
        throw new TypeError('Failed to fetch');
      }
      return new TextEncoder().encode(path).buffer as ArrayBuffer;
    },
  } as unknown as HdFiles;
  const loaders = {
    anisotropy: 1,
    models: {
      parseAsync: async (data: ArrayBuffer) => {
        const map = new Texture();
        textures[new TextDecoder().decode(data)] = map;
        vi.spyOn(map, 'dispose');
        return { scene: new Group().add(new Mesh(new BoxGeometry(), new MeshStandardMaterial({ map }))) };
      },
    },
  } as unknown as Loaders;
  const made = createArsenal(files, loaders, now);
  const hold = async (name: string) => {
    await vi.waitFor(() => expect(made.hold(name)).toBeDefined());
    return made.hold(name)!;
  };
  const disposed = (name: string) => vi.mocked(textures[weaponPath(name)].dispose).mock.calls.length;
  return { made, hold, disposed, gates, gated, broken, reads };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Weapons in hand', () => {
  it('reads Weapons ahead, so they are there when first held', async () => {
    const { made, reads, disposed } = arsenal();
    const ready: unknown[] = [];
    await made.warm(['M4', 'Pistol'], (gun) => ready.push(gun));
    expect(ready).toHaveLength(2);
    expect(made.hold('M4')).toBe(ready[0]);
    expect(made.hold('Pistol')).toBe(ready[1]);
    expect(reads).toHaveLength(2);
    expect(['M4', 'Pistol'].map(disposed)).toEqual([0, 0]);
  });

  it('keeps the last three held on the GPU and frees only the longest unheld', async () => {
    const { hold, disposed } = arsenal();
    const first = await hold(NAMES[0]);
    for (const name of NAMES.slice(1, 3)) await hold(name);
    expect(NAMES.slice(0, 3).map(disposed)).toEqual([0, 0, 0]);
    expect(await hold(NAMES[0])).toBe(first);
    await hold(NAMES[3]);
    expect(NAMES.map(disposed)).toEqual([0, 1, 0, 0]);
  });

  it('frees as soon as a fourth is read, never the one in hand', async () => {
    const { made, hold, gated, gates, disposed } = arsenal();
    for (const name of NAMES.slice(0, 3)) await hold(name);
    // Switched away from the first before the others arrive: the first is in hand still.
    await hold(NAMES[0]);
    gated.add(weaponPath(NAMES[3]));
    expect(made.hold(NAMES[3])).toBeUndefined();
    await settle();
    gates.get(weaponPath(NAMES[3]))!();
    await settle();
    await settle();
    expect(NAMES.map(disposed)).toEqual([0, 1, 0, 0]);
  });

  it('asks again for one that failed to load, after a while', async () => {
    let time = 0;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { made, broken, reads } = arsenal(() => time);
    broken.set(weaponPath('AK'), 1);
    expect(made.hold('AK')).toBeUndefined();
    await settle();
    expect(made.hold('AK')).toBeUndefined();
    await settle();
    expect(reads).toHaveLength(1);
    time = 2001;
    await vi.waitFor(() => expect(made.hold('AK')).toBeDefined());
    expect(reads).toHaveLength(2);
    warn.mockRestore();
  });
});
