/** The throwables in flight as their models, tumbling; one instanced draw for each kind in the air. */
import { DynamicDrawUsage, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { MAX_PROJECTILES, type Projectile, type ProjectileKind } from '../../sim/combat';
import type { Gun } from './arsenal';

/** Radians a second they turn over. */
const SPIN = 9;
const NAMES: Partial<Record<ProjectileKind, string>> = { frag: 'Frag', molotov: 'Molotov', smoke: 'Smoke' };

export function createThrown(models: ReadonlyMap<string, Gun>) {
  const meshes = new Map<ProjectileKind, InstancedMesh>();
  for (const [kind, name] of Object.entries(NAMES) as [ProjectileKind, string][]) {
    const gun = models.get(name);
    if (!gun) continue;
    const mesh = new InstancedMesh(gun.geometry, gun.material, MAX_PROJECTILES);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    meshes.set(kind, mesh);
  }
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const over = new Vector3();
  const at = new Vector3();
  const one = new Vector3(1, 1, 1);

  return {
    meshes: [...meshes.values()],
    has: (kind: ProjectileKind) => meshes.has(kind),
    draw(projectiles: readonly Projectile[], clock: number) {
      for (const mesh of meshes.values()) mesh.count = 0;
      for (const p of projectiles) {
        const mesh = p.active ? meshes.get(p.kind) : undefined;
        if (!mesh) continue;
        // End over end, about the level axis across its flight.
        over.set(p.vz, 0, -p.vx);
        if (over.lengthSq() < 1e-4) over.set(1, 0, 0);
        turn.setFromAxisAngle(over.normalize(), clock * SPIN);
        mesh.setMatrixAt(mesh.count++, matrix.compose(at.set(p.x, p.y, p.z), turn, one));
      }
      for (const mesh of meshes.values()) {
        mesh.visible = mesh.count > 0;
        // Nothing to upload for a kind with none in the air.
        if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
