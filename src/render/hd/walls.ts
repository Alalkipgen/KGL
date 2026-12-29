/** The shield walls in HD 3D: sandbags, one model stretched to each wall's length. */
import { InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import type { Combat } from '../../sim/combat';

/** The model's length, metres. */
const LENGTH = 2.8;
const CAPACITY = 24;

export function createWalls(geometry: BufferGeometry, material: Material) {
  const mesh = new InstancedMesh(geometry, material, CAPACITY);
  mesh.count = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  const place = new Matrix4();
  const at = new Vector3();
  const turn = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const size = new Vector3(1, 1, 1);
  const shown = new Float32Array(CAPACITY * 4);
  return {
    mesh,
    /** Called each frame with all walls, the active ones drawn. */
    draw(walls: Combat['walls']) {
      let n = 0;
      let changed = false;
      for (const w of walls) {
        if (!w.active || n >= CAPACITY) continue;
        const k = n * 4;
        if (shown[k] !== w.ax || shown[k + 1] !== w.az || shown[k + 2] !== w.bx || shown[k + 3] !== w.bz) {
          shown[k] = w.ax;
          shown[k + 1] = w.az;
          shown[k + 2] = w.bx;
          shown[k + 3] = w.bz;
          changed = true;
        }
        const dx = w.bx - w.ax;
        const dz = w.bz - w.az;
        turn.setFromAxisAngle(up, Math.atan2(-dz, dx));
        size.x = Math.hypot(dx, dz) / LENGTH;
        mesh.setMatrixAt(n, place.compose(at.set(w.ax + dx / 2, 0, w.az + dz / 2), turn, size));
        n++;
      }
      if (n !== mesh.count) changed = true;
      mesh.count = n;
      mesh.visible = n > 0;
      if (changed) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
