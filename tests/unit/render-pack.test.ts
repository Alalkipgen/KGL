import sharp from 'sharp';
import { MeshBasicMaterial, type Mesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { encodeRenderPack } from '../../tools/map-builder/glb.ts';
import { groundRaster, RASTER_SIZE } from '../../tools/map-builder/ground.ts';
import { buildChunks } from '../../tools/map-builder/mesh.ts';
import { RASTER } from '../../tools/map-builder/palette.ts';
import { roadWays } from '../../tools/map-builder/roads.ts';
import { box, footprint, osmWay } from './support.ts';

const footprints = [footprint(box(-900, -900, -890, -890)), footprint(box(10, 10, 20, 18), 6.2, 7)];

describe('Render Pack', () => {
  it('loads in Three.js as one unlit node per chunk with vertex colours', async () => {
    const bytes = await encodeRenderPack(buildChunks(footprints));
    expect(await encodeRenderPack(buildChunks(footprints))).toEqual(bytes);
    const { scene } = await new GLTFLoader().parseAsync(bytes.slice().buffer, '');
    expect(scene.children.map((node) => node.name)).toEqual(['chunk-0-0', 'chunk-2-2']);
    for (const node of scene.children as Mesh[]) {
      const material = node.material as MeshBasicMaterial;
      expect(material).toBeInstanceOf(MeshBasicMaterial);
      expect(material.vertexColors).toBe(true);
      expect(node.geometry.getAttribute('position').array).toBeInstanceOf(Float32Array);
      expect(node.geometry.getAttribute('color').normalized).toBe(true);
      expect(node.geometry.index!.array).toBeInstanceOf(Uint16Array);
    }
  });
});

describe('Ground Raster', () => {
  it('puts roads where the map has them, North up', async () => {
    const ways = roadWays([
      osmWay(
        1,
        [
          [-1000, -500],
          [1000, -500],
        ],
        { highway: 'primary' },
      ),
    ]);
    const webp = await groundRaster({ footprints: [], ways, water: { area: [] } });
    const { data, info } = await sharp(webp).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([RASTER_SIZE, RASTER_SIZE]);
    const at = (x: number, z: number) => {
      const px = Math.floor(((x + 1000) / 2000) * RASTER_SIZE);
      const py = Math.floor(((z + 1000) / 2000) * RASTER_SIZE);
      return [
        ...data.subarray((py * info.width + px) * info.channels, (py * info.width + px) * info.channels + 3),
      ];
    };
    const road = Number.parseInt(RASTER.roads.primary.slice(1, 3), 16);
    expect(Math.abs(at(0, -500)[0] - road)).toBeLessThan(8);
    expect(Math.abs(at(0, 500)[0] - road)).toBeGreaterThan(30);
  });
});
