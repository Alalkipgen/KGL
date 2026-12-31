/**
 * The Squad in HD 3D: each squadmate as its Playable Character, posed by the Mixamo Rig as the player is,
 * with their rifles drawn together in one call and a soft round shadow under each in place of a sun shadow.
 * A model is read when a squad needs it and freed when the player takes that character. Until one is read,
 * or where it is missing, the Classic figure stands in.
 */
import { DynamicDrawUsage, Group, InstancedMesh, Mesh } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MAX_SQUAD, type Mate, type OperatorId } from '../../sim/squad';
import { CROUCH_EYE, EYE_HEIGHT } from '../../sim/sim-loop';
import { WEAPON } from '../../sim/weapons';
import { createBlobShadows } from '../figure';
import type { PlayerPose } from '../player';
import type { Pose } from '../poses';
import type { SquadFigures } from '../squad';
import { HORIZONTAL_FOV, pitchSpread } from '../view-size';
import type { Gun } from './arsenal';
import { release, TALL } from './character';
import { createMixamoFigure, type MixamoFigure } from './mixamo';

/** A squadmate is left out beyond the sides of the screen, widened for a body standing on the edge. */
const SPREAD = Math.tan(((HORIZONTAL_FOV + 8) * Math.PI) / 360);
const MARGIN = 1.2;

export interface HdSquad extends SquadFigures {
  /** Reads the models of `ids` and frees the rest. */
  prepare(ids: readonly OperatorId[]): void;
}

interface Entry {
  model?: GLTF;
  figure?: MixamoFigure;
}

function inView(mate: Mate, camera: Pose): boolean {
  const dx = mate.x - camera.x;
  const dz = mate.z - camera.z;
  const sin = Math.sin(camera.yaw);
  const cos = Math.cos(camera.yaw);
  const ahead = -dx * sin - dz * cos;
  return ahead > -MARGIN && Math.abs(dx * cos - dz * sin) < ahead * SPREAD * pitchSpread(camera.pitch) + MARGIN;
}

export function createHdSquad(
  load: (id: OperatorId) => Promise<GLTF | undefined>,
  rifle: Gun | undefined,
  stand: SquadFigures,
): HdSquad {
  const root = new Group();
  const rifles = rifle && new InstancedMesh(rifle.geometry, rifle.material, MAX_SQUAD);
  if (rifles) {
    rifles.instanceMatrix.setUsage(DynamicDrawUsage);
    rifles.frustumCulled = false;
    rifles.receiveShadow = true;
    rifles.count = 0;
    rifles.visible = false;
    root.add(rifles);
  }
  const blobs = createBlobShadows(MAX_SQUAD);
  blobs.mesh.visible = false;
  root.add(blobs.mesh);
  const cache = new Map<OperatorId, Entry>();
  /** The figures read, listed apart so a frame makes no iterator. */
  const figures: MixamoFigure[] = [];
  // prettier-ignore
  const pose: PlayerPose = { x: 0, z: 0, yaw: 0, eye: EYE_HEIGHT, lean: 0, weapon: WEAPON.m4, down: false, fore: rifle?.fore };
  const skip = new Array<boolean>(MAX_SQUAD).fill(false);
  /** Whether the Classic figures stood in for a squadmate last time. */
  let standing = true;

  async function read(id: OperatorId, entry: Entry) {
    const model = await load(id);
    // Freed while it was read.
    if (cache.get(id) !== entry) return release(model);
    if (!model) return;
    const figure = createMixamoFigure(model.scene, TALL, null);
    figure.root.traverse((object) => {
      if (object instanceof Mesh) object.castShadow = false;
    });
    entry.model = model;
    entry.figure = figure;
    figures.push(figure);
    root.add(figure.root);
  }

  function prepare(ids: readonly OperatorId[]) {
    for (const [id, entry] of cache) {
      if (ids.includes(id)) continue;
      cache.delete(id);
      if (!entry.figure) continue;
      figures.splice(figures.indexOf(entry.figure), 1);
      root.remove(entry.figure.root);
      release(entry.model, entry.figure);
    }
    for (const id of ids) {
      if (cache.has(id)) continue;
      const entry: Entry = {};
      cache.set(id, entry);
      read(id, entry).catch(console.warn);
    }
  }

  return {
    meshes: [root, ...stand.meshes],
    drawsCaptive: true,
    prepare,
    update(mates: readonly Mate[], seconds: number, camera?: Pose) {
      for (let k = 0; k < figures.length; k++) figures[k].hide();
      let drawn = 0;
      let armed = 0;
      let unready = false;
      for (let i = 0; i < MAX_SQUAD; i++) {
        const mate = mates[i];
        const figure = mate?.active ? cache.get(mate.id)?.figure : undefined;
        skip[i] = !!figure;
        unready ||= !!mate?.active && !figure;
        blobs.set(i, 0, 0, 0);
        if (!figure || (camera && !inView(mate, camera))) continue;
        pose.x = mate.x;
        pose.z = mate.z;
        pose.yaw = mate.yaw;
        pose.eye = mate.crouched ? CROUCH_EYE : EYE_HEIGHT;
        pose.down = mate.down || mate.lost;
        pose.aim = !pose.down && mate.target >= 0;
        // A captive's arms hang free; one with nothing to do looks about, each to its own beat.
        pose.unarmed = !!mate.captive;
        pose.seed = i + 1;
        pose.idle = !mate.moving && !pose.aim && !pose.down && !mate.captive;
        pose.fired = mate.flash > 0;
        figure.update(pose, seconds);
        // A captive holds no rifle.
        if (rifles && !mate.captive) {
          figure.holder.updateWorldMatrix(true, false);
          rifles.setMatrixAt(armed++, figure.holder.matrixWorld);
        }
        // Down, the figure lies forward of its feet.
        const lie = pose.down ? 0.8 : 0;
        blobs.set(i, mate.x - Math.sin(mate.yaw) * lie, mate.z - Math.cos(mate.yaw) * lie, pose.down ? 1.6 : 1);
        drawn++;
      }
      blobs.mesh.visible = drawn > 0;
      if (rifles) {
        rifles.count = armed;
        rifles.visible = armed > 0;
        if (armed > 0) rifles.instanceMatrix.needsUpdate = true;
      }
      // The Classic figures stand in only until a model is read, and once more to clear them away.
      if (unready || standing) stand.update(mates, seconds, camera, skip);
      standing = unready;
    },
  };
}
