import { BoxGeometry, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ARSENAL, type Gun } from '../../src/render/hd/arsenal.ts';
import { createViewModel } from '../../src/render/viewmodel.ts';
import type { Combat } from '../../src/sim/combat.ts';
import { WEAPON, WEAPONS } from '../../src/sim/weapons.ts';

const material = new MeshBasicMaterial();
const gun = (name: string, muzzle: number): Gun => ({
  geometry: new BoxGeometry(),
  material,
  muzzle: new Vector3(0, 0.1, -muzzle),
  view: ARSENAL[name].view,
});

describe('first-person Weapon', () => {
  it('keeps the muzzle of each Weapon the view moves apart from the others', () => {
    const guns: Record<string, Gun> = { RPG: gun('RPG', 0.9), Mortar: gun('Mortar', 0.3) };
    const loaded = new Set(Object.keys(guns));
    const view = createViewModel();
    view.useModels(new Map(), material, material, (name) => (loaded.has(name) ? guns[name] : undefined));
    let flash: Mesh | undefined;
    view.scene.traverse((object) => {
      if (object instanceof Mesh && (object.material as MeshBasicMaterial).depthWrite === false) flash = object;
    });
    const show = (weapon: number) => {
      view.update(
        { weapon, status: 'fighting', third: false, scoped: false, reloading: 0, healing: 0 } as Combat['state'],
        1 / 60,
        0,
        0,
      );
      return flash!.position.clone();
    };
    expect(WEAPONS[WEAPON.rpg].name).toBe('RPG');
    const rpg = show(WEAPON.rpg);
    const mortar = show(WEAPON.mortar);
    expect(mortar.z).not.toBeCloseTo(rpg.z, 2);
    // Read again after the arsenal let it go: until then its muzzle is still where it was.
    loaded.delete('RPG');
    expect(show(WEAPON.rpg)).toEqual(rpg);
  });

  it('hides the Weapon while it is holstered', () => {
    const view = createViewModel();
    const state = { weapon: WEAPON.m4, status: 'fighting', third: false, scoped: false, reloading: 0, healing: 0 };
    view.update({ ...state, holstered: false } as unknown as Combat['state'], 1 / 60, 0, 0);
    expect(view.visible).toBe(true);
    view.update({ ...state, holstered: true } as unknown as Combat['state'], 1 / 60, 0, 0);
    expect(view.visible).toBe(false);
  });
});
