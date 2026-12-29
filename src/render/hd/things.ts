/**
 * HD 3D's trees, vehicles, stalls and goods: the real 3D models, instanced where the city has its own, which
 * the city shader hides within the same reach of the same centre. Each frame only what is in or near the
 * view is drawn, the far ones from lighter models that cast no shadow.
 */
import {
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
  type MeshDepthMaterial,
  type PerspectiveCamera,
} from 'three';
import { PROP } from '../../world/format';
import { isPlant, SWAP_MODELS, swapReach, type Swapped } from '../swap';

/** Metres the camera moves before the props within reach are listed again. */
const STEP = 4;
/** Metres within which props are drawn whichever way the camera looks, so their shadows never pop. */
const KEEP = 34;
/** Metres beyond which a model's lighter `_far` copy is drawn. */
const FAR = 40;
/** Instances one mesh holds, more than a street ever has in view. */
const CAPACITY = 900;

/** Paint for the parts each instance tints, chosen by the prop's variant. */
const TINTS: Partial<Record<number, number[]>> = {
  [PROP.truck]: [0xb03a2e, 0x2e5e9e, 0xd9d6cc, 0x3f7f55],
  [PROP.tuktuk]: [0x2f6b45, 0x2b5ca8, 0xb3322b],
  [PROP.bike]: [0xb3322b, 0x2b5ca8, 0x2b2b30, 0x2f7f52, 0xd8d6cf, 0xd87b22],
  [PROP.stall]: [0xc23b2e, 0x2b63b0, 0x2f8a57, 0xd97b23, 0x8a3d8f, 0xc23b2e],
  [PROP.goods]: [0x2f6fa8, 0xc0392b, 0xe0b030, 0x3f8c5a, 0xd9d6cc],
};

interface Level {
  mesh: InstancedMesh;
  /** The records written into the mesh last. */
  shown: Int32Array;
  next: Int32Array;
  count: number;
}

interface Group {
  near: Level;
  far: Level | null;
  reach: number;
  x: Float32Array;
  z: Float32Array;
  matrices: Float32Array;
  colours: Float32Array;
  /** Records within reach of the centre. */
  within: Int32Array;
  withinCount: number;
}

export function createThings(
  swaps: readonly Swapped[],
  models: ReadonlyMap<string, BufferGeometry>,
  materials: { surface: Material; foliage: Material; depth: MeshDepthMaterial },
) {
  /** Shared with the city shader, which hides what stands here within reach. */
  const centre = { value: new Vector2(1e9, 1e9) };
  const meshes: InstancedMesh[] = [];
  const level = (geometry: BufferGeometry, plant: boolean, size: number, casts: boolean): Level => {
    const mesh = new InstancedMesh(geometry, plant ? materials.foliage : materials.surface, size);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(size * 3), 3);
    mesh.instanceColor.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.castShadow = casts;
    if (plant && casts) mesh.customDepthMaterial = materials.depth;
    meshes.push(mesh);
    return { mesh, shown: new Int32Array(size), next: new Int32Array(size), count: 0 };
  };

  const byKind = new Map<number, Swapped[]>();
  for (const record of swaps) {
    const list = byKind.get(record.kind);
    if (list) list.push(record);
    else byKind.set(record.kind, [record]);
  }
  const place = new Matrix4();
  const at = new Vector3();
  const turn = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const size = new Vector3();
  const paint = new Color();
  const groups: Group[] = [];
  for (const [kind, records] of byKind) {
    const name = SWAP_MODELS[kind]!;
    const near = models.get(name);
    if (!near) throw new Error(`The HD Pack has no ${name} model`);
    const lighter = models.get(`${name}_far`);
    const plant = isPlant(kind);
    const capacity = Math.min(CAPACITY, records.length);
    const n = records.length;
    const group: Group = {
      near: level(near, plant, capacity, true),
      far: lighter ? level(lighter, plant, capacity, false) : null,
      reach: swapReach(kind),
      x: new Float32Array(n),
      z: new Float32Array(n),
      matrices: new Float32Array(n * 16),
      colours: new Float32Array(n * 3),
      within: new Int32Array(n),
      withinCount: 0,
    };
    const tints = TINTS[kind];
    records.forEach((record, i) => {
      // As the city's shader reads it, in sixteenths of a metre.
      group.x[i] = Math.round(record.x * 16) / 16;
      group.z[i] = Math.round(record.z * 16) / 16;
      turn.setFromAxisAngle(up, -record.turn);
      place.compose(at.set(record.x, 0, record.z), turn, size.setScalar(record.scale));
      place.toArray(group.matrices, i * 16);
      if (tints) paint.setHex(tints[record.variant % tints.length]);
      else paint.setRGB(record.red, record.green, record.green);
      paint.toArray(group.colours, i * 3);
    });
    groups.push(group);
  }

  const forward = new Vector3();
  const listed = new Vector2(1e9, 1e9);

  function list(x: number, z: number) {
    centre.value.set(x, z);
    listed.set(x, z);
    for (const group of groups) {
      let count = 0;
      const reach = group.reach * group.reach;
      for (let i = 0; i < group.x.length; i++) {
        const dx = group.x[i] - x;
        const dz = group.z[i] - z;
        if (dx * dx + dz * dz < reach) group.within[count++] = i;
      }
      group.withinCount = count;
    }
  }

  /** Writes the level's chosen records into its mesh, only when they differ from what it holds. */
  function fill(group: Group, lod: Level, count: number) {
    let same = count === lod.mesh.count;
    for (let n = 0; same && n < count; n++) same = lod.next[n] === lod.shown[n];
    if (same) return;
    const matrices = lod.mesh.instanceMatrix.array as Float32Array;
    const colours = lod.mesh.instanceColor!.array as Float32Array;
    for (let n = 0; n < count; n++) {
      const i = lod.next[n];
      lod.shown[n] = i;
      for (let k = 0; k < 16; k++) matrices[n * 16 + k] = group.matrices[i * 16 + k];
      for (let k = 0; k < 3; k++) colours[n * 3 + k] = group.colours[i * 3 + k];
    }
    lod.mesh.count = count;
    lod.mesh.visible = count > 0;
    lod.mesh.instanceMatrix.needsUpdate = true;
    lod.mesh.instanceColor!.needsUpdate = true;
  }

  return {
    centre,
    meshes,
    follow(camera: PerspectiveCamera) {
      const { x, z } = camera.position;
      if ((x - listed.x) ** 2 + (z - listed.y) ** 2 > STEP * STEP) list(x, z);
      camera.getWorldDirection(forward);
      const flat = Math.hypot(forward.x, forward.z) || 1;
      const fx = forward.x / flat;
      const fz = forward.z / flat;
      // Half the horizontal view and a little more, so nothing pops at the sides.
      const half = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
      const cone = Math.cos(Math.min(Math.PI, half + 0.25));
      for (const group of groups) {
        const { near, far } = group;
        near.count = 0;
        if (far) far.count = 0;
        for (let k = 0; k < group.withinCount; k++) {
          const i = group.within[k];
          const dx = group.x[i] - x;
          const dz = group.z[i] - z;
          const away = Math.hypot(dx, dz);
          if (away > KEEP && dx * fx + dz * fz < away * cone) continue;
          const lod = far && away > FAR ? far : near;
          if (lod.count < lod.next.length) lod.next[lod.count++] = i;
        }
        fill(group, near, near.count);
        if (far) fill(group, far, far.count);
      }
    },
  };
}
