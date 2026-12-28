/**
 * Character Figures: low-poly people with round limbs, a face, hair, hands and boots, lit in the shader
 * by a fixed sun with a soft rim, so they read as solid from every side. Knees bend and free arms swing
 * in the vertex shader, so a whole figure still costs one draw call for the body and one for the legs.
 */
import {
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
} from 'three';
import { createShapes, JOINT, type Shapes, type Vec } from './shapes';

export interface Outfit {
  jacket: number;
  pants: number;
  boot: number;
  pack: number;
  flap: number;
  hair: number;
  skin: number;
  /** A vest with pouches over the jacket. */
  vest?: number;
  /** A cap with a brim in place of bare hair, and its band and neck scarf. */
  cap?: number;
  accent?: number;
  /** The jacket, pants and vest take each instance's tint. */
  tinted?: boolean;
}

/** How the arms are held: free at the sides, around a long gun, or lying down behind it. */
export type Arms = 'hang' | 'aim' | 'prone';

/** Where the knees and shoulders turn, from the hip and from the feet. */
export const KNEE = -0.4;
export const SHOULDER = 1.38;
const EYE_WHITE = 0xe8e2d6;
const EYE = 0x1d130d;
const LIP = 0x7e4a3b;
const STRAP = 0x25221d;

/** Where each arm's elbow and hand are, from the feet. */
const ARMS: Record<Arms, { elbow: [Vec, Vec]; hand: [Vec, Vec] }> = {
  hang: {
    elbow: [[-0.275, 1.1, 0.01], [0.275, 1.1, 0.01]],
    hand: [[-0.285, 0.84, -0.03], [0.285, 0.84, -0.03]],
  },
  aim: {
    elbow: [[-0.14, 1.15, -0.2], [0.31, 1.13, -0.01]],
    hand: [[0.13, 1.28, -0.45], [0.23, 1.3, -0.22]],
  },
  prone: {
    elbow: [[-0.14, 1.45, -0.15], [0.34, 1.34, -0.14]],
    hand: [[0.17, 1.84, 0.0], [0.23, 1.62, 0.02]],
  },
};

function head(s: Shapes, o: Outfit) {
  const skin = o.skin;
  s.tube([0, 1.42, 0], [0, 1.52, -0.005], 0.062, 0.058, skin);
  s.ball([0, 1.625, -0.005], [0.108, 0.13, 0.116], skin, {}, 10, 7);
  s.ball([0, 1.575, -0.028], [0.08, 0.068, 0.086], skin, {}, 8, 4);
  for (const x of [-0.042, 0.042]) {
    s.box([0.032, 0.015, 0.012], [x, 1.632, -0.113], EYE_WHITE);
    s.box([0.014, 0.014, 0.006], [x, 1.632, -0.121], EYE);
    s.box([0.05, 0.012, 0.014], [x, 1.66, -0.113], o.hair);
  }
  s.tube([0, 1.635, -0.112], [0, 1.598, -0.128], 0.011, 0.018, skin, {}, 5);
  s.box([0.046, 0.012, 0.012], [0, 1.563, -0.11], LIP);
  for (const x of [-0.112, 0.112]) s.ball([x, 1.615, 0.008], [0.018, 0.034, 0.024], skin, {}, 6, 3);
  // Hair over the top and the back of the head.
  s.ball([0, 1.678, 0.016], [0.118, 0.086, 0.122], o.hair, {}, 10, 5);
  s.ball([0, 1.625, 0.04], [0.104, 0.098, 0.088], o.hair, {}, 8, 5);
  if (o.cap === undefined) return;
  const cap: { cloth?: boolean } = { cloth: false };
  s.ball([0, 1.718, 0.004], [0.128, 0.068, 0.134], o.cap, cap, 10, 4);
  s.tube([0, 1.688, 0.004], [0, 1.716, 0.004], 0.124, 0.122, o.accent ?? o.cap, cap, 10);
  s.box([0.15, 0.018, 0.09], [0, 1.69, -0.145], o.cap);
}

function arms(s: Shapes, o: Outfit, pose: Arms) {
  const { elbow, hand } = ARMS[pose];
  const cloth = o.tinted;
  for (const side of [0, 1]) {
    const x = side ? 0.225 : -0.225;
    const joint = pose !== 'hang' ? JOINT.still : side ? JOINT.rightArm : JOINT.leftArm;
    const look = { joint, cloth };
    s.ball([x * 0.94, SHOULDER - 0.015, 0], [0.07, 0.072, 0.07], o.jacket, look, 8, 5);
    s.tube([x, SHOULDER - 0.03, 0], elbow[side], 0.062, 0.05, o.jacket, look, 7);
    s.tube(elbow[side], hand[side], 0.052, 0.04, o.jacket, look, 7);
    const [hx, hy, hz] = hand[side];
    s.ball([hx, hy - (pose === 'hang' ? 0.035 : 0), hz], [0.038, 0.05, 0.044], o.skin, { joint }, 7, 4);
  }
}

/** Everything above the hips, standing with feet at the origin and facing −z. */
export function bodyShapes(o: Outfit, pose: Arms): Shapes {
  const s = createShapes();
  const cloth = { cloth: o.tinted };
  // Hips, belt and chest, wider at the shoulders and flatter front to back.
  s.ball([0, 0.86, 0], [0.168, 0.12, 0.12], o.pants, cloth, 10, 5);
  s.tube([0, 0.9, 0], [0, 0.945, 0], 0.166, 0.166, STRAP, {}, 10, 0.68);
  s.tube([0, 0.96, 0], [0, 1.34, 0], 0.158, 0.21, o.jacket, cloth, 12, 0.62);
  s.ball([0, 1.34, 0], [0.228, 0.105, 0.128], o.jacket, cloth, 12, 5);
  if (o.vest !== undefined) {
    s.tube([0, 1.0, -0.004], [0, 1.3, -0.004], 0.176, 0.205, o.vest, cloth, 12, 0.68);
    for (const x of [-0.085, 0, 0.085]) s.box([0.07, 0.1, 0.045], [x, 1.06, -0.135], STRAP);
  }
  if (o.accent !== undefined) s.tube([0, 1.43, 0], [0, 1.475, -0.005], 0.094, 0.082, o.accent, {}, 10);
  // Pack and straps.
  s.tube([0, 1.06, 0.17], [0, 1.25, 0.17], 0.148, 0.14, o.pack, {}, 10, 0.46);
  s.ball([0, 1.3, 0.172], [0.132, 0.062, 0.074], o.flap, {}, 10, 4);
  s.tube([-0.06, 1.07, 0.235], [0.06, 1.07, 0.235], 0.06, 0.06, o.flap, {}, 8, 0.55);
  for (const x of [-0.11, 0.11]) {
    s.box([0.045, 0.3, 0.016], [x, 1.24, -0.137], o.flap);
    s.box([0.045, 0.02, 0.27], [x, 1.405, 0.01], o.flap);
  }
  arms(s, o, pose);
  head(s, o);
  return s;
}

/** One leg hanging from its hip at the origin, 0.8 m long, the shin and boot turning at the knee. */
export function legGeometry(o: Outfit): BufferGeometry {
  const s = createShapes();
  const cloth = o.tinted;
  s.tube([0, -0.02, 0], [0, KNEE, 0], 0.098, 0.072, o.pants, { cloth }, 9);
  const shin = { joint: JOINT.knee, cloth };
  s.ball([0, KNEE, 0], [0.074, 0.074, 0.074], o.pants, shin, 8, 4);
  s.tube([0, KNEE, 0], [0, -0.66, 0.008], 0.07, 0.054, o.pants, shin, 9);
  const boot = { joint: JOINT.knee };
  s.tube([0, -0.63, 0.008], [0, -0.73, 0], 0.06, 0.06, o.boot, boot, 9);
  s.tube([0, -0.745, 0.02], [0, -0.752, -0.13], 0.058, 0.052, o.boot, boot, 9, 0.8);
  s.box([0.11, 0.018, 0.23], [0, -0.791, -0.05], STRAP, boot);
  return s.geometry();
}

const PARS = /* glsl */ `
attribute float joint;
attribute float cloth;
#ifdef USE_INSTANCING
attribute float bend;
attribute vec3 tint;
#endif
uniform float armSwing;
varying vec3 vShade;
vec3 kglTurnX(vec3 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
}
`;

const MOVE = /* glsl */ `
vec3 kglNormal = normal;
float kglTurn = 0.0;
float kglPivot = 0.0;
#ifdef USE_INSTANCING
if (joint > 0.5 && joint < 1.5) {
  kglTurn = -bend;
  kglPivot = ${KNEE.toFixed(2)};
}
#endif
if (joint > 1.5) {
  kglTurn = joint < 2.5 ? armSwing : -armSwing;
  kglPivot = ${SHOULDER.toFixed(2)};
}
if (kglTurn != 0.0) {
  transformed.y -= kglPivot;
  transformed = kglTurnX(transformed, kglTurn);
  transformed.y += kglPivot;
  kglNormal = kglTurnX(kglNormal, kglTurn);
}
`;

const LIGHT = /* glsl */ `
vec4 kglWorld = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
kglWorld = instanceMatrix * kglWorld;
kglNormal = mat3(instanceMatrix) * kglNormal;
#endif
kglWorld = modelMatrix * kglWorld;
kglNormal = normalize(mat3(modelMatrix) * kglNormal);
// The sun of Baked Lighting, high in the south-east, with sky light from above and a soft rim.
float kglSun = max(dot(kglNormal, normalize(vec3(1.0, 1.5, 1.0))), 0.0);
vec3 kglSky = mix(vec3(0.46, 0.4, 0.34), vec3(0.8, 0.86, 0.98), kglNormal.y * 0.5 + 0.5);
float kglRim = pow(1.0 - abs(dot(kglNormal, normalize(cameraPosition - kglWorld.xyz))), 3.0);
vShade = kglSky * 0.82 + vec3(1.0, 0.92, 0.78) * kglSun * 0.62 + kglRim * 0.22;
#ifdef USE_INSTANCING
vShade *= mix(vec3(1.0), tint, cloth);
#endif
`;

/** The one material of every figure; `armSwing` turns free arms, in radians. */
export function figureMaterial() {
  const armSwing = { value: 0 };
  const material = new MeshBasicMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.armSwing = armSwing;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${MOVE}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${LIGHT}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShade;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vShade;');
  };
  material.customProgramCacheKey = () => 'kgl-figure';
  return { material, armSwing };
}

/** Bodies or legs in one instanced mesh, each with its own knee angle and tint. */
export function createInstances(geometry: BufferGeometry, material: MeshBasicMaterial, count: number) {
  const bend = new InstancedBufferAttribute(new Float32Array(count), 1).setUsage(DynamicDrawUsage);
  const tint = new InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3).setUsage(DynamicDrawUsage);
  geometry.setAttribute('bend', bend);
  geometry.setAttribute('tint', tint);
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  return { mesh, bend, tint };
}

const SHADOW_SIDES = 16;

/** A soft round shadow on the ground under each figure, all in one instanced mesh. */
export function createBlobShadows(count: number) {
  const positions = [0, 0, 0];
  const colours = [1, 1, 1, 0.5];
  const indices: number[] = [];
  for (const [radius, alpha] of [
    [0.3, 0.36],
    [0.55, 0],
  ]) {
    for (let i = 0; i < SHADOW_SIDES; i++) {
      const angle = (i / SHADOW_SIDES) * Math.PI * 2;
      positions.push(Math.cos(angle) * radius, 0, -Math.sin(angle) * radius);
      colours.push(1, 1, 1, alpha);
    }
  }
  for (let i = 0; i < SHADOW_SIDES; i++) {
    const [a, b] = [1 + i, 1 + ((i + 1) % SHADOW_SIDES)];
    const [c, d] = [a + SHADOW_SIDES, b + SHADOW_SIDES];
    indices.push(0, a, b, a, c, d, a, d, b);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 4));
  geometry.setIndex(indices);
  const material = new MeshBasicMaterial({
    color: 0x000000,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  const matrix = new Matrix4();
  for (let i = 0; i < count; i++) mesh.setMatrixAt(i, matrix.makeScale(0, 0, 0));
  return {
    mesh,
    /** Places shadow `i`, `size` times a standing figure's; 0 hides it. */
    set(i: number, x: number, z: number, size: number) {
      matrix.makeScale(size, 1, size).setPosition(x, 0.015, z);
      mesh.setMatrixAt(i, matrix);
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

export type BlobShadows = ReturnType<typeof createBlobShadows>;
