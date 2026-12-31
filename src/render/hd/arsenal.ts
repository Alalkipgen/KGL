/**
 * The owner's Weapon and throwable models and how each is fitted to the game. A model is scaled to its
 * real length, turned so the muzzle points along −z, and moved so the grip is at the origin, which is how
 * every Weapon is held. One without a file in the HD Pack is never asked for, and whoever asked draws its
 * stand-in, as they do while one that failed to load waits to be asked for again.
 */
import {
  CanvasTexture,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Texture,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import type { BotVariant } from '../../sim/combat';
import { BOT_KINDS, THROWS } from '../../sim/weapons';
import { WEAPON_ROOT, type HdFiles } from '../graphics-mode';
import { parseModel, type Loaders } from './loader';

/** A Weapon ready to hold, in metres with the grip at the origin and the muzzle towards −z. */
export interface Gun {
  geometry: BufferGeometry;
  material: Material;
  /** The end of the barrel, where flashes and tracers start. */
  muzzle: Vector3;
  /** Where the other hand holds it, if it does. */
  fore?: readonly [number, number, number];
  /** Height of the sights over the grip, for aiming. */
  sight?: number;
  /** How the first-person view shows one that would hide too much, or itself, if held as it is. */
  view?: View;
}

/** A change to how a Weapon sits in the first-person view: smaller, moved, or turned by Euler angles. */
export interface View {
  scale?: number;
  at?: readonly [number, number, number];
  turn?: readonly [number, number, number];
}

/** The Gun to hold for a Weapon, by the Weapon's name, if there is one. */
export type Rack = (weapon: string) => Gun | undefined;

/** A point on the model's side: along its length and up, in the file's own units. */
type Spot = readonly [number, number];

export interface Fit {
  /** Metres along the barrel, or from bottom to top for one that stands. */
  size: number;
  stands?: boolean;
  /** Which way along x the muzzle or blade points in the file. */
  faces: 1 | -1;
  grip: Spot;
  muzzle: Spot;
  fore?: Spot;
  /** Height of the sights, in the file's units. */
  sight?: number;
  view?: Gun['view'];
}

/** Read off each model's side view; every file is one unit on its longest side. */
// prettier-ignore
export const ARSENAL: Readonly<Record<string, Fit>> = {
  // Turned a little, or all that shows of the Knife is the end of its handle.
  Knife: { size: 0.3, faces: 1, grip: [-0.27, 0.02], muzzle: [0.5, 0.12], view: { turn: [0.3, 0.55, 0] } },
  Pistol: { size: 0.21, faces: -1, grip: [0.2, 0.42], muzzle: [-0.49, 0.645], fore: [0.11, 0.28], sight: 0.7 },
  Magnum: { size: 0.29, faces: -1, grip: [0.24, 0.3], muzzle: [-0.49, 0.44], fore: [0.16, 0.2], sight: 0.55 },
  SMG: { size: 0.68, faces: 1, grip: [-0.09, 0.22], muzzle: [0.49, 0.32], fore: [0.22, 0.28], sight: 0.42 },
  Shotgun: { size: 1, faces: 1, grip: [-0.17, 0.12], muzzle: [0.5, 0.178], fore: [0.2, 0.14], sight: 0.205 },
  MK416: { size: 0.84, faces: 1, grip: [-0.185, 0.19], muzzle: [0.495, 0.258], fore: [0.13, 0.235], sight: 0.33 },
  'Type 81': { size: 0.95, faces: 1, grip: [-0.195, 0.16], muzzle: [0.5, 0.232], fore: [0.12, 0.205], sight: 0.29 },
  G3: { size: 1.02, faces: 1, grip: [-0.165, 0.115], muzzle: [0.5, 0.175], fore: [0.17, 0.165], sight: 0.25 },
  LMG: { size: 1.04, faces: -1, grip: [0.17, 0.15], muzzle: [-0.5, 0.223], fore: [-0.14, 0.15], sight: 0.295 },
  Sniper: { size: 1.12, faces: 1, grip: [-0.21, 0.11], muzzle: [0.5, 0.148], fore: [0.07, 0.11], sight: 0.235 },
  // Held as it is, the RPG would hide a third of the screen.
  RPG: {
    size: 1.2, faces: -1, grip: [-0.16, 0.085], muzzle: [-0.5, 0.205], fore: [-0.33, 0.14], sight: 0.37,
    view: { scale: 0.7, at: [0.04, -0.04, -0.1] },
  },
  Mortar: {
    size: 0.85, stands: true, faces: -1, grip: [0.25, 0], muzzle: [-0.27, 0.97], fore: [0.08, 0.35],
    view: { scale: 0.45, at: [0, -0.2, -0.08] },
  },
  M4: { size: 0.82, faces: 1, grip: [-0.17, 0.165], muzzle: [0.5, 0.247], fore: [0.14, 0.22], sight: 0.33 },
  AK: { size: 0.88, faces: 1, grip: [-0.185, 0.17], muzzle: [0.5, 0.238], fore: [0.13, 0.22], sight: 0.305 },
  // Not supplied yet: fitted like its nearest kin, to check against the file when it comes.
  MA1: { size: 0.94, faces: 1, grip: [-0.195, 0.16], muzzle: [0.5, 0.232], fore: [0.12, 0.205], sight: 0.29 },
  Frag: { size: 0.1, stands: true, faces: 1, grip: [0, 0.5], muzzle: [0, 1] },
  Molotov: { size: 0.24, stands: true, faces: 1, grip: [0, 0.5], muzzle: [0, 1] },
  Smoke: { size: 0.15, stands: true, faces: 1, grip: [0, 0.5], muzzle: [0, 1] },
};

/** The other hand sits left of the middle of the Weapon, metres. */
const HAND_OUT = -0.035;
/** Texture pixels of what is only ever seen from a way off: the Bots' Weapons and the throwables. */
export const SMALL_TEXTURE = 256;
/** Models kept read, textures and all, so switching back and forth uploads nothing again. */
const KEPT = 3;
/** Milliseconds before a model that failed to load is asked for again, doubling with each failure. */
const RETRY = 2000;
const RETRY_MOST = 60_000;

export const weaponPath = (name: string) => `${WEAPON_ROOT}${name.replace(' ', '')}.glb`;

/** The long Weapon each Bot Variant's riflemen carry. */
const RIFLES: Record<BotVariant, string> = { sac: 'MA1', pla: 'Type 81', nscn: 'AK' };
const CARRIED: Record<string, string> = { Heavy: 'LMG', Marksman: 'Sniper', Rusher: 'SMG' };
export const botWeapon = (kind: number, variant: BotVariant) => CARRIED[BOT_KINDS[kind].name] ?? RIFLES[variant];
export const BOT_WEAPONS = [...Object.values(RIFLES), ...Object.values(CARRIED)];
export const THROWN: string[] = THROWS.map((t) => t.name);

/** Fits `geometry` to the game in place, and says where its muzzle, other hand and sights came to be. */
export function fit(geometry: BufferGeometry, { size, stands, faces, grip, muzzle, fore, sight }: Fit) {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const scale = size / (stands ? max.y - min.y : max.x - min.x);
  const middle = (min.z + max.z) / 2;
  const matrix = new Matrix4()
    .makeScale(scale, scale, scale)
    .multiply(new Matrix4().makeRotationY((faces * Math.PI) / 2))
    .multiply(new Matrix4().makeTranslation(-grip[0], -grip[1], -middle));
  geometry.applyMatrix4(matrix);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const place = ([x, y]: Spot) => new Vector3(x, y, middle).applyMatrix4(matrix);
  const hand = fore && place(fore);
  return {
    muzzle: place(muzzle),
    fore: hand && ([HAND_OUT, hand.y, hand.z] as const),
    sight: sight === undefined ? undefined : (sight - grip[1]) * scale,
  };
}

export const texturesOf = (material: Material) =>
  new Set(Object.values(material).filter((value): value is Texture => value instanceof Texture));

/** Swaps the material's textures for copies of `size` pixels, and frees the full ones. */
function shrink(material: MeshStandardMaterial, size: number) {
  const copies = new Map<Texture, Texture>();
  const slots = material as unknown as Record<string, unknown>;
  for (const [slot, value] of Object.entries(slots)) {
    if (!(value instanceof Texture)) continue;
    let copy = copies.get(value);
    if (!copy) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      canvas.getContext('2d')!.drawImage(value.image as CanvasImageSource, 0, 0, size, size);
      copy = new CanvasTexture(canvas);
      for (const key of ['flipY', 'colorSpace', 'wrapS', 'wrapT', 'anisotropy', 'channel'] as const) {
        Object.assign(copy, { [key]: value[key] });
      }
      copies.set(value, copy);
    }
    slots[slot] = copy;
  }
  for (const full of copies.keys()) {
    (full.image as ImageBitmap).close?.();
    full.dispose();
  }
}

/** Frees a Gun's buffers and textures, and the decoded images behind them. */
function free({ geometry, material }: Gun) {
  geometry.dispose();
  for (const texture of texturesOf(material)) {
    (texture.image as ImageBitmap | undefined)?.close?.();
    texture.dispose();
  }
  material.dispose();
}

export function createArsenal(files: HdFiles, loaders: Loaders, now: () => number = () => performance.now()) {
  /** Models that failed to load, and when to ask again; a passing error does not lose one for good. */
  const failed = new Map<string, { at: number; wait: number }>();
  const has = (name: string) =>
    name in ARSENAL && files.has(weaponPath(name)) && !(now() < (failed.get(name)?.at ?? 0));

  async function read(name: string): Promise<Gun | undefined> {
    if (!has(name)) return undefined;
    try {
      const gltf = await parseModel(loaders, await files.read(weaponPath(name)));
      let mesh: Mesh | undefined;
      gltf.scene.traverse((object) => {
        if (!mesh && object instanceof Mesh) mesh = object;
      });
      if (!mesh) throw new Error('it has no mesh');
      const { geometry } = mesh;
      const material = mesh.material as MeshStandardMaterial;
      failed.delete(name);
      return { geometry, material, view: ARSENAL[name].view, ...fit(geometry, ARSENAL[name]) };
    } catch (error) {
      const wait = Math.min((failed.get(name)?.wait ?? RETRY / 2) * 2, RETRY_MOST);
      failed.set(name, { at: now() + wait, wait });
      console.warn(`${weaponPath(name)} could not be read`, error);
      return undefined;
    }
  }

  /** The Guns read for the player's hands, the latest held last. */
  const kept = new Map<string, Gun>();
  const reading = new Set<string>();
  let held = '';
  /** The last one asked for, which may still be being read. */
  let wanted = '';

  /** Frees the longest unheld beyond `KEPT`, never the one in hand or the one asked for. */
  function evict() {
    for (const [name, stale] of kept) {
      if (kept.size <= KEPT) break;
      if (name === held || name === wanted) continue;
      kept.delete(name);
      free(stale);
    }
  }

  /** Starts reading a model for the player's hands, unless it is held, being read or missing. */
  async function fetchFor(name: string): Promise<Gun | undefined> {
    if (kept.has(name) || reading.has(name) || !has(name)) return undefined;
    reading.add(name);
    const loaded = await read(name);
    reading.delete(name);
    if (!loaded) return undefined;
    kept.set(name, loaded);
    // At once, so switching fast never leaves more than `KEPT` on the GPU.
    evict();
    return loaded;
  }

  return {
    /**
     * The model for the player's hands, once read; asking starts reading it. The last `KEPT` held stay on the
     * GPU, and the longest unheld is freed.
     */
    hold(name: string): Gun | undefined {
      wanted = name;
      const gun = kept.get(name);
      if (!gun) {
        void fetchFor(name);
        return undefined;
      }
      if (name === held) return gun;
      held = name;
      kept.delete(name);
      kept.set(name, gun);
      evict();
      return gun;
    },
    /** Reads models before they are first held, so drawing one then does not stall; `ready` takes each. */
    async warm(names: readonly string[], ready?: (gun: Gun) => void): Promise<void> {
      await Promise.all(
        names.map(async (name) => {
          const gun = await fetchFor(name);
          if (gun) ready?.(gun);
        }),
      );
    },
    /** Copies with small textures, of those of `names` that have a model. */
    async small(names: readonly string[]): Promise<Map<string, Gun>> {
      const guns = new Map<string, Gun>();
      await Promise.all(
        names.map(async (name) => {
          const gun = await read(name);
          if (!gun) return;
          shrink(gun.material as MeshStandardMaterial, SMALL_TEXTURE);
          guns.set(name, gun);
        }),
      );
      return guns;
    },
  };
}
