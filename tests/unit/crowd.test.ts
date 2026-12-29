import { readFileSync } from 'node:fs';
import { Matrix4, Vector3, type InstancedMesh, type MeshStandardMaterial } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { createCrowd } from '../../src/render/hd/crowd.ts';
import { MAX_BOTS, type Bot } from '../../src/sim/combat.ts';

const model = (path: string) => {
  const data = new Uint8Array(readFileSync(`public/hd-pack/v1/models/${path}`));
  return new GLTFLoader().parseAsync(data.buffer, '');
};

const bot = (over: Partial<Bot> = {}) =>
  ({ x: 0, z: -10, yaw: 0, kind: 0, alive: true, dying: -1, visible: false, ...over }) as Bot;
/** Looking along -z from the origin, as yaw 0 does. */
const CAMERA = { x: 0, y: 1.6, z: 0, yaw: 0, pitch: 0 };

describe('HD Bots', () => {
  let figures: ReturnType<typeof createCrowd>;
  let mesh: InstancedMesh;
  let triangles: number[];

  beforeAll(async () => {
    const [soldier, lighter, rifle] = await Promise.all(['soldier.glb', 'bot.glb', 'bot-rifle.glb'].map(model));
    figures = createCrowd(soldier, { soldier: lighter, rifle });
    mesh = figures.meshes[0] as InstancedMesh;
    triangles = [lighter, rifle].map((gltf) => {
      let count = 0;
      gltf.scene.traverse((object) => {
        if ('isMesh' in object) count += (object as InstancedMesh).geometry.getIndex()!.count / 3;
      });
      return count;
    });
  });

  /** Where instance `n` puts each vertex, computed as the vertex shader does it. */
  function vertices(n: number): Vector3[] {
    const uniforms = {} as Record<string, { value: { image: { data: Float32Array } } }>;
    const shader = { uniforms, vertexShader: '', fragmentShader: '' };
    (mesh.material as MeshStandardMaterial).onBeforeCompile(shader as never, undefined as never);
    const bones = shader.uniforms.crowdBones.value.image.data;
    const stride = bones.length / MAX_BOTS;
    const position = mesh.geometry.getAttribute('position');
    const joint = mesh.geometry.getAttribute('skinIndex');
    const weight = mesh.geometry.getAttribute('skinWeight');
    const world = new Matrix4();
    mesh.getMatrixAt(n, world);
    const skin = new Matrix4();
    return Array.from({ length: position.count }, (_, i) => {
      const sum = new Vector3();
      for (let k = 0; k < 4; k++) {
        const share = weight.getComponent(i, k);
        if (!share) continue;
        skin.fromArray(bones, n * stride + joint.getComponent(i, k) * 16);
        sum.addScaledVector(new Vector3().fromBufferAttribute(position, i).applyMatrix4(skin), share);
      }
      return sum.applyMatrix4(world);
    });
  }

  it('are light copies, drawn in one call with a round shadow in another', () => {
    expect(triangles[0]).toBeLessThanOrEqual(2_000);
    expect(triangles[1]).toBeLessThanOrEqual(400);
    expect(figures.meshes).toHaveLength(2);
  });

  it('stand upright at their place, holding the rifle ahead of them', () => {
    figures.update([bot()], 1 / 60, CAMERA);
    expect(mesh.count).toBe(1);
    const points = vertices(0);
    const ys = points.map((p) => p.y);
    expect(Math.min(...ys)).toBeGreaterThan(-0.1);
    expect(Math.max(...ys)).toBeGreaterThan(1.6);
    expect(Math.max(...ys)).toBeLessThan(2);
    for (const p of points) expect(Math.hypot(p.x, p.z + 10)).toBeLessThan(1.3);
    // Yaw 0 looks along -z, so the muzzle reaches furthest that way.
    const rifle = points.slice(-mesh.geometry.getAttribute('position').count / 8);
    expect(Math.min(...rifle.map((p) => p.z))).toBeLessThan(-10.4);
  });

  it('skip those behind the camera, and draw a whole wave at once', () => {
    figures.update([bot({ z: 20 })], 1 / 60, CAMERA);
    expect(mesh.count).toBe(0);
    expect(mesh.visible).toBe(false);
    const wave = Array.from({ length: MAX_BOTS }, (_, i) => bot({ x: i - 8, z: -20, kind: i % 4 }));
    figures.update(wave, 1 / 60, CAMERA);
    expect(mesh.count).toBe(MAX_BOTS);
  });

  it('leave the picture once their body is cleared', () => {
    figures.update([bot({ alive: false, dying: 0.5 })], 1 / 60, CAMERA);
    expect(mesh.count).toBe(1);
    figures.update([bot({ alive: false, dying: -1 })], 1 / 60, CAMERA);
    expect(mesh.count).toBe(0);
  });
});