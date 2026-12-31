/**
 * The owner's loot, fighter jet and UAV in HD 3D: loot bobbing and turning slowly, one instanced draw for
 * each kind lying about. Kinds without a model keep the boxes.
 */
import { DynamicDrawUsage, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { MAX_PICKUPS, type Pickup } from '../../sim/combat';
import type { Aircraft, Loot } from '../fx';
import type { OwnerModel } from './models';

const NAMES: Record<Pickup['kind'], string> = { health: 'Medkit', armor: 'Armor', ammo: 'AmmoCrate' };
/** Height of the lowest point, metres, and how far it bobs. */
const FLOAT = 0.3;
const BOB = 0.08;

export function createGear(models: ReadonlyMap<string, OwnerModel>) {
  const loot = new Map<Pickup['kind'], InstancedMesh>();
  for (const [kind, name] of Object.entries(NAMES) as [Pickup['kind'], string][]) {
    const model = models.get(name);
    if (!model) continue;
    const mesh = new InstancedMesh(model.geometry, model.material, MAX_PICKUPS);
    // Rewritten every frame as the loot bobs and turns.
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    loot.set(kind, mesh);
  }
  const single = (name: string) => {
    const model = models.get(name);
    if (!model) return undefined;
    const mesh = new Mesh(model.geometry, model.material);
    mesh.visible = false;
    return mesh;
  };
  const jet = single('FighterJet');
  const uav = single('UAV');
  const move = (mesh: Mesh): NonNullable<Aircraft['jet']> => (place) => {
    mesh.visible = !!place;
    if (!place) return;
    mesh.position.set(place.x, place.y, place.z);
    mesh.rotation.y = place.turn;
  };
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const at = new Vector3();
  const one = new Vector3(1, 1, 1);

  return {
    meshes: [...loot.values(), ...[jet, uav].filter((mesh) => mesh !== undefined)],
    loot: {
      has: (kind) => loot.has(kind),
      draw(pickups, clock) {
        for (const mesh of loot.values()) mesh.count = 0;
        for (const p of pickups) {
          const mesh = p.active ? loot.get(p.kind) : undefined;
          if (!mesh) continue;
          turn.setFromAxisAngle(up, clock * 1.6);
          at.set(p.x, FLOAT + Math.sin(clock * 3 + p.x) * BOB, p.z);
          mesh.setMatrixAt(mesh.count++, matrix.compose(at, turn, one));
        }
        for (const mesh of loot.values()) {
          mesh.visible = mesh.count > 0;
          if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
        }
      },
    } satisfies Loot,
    aircraft: { jet: jet && move(jet), uav: uav && move(uav) } satisfies Aircraft,
  };
}
