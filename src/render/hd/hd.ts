/**
 * HD 3D, loaded only when the player picks it: real textures, a real sun with shadows and rigged soldiers,
 * the player's and the Bots', on the same town and the same game as Classic.
 */
import {
  InterleavedBuffer,
  InterleavedBufferAttribute,
  PCFShadowMap,
  Vector3,
  type BufferGeometry,
  type DataTexture,
  type Material,
} from 'three';
import type { WorldData } from '../../world/world-pack';
import type { BotFigures } from '../bots';
import { builtIndex } from '../detail';
import type { PlayerModel } from '../player';
import type { View } from '../view';
import { loadHdAssets } from './assets';
import { createCasters } from './casters';
import { createCrowd } from './crowd';
import { hdGround } from './ground';
import { hdCityMaterial, leafDepthMaterial } from './materials';
import { createSoldier } from './soldier';
import { createSun, SHADOW_HALF } from './sun';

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

/** Turns the Classic scene into HD 3D and returns the figures to draw in it. */
export async function enterHd(
  view: View,
  world: WorldData,
  files: Map<string, ArrayBuffer>,
): Promise<{ figure: PlayerModel; bots: BotFigures | null }> {
  const assets = await loadHdAssets(files, view.anisotropy);
  // The Bots copy the soldier's skeleton before the player's figure takes it over.
  const bots = assets.bots && createCrowd(assets.soldier, assets.bots);
  const soldier = createSoldier(assets);
  view.upgrade(({ renderer, scene, chunks, ground }) => {
    const classic = chunks[0].material as Material;
    const leafAtlas = classic.userData.leafAtlas as { value: DataTexture };
    const material = hdCityMaterial(assets, leafAtlas);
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
    const earth = hdGround(assets, world);
    earth.matrixAutoUpdate = false;
    const sun = createSun();
    const casters = createCasters(chunks, leafDepthMaterial(leafAtlas), SHADOW_HALF * 1.3);
    scene.add(earth, ...sun.objects, casters.mesh);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    return (camera) => casters.follow(sun.follow(camera));
  });
  return { figure: soldier, bots };
}