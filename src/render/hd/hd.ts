/**
 * HD 3D: real textures, a golden-hour sun with shadows, reflections and bloom, 3D trees, vehicles, stalls,
 * grass and Weapons, and rigged soldiers, the player's and the Bots', on the same town and the same game as
 * Classic.
 */
import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  HemisphereLight,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type DataTexture,
  type Fog,
  type Material,
  type ShaderMaterial,
} from 'three';
import { COVER, type Cover, type CoverKind } from '../../sim/cover';
import { WEAPONS } from '../../sim/weapons';
import type { WorldData } from '../../world/world-pack';
import type { BotFigures } from '../bots';
import { CHARACTERS, type CharacterId } from '../characters';
import type { CombatView } from '../combat-view';
import { standIn } from '../cover-shapes';
import { builtIndex } from '../detail';
import type { HdFiles } from '../graphics-mode';
import type { Swapped } from '../swap';
import type { View } from '../view';
import type { GunModel } from '../viewmodel';
import { BOT_WEAPONS, createArsenal, texturesOf, THROWN, type Gun, type Rack } from './arsenal';
import { loadHdAssets, type HdAssets } from './assets';
import { createCasters } from './casters';
import { createCharacterModel, type CharacterModel } from './character';
import { createCrowd } from './crowd';
import { createHdSquad, type HdSquad } from './squad';
import { lightFromSky } from './env';
import { createFlash } from './flash';
import { createGear } from './gear';
import { GOLDEN } from './golden';
import { createGrass } from './grass';
import { groundMask, hdGround } from './ground';
import { createLoaders, loadModel } from './loader';
import { hdCityMaterial, leafDepthMaterial } from './materials';
import { loadOwnerModels, type OwnerModel } from './models';
import { createPost } from './post';
import { createSoldier } from './soldier';
import { createSun, GROUND_BOUNCE, SHADOW_HALF, SKY_FILL, SUN, SUN_COLOUR } from './sun';
import { foliageMaterials, surfaceMaterial } from './surface';
import { createThings, type Layer, type Stand } from './things';
import { createThrown } from './thrown';
import { createWalls } from './walls';
import { FORE, modelName, muzzleOf } from './weapons';

/**
 * The chunks have no normals, and lighting is flat shaded, but the shadow lookup offsets each point along
 * its normal. Bytes are enough for that. Two-sided leaf cards cancel out, so those point up.
 */
function addNormals(geometry: BufferGeometry) {
  const position = geometry.getAttribute('position');
  const index = builtIndex(geometry);
  const sum = new Float32Array(position.count * 3);
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let k = 0; k < geometry.getIndex()!.count; k += 3) {
    const corners = [index(k), index(k + 1), index(k + 2)];
    a.fromBufferAttribute(position, corners[0]);
    b.fromBufferAttribute(position, corners[1]).sub(a);
    c.fromBufferAttribute(position, corners[2]).sub(a);
    b.cross(c);
    for (const v of corners) {
      sum[v * 3] += b.x;
      sum[v * 3 + 1] += b.y;
      sum[v * 3 + 2] += b.z;
    }
  }
  const bytes = new Int8Array(position.count * 4);
  for (let v = 0; v < position.count; v++) {
    a.fromArray(sum, v * 3);
    if (a.lengthSq() < 1e-8) a.set(0, 1, 0);
    a.normalize().multiplyScalar(127);
    bytes.set([Math.round(a.x), Math.round(a.y), Math.round(a.z)], v * 4);
  }
  geometry.setAttribute('normal', new InterleavedBufferAttribute(new InterleavedBuffer(bytes, 4), 3, 0, true));
}

/** The Weapon models for the player's hands in first person; the Mortar keeps its boxes. */
const RPG_VIEW = { scale: 0.55, at: [0.04, -0.11, -0.2] as const };

function guns({ weapons }: HdAssets): Map<string, GunModel> {
  const models = new Map<string, GunModel>();
  WEAPONS.forEach(({ name }, i) => {
    const geometry = name === 'Mortar' ? undefined : weapons.get(modelName(i));
    if (!geometry) return;
    // Shouldered as it is, the RPG's stand-in would fill a third of the screen.
    const view = name === 'RPG' ? RPG_VIEW : undefined;
    models.set(name, { geometry, muzzle: muzzleOf(geometry), fore: FORE[modelName(i)], view });
  });
  return models;
}

/** The owner's models that take the place of the pack's simple ones, by the name of what they replace. */
const STANDS = { shade: 'TropicalTree', banana: 'BananaTree', motorcycle: 'Kenbo125' };

/** How far off each kind of cover is drawn, where its lighter copy takes over and whether it casts shadows. */
const SIGHT: Record<CoverKind, { reach: number; farFrom: number; casts: boolean }> = {
  stiltHouse: { reach: 260, farFrom: 60, casts: true },
  shophouse: { reach: 260, farFrom: 60, casts: true },
  bunker: { reach: 160, farFrom: 60, casts: true },
  checkpoint: { reach: 140, farFrom: 60, casts: true },
  pickup: { reach: 140, farFrom: 40, casts: true },
  htawlargyi: { reach: 140, farFrom: 40, casts: true },
  motorbike: { reach: 90, farFrom: 30, casts: true },
  barrier: { reach: 110, farFrom: 60, casts: true },
  drum: { reach: 80, farFrom: 60, casts: false },
};

/** An owner's model set down at places of its own, as the outpost's towers and crates are. */
export interface Landmark {
  model: string;
  records: readonly { x: number; z: number; turn: number }[];
  reach: number;
  farFrom: number;
  casts: boolean;
  farCasts?: boolean;
}

/** Each kind of cover as a layer of instances, from its model or, without one, its stand-in. */
function coverLayers(cover: readonly Cover[], models: ReadonlyMap<string, OwnerModel>, painted: Material): Layer[] {
  return (Object.keys(COVER) as CoverKind[]).map((kind) => {
    const model = models.get(COVER[kind].model);
    return {
      records: cover.filter((piece) => piece.kind === kind),
      near: model?.geometry ?? standIn(kind),
      far: model?.far,
      material: model?.material ?? painted,
      ...SIGHT[kind],
    };
  });
}

function landmarkLayers(landmarks: readonly Landmark[], models: ReadonlyMap<string, OwnerModel>): Layer[] {
  return landmarks.flatMap(({ model, ...placed }) => {
    const found = models.get(model);
    if (!found) return [];
    const { geometry: near, far, material } = found;
    return [{ ...placed, near, far, material }];
  });
}

/** Turns the Classic scene into HD 3D and returns the figures to draw in it. */
export interface HdParts {
  figure: CharacterModel;
  bots: BotFigures;
  squad: HdSquad;
  /** Landmarks without a model, for the caller to draw stand-ins for. */
  missing: Set<string>;
  /** One step of getting ready for a game, a Bot figure and a chunk of casters, for an idle frame. */
  warm(): void;
}

export async function enterHd(
  view: View,
  world: WorldData,
  files: HdFiles,
  swaps: readonly Swapped[],
  combat: CombatView,
  character: CharacterId,
  cover: readonly Cover[],
  landmarks: readonly Landmark[] = [],
  /** Where games start, to sort the shadow casters round them ahead. */
  starts: readonly { x: number; z: number }[] = [],
): Promise<HdParts> {
  const loaders = createLoaders(view.renderer, view.anisotropy);
  const assets = await loadHdAssets(files, loaders);
  const arsenal = createArsenal(files, loaders);
  const [botArms, thrownModels, owned] = await Promise.all([
    arsenal.small(BOT_WEAPONS),
    arsenal.small(THROWN),
    loadOwnerModels(files, loaders),
  ]);
  // Should the AK be missing, the Bots who carry it take the Type 81, its near kin.
  const kin = botArms.get('Type 81');
  if (kin && !botArms.has('AK')) botArms.set('AK', kin);
  // The Bots copy the soldier's skeleton before the player's figure takes it over.
  const bots = createCrowd(assets.soldier, assets.bots, assets.variants, botArms);
  const weaponMaterial = surfaceMaterial(0.6);
  // The pack's simple models stand in for a Weapon the owner has not supplied, or one still being read.
  const standIns = guns(assets);
  const painted = new Map<string, Gun>([...standIns].map(([name, gun]) => [name, { ...gun, material: weaponMaterial }]));
  // The figure shoulders the Mortar's stand-in as it does the RPG.
  const rack: Rack = (name) => arsenal.hold(name) ?? painted.get(name === 'Mortar' ? 'RPG' : name);
  const loadCharacter = (id: CharacterId) => loadModel(files, CHARACTERS.find((c) => c.id === id)!.file, loaders);
  const figure = createCharacterModel(createSoldier(assets, rack), loadCharacter, rack, () => arsenal.hold('Mortar'));
  const squad = createHdSquad(loadCharacter, painted.get('M4'), combat.squadFigures);
  await figure.choose(character);
  // The Weapons a fight starts with, read and uploaded ahead so the first draw does not stall.
  void arsenal.warm(['M4', 'Pistol'], ({ material }) => {
    for (const texture of texturesOf(material)) view.renderer.initTexture(texture);
  });
  // Everything HD 3D draws at once is read; a Weapon or character asked for later comes from the cache.
  files.release();
  /** Landmarks without a model, for the caller to draw stand-ins for. */
  const missing = new Set(landmarks.filter(({ model }) => !owned.has(model)).map(({ model }) => model));
  /** Sorts the next shadow-caster chunk ahead, once HD 3D is in the scene. */
  let indexCasters: (() => void) | undefined;
  /** Seconds, for the wind and the ripples. */
  const time = { value: 0 };
  view.upgrade(({ renderer, scene, sky, chunks, ground }) => {
    // Checked before anything changes, so Classic still draws where HDR cannot.
    const { extensions } = renderer;
    if (!extensions.has('EXT_color_buffer_float') && !extensions.has('EXT_color_buffer_half_float')) {
      throw new Error('This phone cannot draw HD 3D');
    }
    const classic = chunks[0].material as Material;
    const leafAtlas = classic.userData.leafAtlas as { value: DataTexture };
    const foliage = foliageMaterials(assets.foliage, time);
    const painted = surfaceMaterial();
    const stands = new Map<string, Stand>();
    for (const [name, model] of Object.entries(STANDS)) {
      const stand = owned.get(model);
      if (stand) stands.set(name, stand);
    }
    const things = createThings(
      swaps,
      assets.things,
      { surface: painted, foliage: foliage.material, depth: foliage.depth },
      { stands, layers: [...coverLayers(cover, owned, painted), ...landmarkLayers(landmarks, owned)] },
    );
    const material = hdCityMaterial(assets, leafAtlas, things.centre);
    for (const chunk of chunks) {
      addNormals(chunk.geometry);
      chunk.material = material;
      chunk.receiveShadow = true;
    }
    classic.dispose();
    for (const floor of ground) {
      scene.remove(floor);
      floor.geometry.dispose();
    }
    const mask = groundMask(world);
    const earth = hdGround(assets, mask, time);
    earth.matrixAutoUpdate = false;
    const grass = createGrass(mask, time);
    const sun = createSun();
    const casters = createCasters(chunks, leafDepthMaterial(leafAtlas), SHADOW_HALF * 1.45);
    casters.expect(starts);
    indexCasters = casters.index;
    // The shield walls are the owner's blast shield, or sandbags without it.
    const shield = owned.get('CoverWall');
    const walls = shield
      ? createWalls(shield.geometry, shield.material)
      : createWalls(assets.things.get('wall')!, surfaceMaterial(0.1));
    const gear = createGear(owned);
    const flash = createFlash(scene, figure.muzzle);
    scene.add(earth, grass.mesh, ...sun.objects, casters.mesh, ...things.meshes, walls.mesh, ...gear.meshes);

    // Golden hour: a warm haze to the horizon, a deeper blue overhead and the sun low in the west.
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    const horizon = new Color(GOLDEN.horizon);
    (scene.fog as Fog).color.copy(horizon);
    (scene.background as Color).copy(horizon);
    const heaven = (sky.material as ShaderMaterial).uniforms;
    heaven.horizon.value.copy(horizon);
    heaven.zenith.value.setHex(GOLDEN.zenith);
    heaven.cloud.value.setHex(GOLDEN.cloud);
    heaven.farHill.value.setHex(GOLDEN.farHill);
    heaven.nearHill.value.setHex(GOLDEN.nearHill);
    heaven.sunDirection.value.copy(SUN);
    heaven.sunColour.value.setHex(SUN_COLOUR);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;

    // The Weapon in hand, lit by the same sun and sky.
    const hands = combat.viewModel.scene;
    const key = new DirectionalLight(SUN_COLOUR, 2.4);
    const fill = new HemisphereLight(SKY_FILL, GROUND_BOUNCE, 0.9);
    hands.add(key, fill);
    scene.environmentIntensity = hands.environmentIntensity = 0.8;
    lightFromSky(renderer, [scene, hands]);
    const skin = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8 });
    combat.viewModel.useModels(standIns, weaponMaterial, skin, (name) => arsenal.hold(name));
    combat.fx.enrich();
    const thrown = createThrown(thrownModels);
    scene.add(...thrown.meshes);
    combat.fx.useThrown(thrown);
    /** The camera of the frame last drawn. */
    let lens: PerspectiveCamera | undefined;
    combat.fx.useMuzzle((third, out) =>
      third ? figure.muzzle(out) : !!lens && combat.viewModel.muzzleAt(lens, out),
    );
    combat.fx.useWalls(walls.draw);
    combat.fx.useLoot(gear.loot);
    combat.fx.useAircraft(gear.aircraft);
    combat.listen(flash.event);

    const turned = new Quaternion();
    return {
      post: createPost(renderer),
      before(camera) {
        lens = camera;
        time.value = (performance.now() / 1000) % 3600;
        casters.follow(sun.follow(camera));
        grass.follow(camera);
        things.follow(camera, sun.reaches);
        flash.update(camera);
        turned.copy(camera.quaternion).invert();
        key.position.copy(SUN).applyQuaternion(turned);
        fill.position.set(0, 1, 0).applyQuaternion(turned);
        hands.environmentRotation.setFromQuaternion(turned);
      },
    };
  });
  return {
    figure,
    bots,
    squad,
    missing,
    warm() {
      bots.prewarm();
      indexCasters?.();
    },
  };
}
