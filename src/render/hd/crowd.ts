/**
 * The Bots in HD 3D, one instanced draw per look. Each Bot Variant with a character model is posed by the
 * Mixamo Rig and keeps its own textures, the rifles drawn together in one more call. Without the model, the
 * Bot is the soldier's lighter copy, posed by the same code as the player's soldier, its kind tinting the
 * jacket. Each Bot's bone matrices fill one row of a texture that the vertex shader reads. Bots are drawn
 * nearest first, and only the first few cast real sun shadows; the others get a soft round one instead.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DynamicDrawUsage,
  FloatType,
  InstancedMesh,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshStandardMaterial,
  NearestFilter,
  PlaneGeometry,
  Quaternion,
  RGBAFormat,
  SkinnedMesh,
  Vector3,
  type Material,
  type Object3D,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { BOT_VARIANTS, MAX_BOTS, type Bot, type BotVariant } from '../../sim/combat';
import { EYE_HEIGHT } from '../../sim/sim-loop';
import { KIND_SIZES, KIND_TINTS, type BotFigures } from '../bots';
import type { PlayerPose } from '../player';
import type { Pose } from '../poses';
import { pitchSpread } from '../view-size';
import { WEAPONS } from '../../sim/weapons';
import { botWeapon, type Gun } from './arsenal';
import { castFirst } from './sun';
import { createMixamoFigure, skinOf } from './mixamo';
import { createFigure } from './soldier';

/** Bots further than these update their pose every second or fourth frame. */
const HALF_RATE = 30;
const QUARTER_RATE = 70;
/**
 * A Bot outside this cone from the view direction is not drawn; it is wider than the screen, by its tangent,
 * and wider still as the camera looks up or down.
 */
const CONE = Math.tan((65 * Math.PI) / 180);
/** Metres across the round shadow under a Bot. */
const BLOB = 1;
/** Bots within this many metres cast real shadows, at most this many of them, the nearest first. */
const SHADOWED = 40;
const SHADOW_CASTERS = 6;
/** Beyond this many metres a variant carries the light stock rifle, which looks the same from there. */
const FAR_ARMS = 20;
/** Posing figures made ahead for each Bot Variant: a wave's share, and two to spare. */
const POOLED = Math.ceil(MAX_BOTS / BOT_VARIANTS.length) + 2;
/** Metres a character model stands, under the Bots' hit box. */
const TALL = 1.82;
/** The height of a Bot's rifle above its feet, for aiming up or down at the player. */
const RIFLE_HEIGHT = 1.35;
/** How a Bot holds a Weapon of this name; one the player cannot carry is held as the AK is. */
const holdAs = (name: string) => {
  const at = WEAPONS.findIndex((weapon) => weapon.name === name);
  return at < 0 ? WEAPONS.findIndex((weapon) => weapon.name === 'AK') : at;
};

function firstMesh(scene: Object3D): Mesh {
  let found: Mesh | undefined;
  scene.traverse((object) => {
    if (!found && object instanceof Mesh) found = object;
  });
  if (!found) throw new Error('The Bot has no rifle');
  return found;
}

/**
 * The body and the rifle as one geometry. The rifle is moved into the bind space of `wrist`, so it follows
 * that bone as the body does; only the body takes the kind's tint.
 */
export function mergeRifle(body: BufferGeometry, rifle: BufferGeometry, place: Matrix4, wrist: number) {
  const bodies = body.getAttribute('position').count;
  const count = bodies + rifle.getAttribute('position').count;
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const colour = new Float32Array(count * 4);
  const joints = new Uint8Array(count * 4);
  const weights = new Float32Array(count * 4);
  const turn = new Matrix3().getNormalMatrix(place);
  const at = new Vector3();
  for (let v = 0; v < count; v++) {
    const gun = v >= bodies;
    const from = gun ? rifle : body;
    const i = gun ? v - bodies : v;
    at.fromBufferAttribute(from.getAttribute('position'), i);
    if (gun) at.applyMatrix4(place);
    at.toArray(position, v * 3);
    at.fromBufferAttribute(from.getAttribute('normal'), i);
    if (gun) at.applyMatrix3(turn).normalize();
    at.toArray(normal, v * 3);
    const paint = from.getAttribute('color');
    colour.set([paint.getX(i), paint.getY(i), paint.getZ(i), gun ? 0 : paint.getW(i)], v * 4);
    if (gun) {
      joints[v * 4] = wrist;
      weights[v * 4] = 1;
      continue;
    }
    const joint = body.getAttribute('skinIndex');
    const weight = body.getAttribute('skinWeight');
    joints.set([joint.getX(i), joint.getY(i), joint.getZ(i), joint.getW(i)], v * 4);
    weights.set([weight.getX(i), weight.getY(i), weight.getZ(i), weight.getW(i)], v * 4);
  }
  const first = body.getIndex()!;
  const second = rifle.getIndex()!;
  const index = new Uint16Array(first.count + second.count);
  for (let k = 0; k < first.count; k++) index[k] = first.getX(k);
  for (let k = 0; k < second.count; k++) index[first.count + k] = second.getX(k) + bodies;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('color', new BufferAttribute(colour, 4));
  geometry.setAttribute('skinIndex', new BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(weights, 4));
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
}

/** How much of its own colour a Bot shows even in shade, so it stands out and its face stays readable. */
const FILL = 0.3;
/** Less for a textured character, whose camouflage would otherwise wash out. */
const TEXTURED_FILL = 0.15;

/** Skins the vertex from the Bot's row of `bones`. */
const SKIN_PARS = /* glsl */ `
attribute vec4 skinIndex;
attribute vec4 skinWeight;
uniform highp sampler2D crowdBones;
mat4 crowdBone(const in float joint) {
  int x = int(joint) * 4;
  return mat4(
    texelFetch(crowdBones, ivec2(x, gl_InstanceID), 0), texelFetch(crowdBones, ivec2(x + 1, gl_InstanceID), 0),
    texelFetch(crowdBones, ivec2(x + 2, gl_InstanceID), 0), texelFetch(crowdBones, ivec2(x + 3, gl_InstanceID), 0));
}`;
const SKIN = /* glsl */ `
mat4 crowdSkin = skinWeight.x * crowdBone(skinIndex.x) + skinWeight.y * crowdBone(skinIndex.y)
  + skinWeight.z * crowdBone(skinIndex.z) + skinWeight.w * crowdBone(skinIndex.w);
`;

/** Skins a material from each instance's row of `bones`, lit by `fill` of its own colour in shade. */
function skinFromRows(material: MeshStandardMaterial, bones: DataTexture, fill: number, tinted: boolean) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.crowdBones = { value: bones };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SKIN_PARS}`)
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>\n${SKIN}\nobjectNormal = mat3(crowdSkin) * objectNormal;`,
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = (crowdSkin * vec4(position, 1.0)).xyz;');
    // The colour's alpha is how much of the kind's tint a part takes, not an opacity.
    if (tinted) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <color_vertex>',
        'vColor = vec4(color.rgb * mix(vec3(1.0), instanceColor, color.a), 1.0);',
      );
    }
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * ${fill.toFixed(2)};`,
    );
  };
  material.customProgramCacheKey = () => `kgl-hd-crowd-${tinted ? 'tinted' : 'textured'}`;
  return material;
}

/** The shadow pass skins the same way. */
function crowdDepthMaterial(bones: DataTexture) {
  const material = new MeshDepthMaterial();
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    shader.uniforms.crowdBones = { value: bones };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SKIN_PARS}`)
      .replace('#include <begin_vertex>', `${SKIN}\nvec3 transformed = (crowdSkin * vec4(position, 1.0)).xyz;`);
  };
  material.customProgramCacheKey = () => 'kgl-hd-crowd-depth';
  return material;
}

/** A soft round darkness, opaque in the middle and clear at the rim. */
function blobTexture() {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
      data.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - r * r) ** 1.5)], (y * size + x) * 4);
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

/** A posing copy of a skeleton, one per Bot and look, made when the Bot first shows. */
interface Figure {
  root: Object3D;
  holder: Object3D;
  update(pose: PlayerPose, seconds: number): void;
}

/**
 * One look: its instances, its posing figures and the rows of bone matrices they fill. A Bot takes a figure
 * from `spare`, one made ahead or given back by a Bot that is gone, or has one made.
 */
function createLook(
  geometry: BufferGeometry,
  material: (bones: DataTexture) => Material,
  skin: SkinnedMesh,
  figure: () => Figure,
) {
  const names = skin.skeleton.bones.map((bone) => bone.name);
  const inverses = skin.skeleton.boneInverses;
  const stride = names.length * 16;
  const texture = new DataTexture(
    new Float32Array(stride * MAX_BOTS),
    names.length * 4,
    MAX_BOTS,
    RGBAFormat,
    FloatType,
  );
  texture.magFilter = texture.minFilter = NearestFilter;
  texture.needsUpdate = true;
  const mesh = instanced(geometry, material(texture));
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.customDepthMaterial = crowdDepthMaterial(texture);

  let made = 0;
  const slot = () => {
    made++;
    const posing = figure();
    const bones = names.map((name) => {
      const found = posing.root.getObjectByName(name);
      if (!found) throw new Error(`The Bot has no ${name} bone`);
      return found;
    });
    return {
      made: posing,
      bones,
      pose: new Float32Array(stride),
      turn: new Quaternion(),
      /** Metres the fallen body is raised off the ground, so it does not sink into it. */
      lift: 0,
      /** Where the Weapon is from the figure's feet, for looks that draw it apart. */
      grip: new Matrix4(),
      /** The Weapon it was last posed to hold. */
      holding: undefined as Gun | undefined,
      pending: 0,
      alive: false,
      posed: false,
      fired: false,
    };
  };
  const slots: (ReturnType<typeof slot> | undefined)[] = [];
  const spare: ReturnType<typeof slot>[] = [];
  const casters = castFirst(mesh);
  return {
    mesh,
    casters,
    texture,
    stride,
    inverses,
    bind: skin.bindMatrix,
    slots,
    spare,
    slot,
    /** Figures made so far. */
    get made() {
      return made;
    },
    count: 0,
  };
}

type Look = ReturnType<typeof createLook>;
type Slot = ReturnType<Look['slot']>;

/** An instanced mesh of up to `MAX_BOTS`, empty and hidden until posed. */
function instanced(geometry: BufferGeometry, material: Material) {
  const mesh = new InstancedMesh(geometry, material, MAX_BOTS);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  return mesh;
}

/**
 * `soldier` is the player's rigged soldier and `bots` the lighter copy and its rifle; `variants` are the
 * character models of the Bot Variants that loaded, and `arms` the Weapon models they carry, by name. A Bot
 * whose Weapon has no model carries the rifle.
 */
export function createCrowd(
  soldier: GLTF,
  bots: { soldier: GLTF; rifle: GLTF },
  variants: Partial<Record<BotVariant, GLTF>> = {},
  arms: ReadonlyMap<string, Gun> = new Map(),
): BotFigures & { prewarm(): boolean } {
  const body = skinOf(bots.soldier.scene);
  body.updateMatrixWorld(true);

  // Copied now: the player's figure takes over the soldier's own skeleton, rifle and all.
  const template = clone(soldier.scene);
  const copy = () => createFigure(clone(template), soldier.animations, null);
  const first = copy();

  const names = body.skeleton.bones.map((bone) => bone.name);
  const wrist = names.indexOf('WristR');
  const rifle = firstMesh(bots.rifle.scene);
  rifle.updateWorldMatrix(true, false);
  const place = new Matrix4()
    .multiplyMatrices(body.skeleton.boneInverses[wrist], body.bindMatrix)
    .invert()
    .multiply(first.holder.matrix)
    .multiply(rifle.matrixWorld);
  const merged = mergeRifle(body.geometry, rifle.geometry, place, wrist);

  let unused: Figure | undefined = first;
  const tinted = createLook(
    merged,
    (bones) =>
      skinFromRows(
        new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 }),
        bones,
        FILL,
        true,
      ),
    body,
    () => {
      const made = unused ?? copy();
      unused = undefined;
      return made;
    },
  );
  tinted.spare.push(tinted.slot());
  for (let i = 0; i < MAX_BOTS; i++) tinted.mesh.setColorAt(i, KIND_TINTS[0]);

  /** The looks of the variants, and the one a Bot is drawn with. */
  const textured = new Map<BotVariant, Look>();
  for (const variant of BOT_VARIANTS) {
    const model = variants[variant];
    if (!model) continue;
    model.scene.updateMatrixWorld(true);
    const skin = skinOf(model.scene);
    const material = skin.material as MeshStandardMaterial;
    textured.set(
      variant,
      createLook(
        skin.geometry,
        (bones) => skinFromRows(material.clone(), bones, TEXTURED_FILL, false),
        skin,
        () => createMixamoFigure(model.scene, TALL, null),
      ),
    );
  }
  const looks = [tinted, ...textured.values()];
  const lookOf = (bot: Bot) => textured.get(bot.variant) ?? tinted;
  /** How many figures each look is to have made ahead, for the variants it draws. */
  const wanted = new Map<Look, number>();
  for (const variant of BOT_VARIANTS) {
    const look = textured.get(variant) ?? tinted;
    wanted.set(look, Math.min(MAX_BOTS, (wanted.get(look) ?? 0) + POOLED));
  }
  /** The look each Bot in the list holds a figure of. */
  const owners = new Array<Look | undefined>(MAX_BOTS);

  /** Gives back the figure Bot `i` held, to pose another. */
  function release(look: Look, i: number) {
    const slot = look.slots[i];
    if (!slot) return;
    look.slots[i] = undefined;
    slot.posed = slot.alive = slot.fired = false;
    slot.pending = 0;
    slot.holding = undefined;
    look.spare.push(slot);
  }

  // The variants' rifles, one instanced mesh for all, each placed from its figure's right hand.
  const rifles = instanced(
    rifle.geometry,
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 }),
  );
  rifles.castShadow = rifles.receiveShadow = true;
  const rifleCasters = castFirst(rifles);
  // One instanced mesh for each Weapon model. They cast no shadow, to keep the draws of a full wave low.
  const carried = new Map<Gun, InstancedMesh>();
  for (const gun of arms.values()) {
    const mesh = instanced(gun.geometry, gun.material);
    mesh.receiveShadow = true;
    carried.set(gun, mesh);
  }
  const held = [rifles, ...carried.values()];

  const blob = instanced(
    new PlaneGeometry(BLOB, BLOB).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({
      color: 0,
      map: blobTexture(),
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );

  /** The meshes shown only while they have instances, besides the looks. */
  const counted = [...held, blob];

  const pose: PlayerPose = { x: 0, z: 0, yaw: 0, eye: EYE_HEIGHT, lean: 0, weapon: -1, down: false, aim: false };
  const world = new Matrix4();
  const back = new Matrix4();
  const skin = new Matrix4();
  const gun = new Matrix4();
  const at = new Vector3();
  const size = new Vector3();
  const flat = new Quaternion();
  let frame = 0;
  /** The Bots in view, by their place in the list, nearest first, and how far off each is. */
  const order = new Int32Array(MAX_BOTS);
  const distances = new Float32Array(MAX_BOTS);

  /** Poses one Bot and keeps its bone matrices relative to its feet. */
  function poseBot(look: Look, slot: Slot, bot: Bot, camera: Pose | undefined, away: number, gun?: Gun, name?: string) {
    slot.holding = gun;
    pose.weapon = gun ? holdAs(name!) : -1;
    pose.fore = gun?.fore;
    pose.x = bot.x;
    pose.z = bot.z;
    pose.yaw = bot.yaw;
    pose.down = !bot.alive;
    pose.aim = bot.alive && bot.visible;
    // Aimed at the player, who is just below the camera.
    pose.pitch = camera && pose.aim ? Math.atan2(camera.y - 0.5 - RIFLE_HEIGHT, Math.max(4, away)) : 0;
    pose.fired = slot.fired;
    slot.made.update(pose, slot.pending);
    slot.pending = 0;
    slot.fired = false;
    slot.alive = bot.alive;
    slot.posed = true;
    const root = slot.made.root;
    back.copy(root.matrixWorld).invert();
    slot.turn.copy(root.quaternion);
    slot.lift = root.position.y;
    for (let j = 0; j < slot.bones.length; j++) {
      skin.multiplyMatrices(back, slot.bones[j].matrixWorld).multiply(look.inverses[j]).multiply(look.bind);
      skin.toArray(slot.pose, j * 16);
    }
    if (look !== tinted) {
      slot.made.holder.updateWorldMatrix(true, false);
      slot.grip.multiplyMatrices(back, slot.made.holder.matrixWorld);
    }
  }

  return {
    /** Makes one more figure ahead for the look short of the most; false once each has its share. */
    prewarm() {
      let short: Look | undefined;
      for (const [look, share] of wanted) if (look.made < share && look.made < (short?.made ?? MAX_BOTS)) short = look;
      short?.spare.push(short.slot());
      return !!short;
    },
    meshes: [tinted.mesh, blob, ...looks.slice(1).map((look) => look.mesh), ...(textured.size ? held : [])],
    update(list: readonly Bot[], seconds: number, camera?: Pose) {
      frame++;
      const fx = camera ? -Math.sin(camera.yaw) : 0;
      const fz = camera ? -Math.cos(camera.yaw) : 0;
      const cone = Math.cos(Math.atan(CONE * pitchSpread(camera?.pitch ?? 0)));
      let near = 0;
      for (let i = 0; i < list.length && i < MAX_BOTS; i++) {
        const bot = list[i];
        const look = bot.alive || bot.dying >= 0 ? lookOf(bot) : undefined;
        const owner = owners[i];
        if (owner !== look) {
          if (owner) release(owner, i);
          owners[i] = look;
        }
        if (!look) continue;
        const slot = (look.slots[i] ??= look.spare.pop() ?? look.slot());
        slot.pending += seconds;
        // A shot between two posings still kicks the rifle at the next one.
        slot.fired ||= bot.flash > 0;
        const dx = camera ? bot.x - camera.x : 0;
        const dz = camera ? bot.z - camera.z : 0;
        const away = Math.hypot(dx, dz);
        if (away > 4 && dx * fx + dz * fz < away * cone) continue;
        let k = near++;
        for (; k > 0 && distances[order[k - 1]] > away; k--) order[k] = order[k - 1];
        order[k] = i;
        distances[i] = away;
      }
      for (const look of looks) look.count = look.casters.count = 0;
      for (const mesh of held) mesh.count = 0;
      let armedCasters = 0;
      let blobs = 0;
      for (let k = 0; k < near; k++) {
        const i = order[k];
        const bot = list[i];
        const look = lookOf(bot);
        const slot = look.slots[i]!;
        const away = distances[i];
        const casts = k < SHADOW_CASTERS && away <= SHADOWED;
        const every = away > QUARTER_RATE ? 4 : away > HALF_RATE ? 2 : 1;
        const name = look === tinted ? undefined : botWeapon(bot.kind, bot.variant);
        const arm = name === undefined ? undefined : arms.get(name);
        // A recycled Bot with another Weapon is posed again at once.
        if (!slot.posed || bot.alive !== slot.alive || slot.holding !== arm || (frame + i) % every === 0) {
          poseBot(look, slot, bot, camera, away, arm, name);
        }
        const n = look.count++;
        if (casts) look.casters.count++;
        (look.texture.image.data as Float32Array).set(slot.pose, n * look.stride);
        const scale = KIND_SIZES[bot.kind];
        // A dead Bot lies where it fell, then sinks.
        const sink = bot.alive ? 0 : Math.max(0, bot.dying - 1.3) * 0.7;
        world.compose(at.set(bot.x, slot.lift * scale - sink, bot.z), slot.turn, size.setScalar(scale));
        look.mesh.setMatrixAt(n, world);
        if (look === tinted) look.mesh.setColorAt(n, KIND_TINTS[bot.kind]);
        else {
          const own = arm && away <= FAR_ARMS ? carried.get(arm) : undefined;
          const mesh = own ?? rifles;
          gun.multiplyMatrices(world, slot.grip);
          if (!own) gun.multiply(rifle.matrixWorld);
          mesh.setMatrixAt(mesh.count++, gun);
          if (!own && casts) armedCasters++;
        }
        if (!casts) {
          const shade = scale * Math.max(0, 1 - sink * 2);
          blob.setMatrixAt(blobs++, world.compose(at.set(bot.x, 0.02, bot.z), flat, size.set(shade, 1, shade)));
        }
      }
      for (const look of looks) {
        look.mesh.count = look.count;
        look.mesh.visible = look.count > 0;
        if (!look.count) continue;
        look.mesh.instanceMatrix.needsUpdate = true;
        look.texture.needsUpdate = true;
      }
      if (tinted.count > 0) tinted.mesh.instanceColor!.needsUpdate = true;
      rifleCasters.count = armedCasters;
      blob.count = blobs;
      for (const mesh of counted) {
        mesh.visible = mesh.count > 0;
        if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
