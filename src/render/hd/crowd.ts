/**
 * The Bots in HD 3D: the soldier's lighter copy, posed by the same code as the player's, all drawn in one
 * call. Each Bot's bone matrices fill one row of a texture that the vertex shader reads, and its kind tints
 * the jacket. Bots near the camera cast real sun shadows; further ones get a soft round shadow instead.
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
  Vector2,
  Vector3,
  type Object3D,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { MAX_BOTS, type Bot } from '../../sim/combat';
import { EYE_HEIGHT } from '../../sim/sim-loop';
import { KIND_SIZES, KIND_TINTS, type BotFigures } from '../bots';
import type { PlayerPose } from '../player';
import type { Pose } from '../poses';
import { createFigure } from './soldier';

/** Bots further than these update their pose every second or fourth frame. */
const HALF_RATE = 30;
const QUARTER_RATE = 70;
/** A Bot outside this cone from the view direction is not drawn; it is wider than the screen. */
const CONE = Math.cos((65 * Math.PI) / 180);
/** Metres across the round shadow under a Bot. */
const BLOB = 1;
/** Bots within this many metres cast real shadows. */
const SHADOWED = 40;

/** The first skinned mesh of a loaded model. */
function skinned(scene: Object3D): SkinnedMesh {
  let found: SkinnedMesh | undefined;
  scene.traverse((object) => {
    if (!found && object instanceof SkinnedMesh) found = object;
  });
  if (!found) throw new Error('The Bot has no skin');
  return found;
}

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

/** Lit like the player's soldier, but skinned from the Bot's row of `bones`. */
function crowdMaterial(bones: DataTexture) {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.crowdBones = { value: bones };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SKIN_PARS}`)
      // The colour's alpha is how much of the kind's tint a part takes, not an opacity.
      .replace('#include <color_vertex>', 'vColor = vec4(color.rgb * mix(vec3(1.0), instanceColor, color.a), 1.0);')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${SKIN}\nobjectNormal = mat3(crowdSkin) * objectNormal;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = (crowdSkin * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * ${FILL.toFixed(2)};`,
    );
  };
  material.customProgramCacheKey = () => 'kgl-hd-crowd';
  return material;
}

/** The shadow pass skins the same way and drops Bots too far from `eye` to cast. */
function crowdDepthMaterial(bones: DataTexture, eye: { value: Vector2 }) {
  const material = new MeshDepthMaterial();
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    shader.uniforms.crowdBones = { value: bones };
    shader.uniforms.crowdEye = eye;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform vec2 crowdEye;\n${SKIN_PARS}`)
      .replace(
        '#include <begin_vertex>',
        `${SKIN}
vec3 transformed = (crowdSkin * vec4(position, 1.0)).xyz;
if (distance(instanceMatrix[3].xz, crowdEye) > ${SHADOWED.toFixed(1)}) transformed = vec3(0.0);`,
      );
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

export function createCrowd(soldier: GLTF, bots: { soldier: GLTF; rifle: GLTF }) {
  const body = skinned(bots.soldier.scene);
  body.updateMatrixWorld(true);
  const names = body.skeleton.bones.map((bone) => bone.name);
  const inverses = body.skeleton.boneInverses;
  const joints = names.length;
  const stride = joints * 16;

  // Copied now: the player's figure takes over the soldier's own skeleton, rifle and all.
  const template = clone(soldier.scene);
  /** A posing copy of the soldier's skeleton, one per Bot, made when the Bot first shows. */
  const figure = () => {
    const made = createFigure(clone(template), soldier.animations, null);
    const bones = names.map((name) => {
      const found = made.root.getObjectByName(name);
      if (!found) throw new Error(`The soldier has no ${name} bone`);
      return found;
    });
    return { made, bones, pose: new Float32Array(stride), turn: new Quaternion(), pending: 0, alive: false };
  };
  const slots: (ReturnType<typeof figure> | undefined)[] = [];
  slots[0] = figure();

  const wrist = names.indexOf('WristR');
  const rifle = firstMesh(bots.rifle.scene);
  rifle.updateWorldMatrix(true, false);
  const place = new Matrix4()
    .multiplyMatrices(inverses[wrist], body.bindMatrix)
    .invert()
    .multiply(slots[0].made.holder.matrix)
    .multiply(rifle.matrixWorld);
  const geometry = mergeRifle(body.geometry, rifle.geometry, place, wrist);

  const texture = new DataTexture(
    new Float32Array(stride * MAX_BOTS),
    joints * 4,
    MAX_BOTS,
    RGBAFormat,
    FloatType,
  );
  texture.magFilter = texture.minFilter = NearestFilter;
  texture.needsUpdate = true;
  const mesh = new InstancedMesh(geometry, crowdMaterial(texture), MAX_BOTS);
  const blob = new InstancedMesh(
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
    MAX_BOTS,
  );
  for (const m of [mesh, blob]) {
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 0;
    m.visible = false;
  }
  for (let i = 0; i < MAX_BOTS; i++) mesh.setColorAt(i, KIND_TINTS[0]);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  const eye = { value: new Vector2() };
  mesh.customDepthMaterial = crowdDepthMaterial(texture, eye);

  const pose: PlayerPose = { x: 0, z: 0, yaw: 0, eye: EYE_HEIGHT, lean: 0, weapon: -1, down: false, aim: false };
  const world = new Matrix4();
  const back = new Matrix4();
  const skin = new Matrix4();
  const at = new Vector3();
  const size = new Vector3();
  const flat = new Quaternion();
  let frame = 0;

  /** Poses one Bot and keeps its bone matrices relative to its feet. */
  function poseBot(slot: NonNullable<(typeof slots)[number]>, bot: Bot) {
    pose.x = bot.x;
    pose.z = bot.z;
    pose.yaw = bot.yaw;
    pose.down = !bot.alive;
    pose.aim = bot.alive && bot.visible;
    slot.made.update(pose, slot.pending);
    slot.pending = 0;
    slot.alive = bot.alive;
    back.copy(slot.made.root.matrixWorld).invert();
    slot.turn.copy(slot.made.root.quaternion);
    for (let j = 0; j < joints; j++) {
      skin.multiplyMatrices(back, slot.bones[j].matrixWorld).multiply(inverses[j]).multiply(body.bindMatrix);
      skin.toArray(slot.pose, j * 16);
    }
  }

  const figures: BotFigures = {
    meshes: [mesh, blob],
    update(list: readonly Bot[], seconds: number, camera?: Pose) {
      frame++;
      const data = texture.image.data as Float32Array;
      const fx = camera ? -Math.sin(camera.yaw) : 0;
      const fz = camera ? -Math.cos(camera.yaw) : 0;
      if (camera) eye.value.set(camera.x, camera.z);
      let n = 0;
      let blobs = 0;
      for (let i = 0; i < list.length && n < MAX_BOTS; i++) {
        const bot = list[i];
        if (!bot.alive && bot.dying < 0) continue;
        const slot = (slots[i] ??= figure());
        slot.pending += seconds;
        const dx = camera ? bot.x - camera.x : 0;
        const dz = camera ? bot.z - camera.z : 0;
        const away = Math.hypot(dx, dz);
        if (away > 4 && dx * fx + dz * fz < away * CONE) continue;
        const every = away > QUARTER_RATE ? 4 : away > HALF_RATE ? 2 : 1;
        if (bot.alive !== slot.alive || (frame + i) % every === 0) poseBot(slot, bot);
        data.set(slot.pose, n * stride);
        const scale = KIND_SIZES[bot.kind];
        // A dead Bot lies where it fell, then sinks.
        const sink = bot.alive ? 0 : Math.max(0, bot.dying - 1.3) * 0.7;
        mesh.setMatrixAt(n, world.compose(at.set(bot.x, -sink, bot.z), slot.turn, size.setScalar(scale)));
        mesh.setColorAt(n, KIND_TINTS[bot.kind]);
        if (away > SHADOWED) {
          const shade = scale * Math.max(0, 1 - sink * 2);
          blob.setMatrixAt(blobs++, world.compose(at.set(bot.x, 0.02, bot.z), flat, size.set(shade, 1, shade)));
        }
        n++;
      }
      mesh.count = n;
      blob.count = blobs;
      mesh.visible = n > 0;
      blob.visible = blobs > 0;
      mesh.instanceMatrix.needsUpdate = blob.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
      texture.needsUpdate = true;
    },
  };
  return figures;
}
