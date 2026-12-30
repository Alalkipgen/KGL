import { BoxGeometry, InstancedMesh, MeshStandardMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Gun } from '../../src/render/hd/arsenal.ts';
import { createThrown } from '../../src/render/hd/thrown.ts';
import type { Projectile } from '../../src/sim/combat.ts';

const gun = () => ({ geometry: new BoxGeometry(), material: new MeshStandardMaterial(), muzzle: new Vector3() }) as Gun;

describe('HD throwables', () => {
  it('upload a kind only while one of it is in the air', () => {
    const thrown = createThrown(new Map([['Frag', gun()]]));
    const [mesh] = thrown.meshes as InstancedMesh[];
    const frag = { active: true, kind: 'frag', x: 0, y: 1, z: 0, vx: 1, vz: 0 } as Projectile;
    const version = () => mesh.instanceMatrix.version;
    thrown.draw([], 0);
    expect([mesh.visible, version()]).toEqual([false, 0]);
    thrown.draw([frag], 0.1);
    expect([mesh.visible, version()]).toEqual([true, 1]);
    thrown.draw([{ ...frag, active: false }], 0.2);
    expect([mesh.visible, version()]).toEqual([false, 1]);
  });
});
