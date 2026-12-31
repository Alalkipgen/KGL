/**
 * The Squad as Character Figures: one instanced mesh of bodies and one of legs for all of them, each mate
 * tinted its own way, standing, crouching, walking and, DOWN, lying on its back.
 */
import { Color, Matrix4, type Object3D } from 'three';
import { MAX_BOTS } from '../sim/combat';
import { MAX_SQUAD, type Mate, type OperatorId } from '../sim/squad';
import { bodyShapes, createInstances, figureMaterial, legGeometry, type BlobShadows, type Outfit } from './figure';
import { held, OUTFIT } from './player';
import type { Pose } from './poses';

/** Draws the Squad of a fight. */
export interface SquadFigures {
  meshes: Object3D[];
  /** Draws a captive mate too; where it cannot, the compound's scenery draws her. */
  drawsCaptive: boolean;
  /** Leaves out the mates `skip` marks, which another view draws. */
  update(mates: readonly Mate[], seconds: number, camera?: Pose, skip?: readonly boolean[]): void;
}

/** The player's own colours, so the Squad is never taken for Bots. */
const MATE_OUTFIT: Outfit = { ...OUTFIT, tinted: true };
const TINTS: Record<OperatorId, Color> = {
  john: new Color(1, 1, 1),
  peter: new Color(1.6, 1.15, 0.7),
  samuel: new Color(0.9, 0.9, 1.5),
  dedee: new Color(2.1, 0.75, 1),
};
const HIP = 0.8;
/** Stride metres to radians of the walk cycle. */
const PACE = 3.6;

export function createSquadFigures(shadows: BlobShadows): SquadFigures {
  const { material } = figureMaterial();
  const shapes = bodyShapes(MATE_OUTFIT, 'aim');
  for (const [w, h, d, x, y, z, colour] of held('M4')) shapes.box([w, h, d], [x, y, z], colour);
  const body = createInstances(shapes.geometry(), material, MAX_SQUAD);
  const legs = createInstances(legGeometry(MATE_OUTFIT), material, MAX_SQUAD * 2);
  for (const { mesh } of [body, legs]) {
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
  }
  const root = new Matrix4();
  const part = new Matrix4();
  const step = new Matrix4();
  /** How far each has toppled, radians. */
  const fall = new Array<number>(MAX_SQUAD).fill(0);

  return {
    meshes: [body.mesh, legs.mesh],
    drawsCaptive: false,
    update(mates, seconds, _camera, skip) {
      let n = 0;
      for (let i = 0; i < MAX_SQUAD; i++) {
        const mate = mates[i];
        const shown = mate?.active && !skip?.[i];
        const down = shown && (mate.down || mate.lost);
        fall[i] = down ? Math.min(Math.PI / 2, fall[i] + seconds * 5) : 0;
        if (!shown) {
          shadows.set(MAX_BOTS + 1 + i, 0, 0, 0);
          continue;
        }
        const tipped = fall[i] / (Math.PI / 2);
        const crouch = mate.crouched && !down ? 1 : 0;
        const hip = crouch ? 0.45 : HIP;
        const phase = mate.stride * PACE;
        const walking = mate.moving && !down ? 1 : 0;
        const bob = -Math.abs(Math.sin(phase)) * 0.035 * walking;
        root.makeRotationY(mate.yaw).setPosition(mate.x, bob + 0.15 * tipped, mate.z);
        if (tipped) root.multiply(step.makeRotationX(fall[i]));
        const tint = TINTS[mate.id];

        part.makeTranslation(0, hip, crouch * 0.05);
        part.multiply(step.makeRotationX(-0.35 * crouch));
        part.multiply(step.makeTranslation(0, -HIP, 0));
        body.mesh.setMatrixAt(n, step.multiplyMatrices(root, part));
        body.tint.setXYZ(n, tint.r, tint.g, tint.b);

        for (let side = 0; side < 2; side++) {
          const way = side ? -1 : 1;
          let angle = Math.sin(phase) * 0.55 * way * walking;
          let bend = 0.06 + Math.max(0, Math.cos(phase) * way) * 0.95 * walking;
          if (crouch) [angle, bend] = side ? [-0.2, 1.7] : [1.45, 1.45];
          // On its back, one knee is up.
          else if (down && side) [angle, bend] = [0.6 * tipped, 1.1 * tipped];
          part.makeTranslation(side ? 0.11 : -0.11, hip, crouch * 0.05);
          part.multiply(step.makeRotationX(angle));
          const k = n * 2 + side;
          legs.mesh.setMatrixAt(k, step.multiplyMatrices(root, part));
          legs.bend.setX(k, bend);
          legs.tint.setXYZ(k, tint.r, tint.g, tint.b);
        }
        shadows.set(MAX_BOTS + 1 + i, mate.x, mate.z, 1 + 0.6 * tipped);
        n++;
      }
      body.mesh.count = n;
      legs.mesh.count = n * 2;
      body.mesh.visible = legs.mesh.visible = n > 0;
      body.mesh.instanceMatrix.needsUpdate = legs.mesh.instanceMatrix.needsUpdate = true;
      body.tint.needsUpdate = legs.tint.needsUpdate = legs.bend.needsUpdate = true;
    },
  };
}
