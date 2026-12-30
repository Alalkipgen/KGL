import { BoxGeometry, Mesh, MeshStandardMaterial, Texture, Group } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createArsenal, weaponPath } from '../../src/render/hd/arsenal.ts';
import type { HdFiles } from '../../src/render/graphics-mode.ts';
import type { Loaders } from '../../src/render/hd/loader.ts';

const NAMES = ['AK', 'SMG', 'Sniper', 'LMG'];

/** An arsenal whose files are one-box models, each with a texture that counts its disposals. */
function arsenal() {
  const textures: Record<string, Texture> = {};
  const files = {
    has: () => true,
    read: async (path: string) => new TextEncoder().encode(path).buffer as ArrayBuffer,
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
  const made = createArsenal(files, loaders);
  const hold = async (name: string) => {
    await vi.waitFor(() => expect(made.hold(name)).toBeDefined());
    return made.hold(name)!;
  };
  const disposed = (name: string) => vi.mocked(textures[weaponPath(name)].dispose).mock.calls.length;
  return { hold, disposed };
}

describe('Weapons in hand', () => {
  it('keeps the last three held on the GPU and frees only the longest unheld', async () => {
    const { hold, disposed } = arsenal();
    const first = await hold(NAMES[0]);
    for (const name of NAMES.slice(1, 3)) await hold(name);
    expect(NAMES.slice(0, 3).map(disposed)).toEqual([0, 0, 0]);
    expect(await hold(NAMES[0])).toBe(first);
    await hold(NAMES[3]);
    expect(NAMES.map(disposed)).toEqual([0, 1, 0, 0]);
  });
});
