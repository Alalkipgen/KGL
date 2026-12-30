import { readFileSync } from 'node:fs';
import { Mesh, type BufferGeometry } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { ARSENAL, botWeapon, fit, THROWN, weaponPath } from '../../src/render/hd/arsenal.ts';
import { BOT_VARIANTS } from '../../src/sim/combat.ts';
import { BOT_KINDS, WEAPONS } from '../../src/sim/weapons.ts';
import { sources } from '../../tools/hd-pack/sources.ts';

/** A model of the pack as the game reads it, without its textures, which Node cannot decode. */
async function geometry(name: string): Promise<BufferGeometry> {
  const data = readFileSync(`public/hd-pack/v1/${weaponPath(name)}`);
  const length = data.readUInt32LE(12);
  const json = JSON.parse(data.toString('utf8', 20, 20 + length));
  delete json.images;
  delete json.textures;
  for (const material of json.materials) {
    delete material.normalTexture;
    delete material.pbrMetallicRoughness.baseColorTexture;
    delete material.pbrMetallicRoughness.metallicRoughnessTexture;
  }
  const text = Buffer.from(JSON.stringify(json).padEnd(length));
  if (text.length !== length) throw new Error('the header grew');
  const bytes = new Uint8Array(data);
  bytes.set(text, 20);
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer, '');
  let found: BufferGeometry | undefined;
  gltf.scene.traverse((object) => {
    if (object instanceof Mesh) found ??= object.geometry;
  });
  return found!;
}

const supplied = Object.keys(sources.weapons).map((path) => path.slice('weapons/'.length, -'.glb'.length));

describe('Weapon models', () => {
  it('has a fit for every Weapon, throwable and Bot rifle, and for every file supplied', () => {
    const names = [...WEAPONS.map((w) => w.name), ...THROWN, 'MA1'];
    expect(Object.keys(ARSENAL).sort()).toEqual([...names].sort());
    const paths = names.map(weaponPath);
    for (const name of supplied) expect(paths).toContain(`models/weapons/${name}.glb`);
  });

  it.each(supplied)('fits the %s to its size, muzzle forward, within its budget', async (file) => {
    const name = Object.keys(ARSENAL).find((n) => weaponPath(n) === `models/weapons/${file}.glb`)!;
    const spec = ARSENAL[name];
    const shape = await geometry(name);
    const { muzzle, fore } = fit(shape, spec);
    const { min, max } = shape.boundingBox!;
    const triangles = shape.getIndex()!.count / 3;
    if (THROWN.includes(name)) {
      expect(triangles).toBeLessThanOrEqual(1_800);
      expect(max.y - min.y).toBeCloseTo(spec.size, 3);
      // Turning about its middle, near enough: the file's own middle is not exactly at its half height.
      expect(max.y + min.y).toBeCloseTo(0, 2);
      return;
    }
    // The RPG's file is in parts, which tear if cut as far; only the player ever holds it.
    const long = name === 'RPG' ? 13_000 : 5_500;
    expect(triangles).toBeLessThanOrEqual(['Knife', 'Pistol', 'Magnum'].includes(name) ? 3_000 : long);
    if (spec.stands) {
      expect(max.y - min.y).toBeCloseTo(spec.size, 3);
      expect(min.y).toBeCloseTo(0, 3);
    } else {
      expect(max.z - min.z).toBeCloseTo(spec.size, 3);
      // The muzzle is the front of the gun, ahead of the grip at the origin.
      expect(muzzle.z).toBeLessThan(min.z + 0.04);
      expect(max.z).toBeGreaterThan(0);
      expect(muzzle.y).toBeGreaterThan(0);
    }
    expect(muzzle.z).toBeLessThan(0);
    if (fore) expect(fore[2]).toBeLessThan(0);
  });

  it('arms Bots by kind, and riflemen by Bot Variant', () => {
    const kind = (name: string) => BOT_KINDS.findIndex((k) => k.name === name);
    for (const variant of BOT_VARIANTS) {
      expect(botWeapon(kind('Heavy'), variant)).toBe('LMG');
      expect(botWeapon(kind('Marksman'), variant)).toBe('Sniper');
      expect(botWeapon(kind('Rusher'), variant)).toBe('SMG');
    }
    expect(BOT_VARIANTS.map((variant) => botWeapon(kind('Rifle'), variant))).toEqual(['MA1', 'Type 81', 'AK']);
  });
});
