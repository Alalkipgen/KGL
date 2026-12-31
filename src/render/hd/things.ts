/**
 * HD 3D's trees, vehicles, stalls and goods: the real 3D models, instanced where the city has its own, which
 * the city shader hides within the same reach of the same centre, and the cover set down over the town. Each
 * frame only what is in or near the view is drawn, the far ones from lighter models that cast no shadow
 * unless a layer asks; the shadow map draws only what can fall inside it.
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
import { castFirst } from './sun';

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

/** Placed models beyond the city's own: where they stand, what draws them and how far off. */
export interface Layer {
  records: readonly { x: number; z: number; turn: number }[];
  near: BufferGeometry;
  far?: BufferGeometry;
  material: Material;
  /** Metres within which they are drawn, and beyond which the `far` copy is. */
  reach: number;
  farFrom: number;
  casts: boolean;
  /** The `far` copies cast shadows too, so a model can change to them close by. */
  farCasts?: boolean;
}

/** A model that takes the place of the city's for one swapped kind. */
export interface Stand {
  geometry: BufferGeometry;
  far?: BufferGeometry;
  material: Material;
}

/** The owner's trees are drawn no smaller or larger than this. */
const SCALE = { least: 0.85, most: 1.2 };

interface Level {
  mesh: InstancedMesh;
  /** The records written into the mesh last. */
  shown: Int32Array;
  next: Int32Array;
  count: number;
  /** For a level that casts: how many of `next`, the first, reach the shadow map. */
  casters: ReturnType<typeof castFirst> | null;
}

interface Group {
  near: Level;
  far: Level | null;
  reach: number;
  farFrom: number;
  x: Float32Array;
  z: Float32Array;
  matrices: Float32Array;
  colours: Float32Array;
  /** Records within reach of the centre. */
  within: Int32Array;
  withinCount: number;
  /** Each record's middle above the ground and the sphere round it, for the shadow map. */
  middle: Float32Array;
  radius: Float32Array;
}

export function createThings(
  swaps: readonly Swapped[],
  models: ReadonlyMap<string, BufferGeometry>,
  materials: { surface: Material; foliage: Material; depth: MeshDepthMaterial },
  { stands = new Map(), layers = [] }: { stands?: ReadonlyMap<string, Stand>; layers?: readonly Layer[] } = {},
) {
  /** Shared with the city shader, which hides what stands here within reach. */
  const centre = { value: new Vector2(1e9, 1e9) };
  const meshes: InstancedMesh[] = [];
  const level = (geometry: BufferGeometry, material: Material, size: number, casts: boolean): Level => {
    const mesh = new InstancedMesh(geometry, material, size);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(size * 3), 3);
    mesh.instanceColor.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.castShadow = casts;
    if (material === materials.foliage && casts) mesh.customDepthMaterial = materials.depth;
    meshes.push(mesh);
    const casters = casts ? castFirst(mesh) : null;
    return { mesh, shown: new Int32Array(size), next: new Int32Array(size), count: 0, casters };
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
  /** A group of `n` records, their places written by `set`. */
  const group = (
    n: number,
    near: BufferGeometry,
    far: BufferGeometry | undefined,
    material: Material,
    { reach, farFrom, casts, farCasts }: { reach: number; farFrom: number; casts: boolean; farCasts?: boolean },
    set: (i: number) => { x: number; z: number; turn: number; scale: number; paint: Color },
  ) => {
    const capacity = Math.min(CAPACITY, n);
    near.computeBoundingSphere();
    const sphere = near.boundingSphere!;
    const round = sphere.radius + Math.hypot(sphere.center.x, sphere.center.z);
    const made: Group = {
      near: level(near, material, capacity, casts),
      far: far ? level(far, material, capacity, casts && !!farCasts) : null,
      middle: new Float32Array(n),
      radius: new Float32Array(n),
      reach,
      farFrom,
      x: new Float32Array(n),
      z: new Float32Array(n),
      matrices: new Float32Array(n * 16),
      colours: new Float32Array(n * 3),
      within: new Int32Array(n),
      withinCount: 0,
    };
    for (let i = 0; i < n; i++) {
      const record = set(i);
      made.x[i] = record.x;
      made.z[i] = record.z;
      turn.setFromAxisAngle(up, -record.turn);
      place.compose(at.set(record.x, 0, record.z), turn, size.setScalar(record.scale));
      place.toArray(made.matrices, i * 16);
      record.paint.toArray(made.colours, i * 3);
      made.middle[i] = sphere.center.y * record.scale;
      made.radius[i] = round * record.scale;
    }
    groups.push(made);
  };
  for (const [kind, records] of byKind) {
    const name = SWAP_MODELS[kind]!;
    const plant = isPlant(kind);
    const stand = stands.get(name);
    const near = stand?.geometry ?? models.get(name);
    if (!near) throw new Error(`The HD Pack has no ${name} model`);
    const far = stand ? stand.far : models.get(`${name}_far`);
    const material = stand?.material ?? (plant ? materials.foliage : materials.surface);
    const tints = stand ? undefined : TINTS[kind];
    group(records.length, near, far, material, { reach: swapReach(kind), farFrom: FAR, casts: true }, (i) => {
      const record = records[i];
      if (tints) paint.setHex(tints[record.variant % tints.length]);
      else if (plant) paint.setRGB(record.red, record.green, record.green);
      else paint.setRGB(1, 1, 1);
      // Positions as the city's shader reads them, in sixteenths of a metre.
      const x = Math.round(record.x * 16) / 16;
      const z = Math.round(record.z * 16) / 16;
      const scale = stand && plant ? Math.min(SCALE.most, Math.max(SCALE.least, record.scale)) : record.scale;
      return { x, z, turn: record.turn, scale, paint };
    });
  }
  for (const layer of layers) {
    group(layer.records.length, layer.near, layer.far, layer.material, layer, (i) => {
      return { ...layer.records[i], scale: 1, paint: paint.setRGB(1, 1, 1) };
    });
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
    // Only the instances drawn are uploaded.
    const { instanceMatrix, instanceColor } = lod.mesh;
    instanceMatrix.clearUpdateRanges();
    instanceColor!.clearUpdateRanges();
    if (count > 0) {
      instanceMatrix.addUpdateRange(0, count * 16);
      instanceColor!.addUpdateRange(0, count * 3);
      instanceMatrix.needsUpdate = true;
      instanceColor!.needsUpdate = true;
    }
  }

  /** Fills a level with what was chosen for it, casting only when any of that reaches the shadow map. */
  function draw(group: Group, lod: Level) {
    fill(group, lod, lod.count);
    if (lod.casters) lod.mesh.castShadow = lod.casters.count > 0;
  }

  return {
    centre,
    meshes,
    follow(camera: PerspectiveCamera, shadowed: (x: number, y: number, z: number, radius: number) => boolean) {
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
        if (near.casters) near.casters.count = 0;
        if (far) far.count = 0;
        if (far?.casters) far.casters.count = 0;
        for (let k = 0; k < group.withinCount; k++) {
          const i = group.within[k];
          const dx = group.x[i] - x;
          const dz = group.z[i] - z;
          const away = Math.hypot(dx, dz);
          if (away > KEEP && dx * fx + dz * fz < away * cone) continue;
          const lod = far && away > group.farFrom ? far : near;
          if (lod.count >= lod.next.length) continue;
          lod.next[lod.count++] = i;
          // Those the shadow map can hold go first, where its pass draws from.
          const { casters } = lod;
          if (casters && shadowed(group.x[i], group.middle[i], group.z[i], group.radius[i])) {
            lod.next[lod.count - 1] = lod.next[casters.count];
            lod.next[casters.count++] = i;
          }
        }
        draw(group, near);
        if (far) draw(group, far);
      }
    },
  };
}
