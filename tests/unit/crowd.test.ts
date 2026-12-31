import { BoxGeometry, Matrix4, MeshStandardMaterial, Vector3, type InstancedMesh } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { createCrowd } from '../../src/render/hd/crowd.ts';
import { BOT_VARIANTS, MAX_BOTS, type Bot, type BotVariant } from '../../src/sim/combat.ts';
import { characterModel, packModel } from './models.ts';

const bot = (over: Partial<Bot> = {}) =>
  ({ x: 0, z: -10, yaw: 0, kind: 0, variant: 'sac', alive: true, dying: -1, visible: false, flash: 0, ...over }) as Bot;
/** Looking along -z from the origin, as yaw 0 does. */
const CAMERA = { x: 0, y: 1.6, z: 0, yaw: 0, pitch: 0 };

describe('HD Bots', () => {
  let figures: ReturnType<typeof createCrowd>;
  let mesh: InstancedMesh;
  let triangles: number[];

  beforeAll(async () => {
    const [soldier, lighter, rifle] = await Promise.all(['soldier.glb', 'bot.glb', 'bot-rifle.glb'].map(packModel));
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
    const wave = Array.from({ length: MAX_BOTS }, (_, i) => bot({ x: i - MAX_BOTS / 2, z: -20, kind: i % 4 }));
    figures.update(wave, 1 / 60, CAMERA);
    expect(mesh.count).toBe(MAX_BOTS);
  });

  it('draw those a little further to the side as the camera looks down', () => {
    // 70 degrees off the way it looks.
    const aside = bot({ x: 10 * Math.sin((70 * Math.PI) / 180), z: -10 * Math.cos((70 * Math.PI) / 180) });
    figures.update([aside], 1 / 60, CAMERA);
    expect(mesh.count).toBe(0);
    figures.update([aside], 1 / 60, { ...CAMERA, pitch: -0.9 });
    expect(mesh.count).toBe(1);
  });

  it('cast real shadows from the nearest six, the rest standing on round ones', () => {
    const [, blobs] = figures.meshes as InstancedMesh[];
    /** What the shadow pass would draw. */
    const casters = () => {
      mesh.onBeforeShadow(null!, null!, null!, null!, null!, null!, null!);
      const count = mesh.count;
      mesh.onAfterShadow(null!, null!, null!, null!, null!, null!, null!);
      return count;
    };
    const line = (count: number) => Array.from({ length: count }, (_, i) => bot({ z: -10 - i }));
    figures.update(line(6), 1 / 60, CAMERA);
    expect(blobs.count).toBe(0);
    expect(casters()).toBe(6);
    figures.update(line(MAX_BOTS).reverse(), 1 / 60, CAMERA);
    expect(blobs.count).toBe(MAX_BOTS - 6);
    expect(casters()).toBe(6);
    expect(mesh.count).toBe(MAX_BOTS);
    // Nearest first, so those are the six that cast.
    const first = new Matrix4();
    mesh.getMatrixAt(0, first);
    expect(first.elements[14]).toBeCloseTo(-10);
  });

  it('upload nothing for meshes with no instances', () => {
    const [body, blobs] = figures.meshes as InstancedMesh[];
    figures.update([bot()], 1 / 60, CAMERA);
    const versions = () => [body.instanceColor!.version, body.instanceMatrix.version, blobs.instanceMatrix.version];
    const before = versions();
    figures.update([bot({ z: 20 })], 1 / 60, CAMERA);
    expect(versions()).toEqual(before);
  });

  it('leave the picture once their body is cleared', () => {
    figures.update([bot({ alive: false, dying: 0.5 })], 1 / 60, CAMERA);
    expect(mesh.count).toBe(1);
    figures.update([bot({ alive: false, dying: -1 })], 1 / 60, CAMERA);
    expect(mesh.count).toBe(0);
  });
});

describe('HD Bot Variants', () => {
  let figures: ReturnType<typeof createCrowd>;
  /** The textured meshes in `BOT_VARIANTS` order, then the rifles. */
  let looks: InstancedMesh[];
  let rifles: InstancedMesh;

  beforeAll(async () => {
    const [soldier, lighter, rifle, ...characters] = await Promise.all([
      ...['soldier.glb', 'bot.glb', 'bot-rifle.glb'].map(packModel),
      ...['BotA', 'BotB', 'BotC'].map(characterModel),
    ]);
    const variants = Object.fromEntries(BOT_VARIANTS.map((v, i) => [v, characters[i]]));
    figures = createCrowd(soldier, { soldier: lighter, rifle }, variants);
    looks = figures.meshes.slice(2, 5) as InstancedMesh[];
    rifles = figures.meshes[5] as InstancedMesh;
  });

  const wave = (variants: readonly BotVariant[]) =>
    variants.map((variant, i) => bot({ x: i - variants.length / 2, z: -20, variant }));

  it('draw a full pool across the three variants', () => {
    figures.update(
      wave(Array.from({ length: MAX_BOTS }, (_, i) => BOT_VARIANTS[i % BOT_VARIANTS.length])),
      1 / 60,
      CAMERA,
    );
    for (const look of looks) expect(look.count).toBe(MAX_BOTS / BOT_VARIANTS.length);
    expect(rifles.count).toBe(MAX_BOTS);
  });

  it('draw each variant with its own model, and their rifles together', () => {
    figures.update(wave(['sac', 'pla', 'nscn', 'sac', 'pla']), 1 / 60, CAMERA);
    expect(looks.map((mesh) => mesh.count)).toEqual([2, 2, 1]);
    expect(rifles.count).toBe(5);
    expect((figures.meshes[0] as InstancedMesh).visible).toBe(false);
  });

  it('hold the rifle in front at chest height', () => {
    figures.update([bot({ variant: 'pla', visible: true })], 1 / 60, CAMERA);
    const place = new Matrix4();
    rifles.getMatrixAt(0, place);
    const grip = new Vector3().setFromMatrixPosition(place);
    expect(grip.y).toBeGreaterThan(1);
    expect(grip.y).toBeLessThan(1.7);
    expect(Math.hypot(grip.x, grip.z + 10)).toBeLessThan(0.6);
    const muzzle = new Vector3(0, 0, -0.5).applyMatrix4(place);
    // Yaw 0 looks along -z.
    expect(muzzle.z).toBeLessThan(grip.z - 0.4);
  });

  it('keep a fallen Bot above the ground until it sinks', () => {
    for (let k = 0; k < 60; k++) figures.update([bot({ variant: 'nscn', alive: false, dying: 0.9 })], 1 / 60, CAMERA);
    const mesh = looks[2];
    const world = new Matrix4();
    mesh.getMatrixAt(0, world);
    expect(new Vector3().setFromMatrixPosition(world).y).toBeGreaterThan(0.05);
  });

  it('give a distant Bot the light rifle in place of its Weapon model', async () => {
    const [soldier, lighter, rifle] = await Promise.all(['soldier.glb', 'bot.glb', 'bot-rifle.glb'].map(packModel));
    const gun = { geometry: new BoxGeometry(), material: new MeshStandardMaterial(), muzzle: new Vector3() };
    const armed = createCrowd(
      soldier,
      { soldier: lighter, rifle },
      { nscn: await characterModel('BotC') },
      new Map([['AK', gun]]),
    );
    const [light, carried] = armed.meshes.slice(3) as InstancedMesh[];
    armed.update([bot({ variant: 'nscn', z: -10 }), bot({ variant: 'nscn', z: -30 })], 1 / 60, CAMERA);
    expect([carried.count, light.count]).toEqual([1, 1]);
  });

  it('make figures ahead, and pose every Bot when one variant outnumbers them', async () => {
    const [soldier, lighter, rifle, a, b] = await Promise.all([
      ...['soldier.glb', 'bot.glb', 'bot-rifle.glb'].map(packModel),
      ...['BotA', 'BotB'].map(characterModel),
    ]);
    const pooled = createCrowd(soldier, { soldier: lighter, rifle }, { sac: a, pla: b });
    let made = 0;
    while (pooled.prewarm()) made++;
    // Ten for each model, and ten for the tinted soldier that stands in for the third variant.
    expect(made).toBe(29);
    const [tinted, , first, second] = pooled.meshes as InstancedMesh[];
    pooled.update(wave(Array.from({ length: MAX_BOTS }, () => 'sac')), 1 / 60, CAMERA);
    expect(first.count).toBe(MAX_BOTS);
    // Gone, and back as the other variants: their figures pose them again.
    pooled.update(wave(['sac']).map((gone) => ({ ...gone, alive: false, dying: -1 })), 1 / 60, CAMERA);
    pooled.update(wave(['pla', 'nscn', 'sac']), 1 / 60, CAMERA);
    expect([first.count, second.count, tinted.count]).toEqual([1, 1, 1]);
    expect(pooled.prewarm()).toBe(false);
  });

  it('fall back to the tinted soldier for a variant without a model', async () => {
    const [soldier, lighter, rifle] = await Promise.all(['soldier.glb', 'bot.glb', 'bot-rifle.glb'].map(packModel));
    const fallback = createCrowd(soldier, { soldier: lighter, rifle }, { sac: await characterModel('BotA') });
    fallback.update(wave(['sac', 'pla', 'nscn']), 1 / 60, CAMERA);
    expect((fallback.meshes[0] as InstancedMesh).count).toBe(2);
    expect((fallback.meshes[2] as InstancedMesh).count).toBe(1);
  });
});
