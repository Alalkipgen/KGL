import sharp from 'sharp';
import { Mesh, MeshBasicMaterial, Points } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { addProps } from '../../src/render/props.ts';
import { PROP } from '../../src/world/format.ts';
import { encodeRenderPack } from '../../tools/map-builder/glb.ts';
import { groundRaster, RASTER_SIZE } from '../../tools/map-builder/ground.ts';
import { buildChunks } from '../../tools/map-builder/mesh.ts';
import { RASTER } from '../../tools/map-builder/palette.ts';
import type { Prop } from '../../tools/map-builder/props.ts';
import { roadWays } from '../../tools/map-builder/roads.ts';
import { box, footprint, osmWay } from './support.ts';

const footprints = [footprint(box(-900, -900, -890, -890)), footprint(box(10, 10, 20, 18), 6.2, 7)];
const props: Prop[] = [
  { x: -895, z: -880, kind: PROP.shade, scale: 1, tint: 10 },
  // A wire running 20 m South.
  { x: 30, z: 30, kind: PROP.pole, scale: 1, tint: 0, wire: { length: 20, angle: Math.PI / 2 } },
  // In a chunk with no building.
  { x: 500, z: -500, kind: PROP.tree, scale: 1.2, tint: 200 },
];

async function load(bytes: Uint8Array) {
  return (await new GLTFLoader().parseAsync(bytes.slice().buffer, '')).scene;
}

describe('Render Pack', () => {
  it('loads in Three.js as one unlit node per chunk with vertex colours', async () => {
    const bytes = await encodeRenderPack(buildChunks(footprints), props);
    expect(await encodeRenderPack(buildChunks(footprints), props)).toEqual(bytes);
    const scene = await load(bytes);
    expect(scene.children.map((node) => node.name)).toEqual([
      'chunk-0-0',
      'chunk-4-4',
      'props-0-0',
      'props-6-2',
      'props-4-4',
    ]);
    for (const node of scene.children.filter((child) => child instanceof Mesh)) {
      const material = node.material as MeshBasicMaterial;
      expect(material).toBeInstanceOf(MeshBasicMaterial);
      expect(material.vertexColors).toBe(true);
      expect(node.geometry.getAttribute('position').array).toBeInstanceOf(Float32Array);
      expect(node.geometry.getAttribute('color').normalized).toBe(true);
      expect(node.geometry.getAttribute('color').itemSize).toBe(4);
      expect(node.geometry.index!.array).toBeInstanceOf(Uint16Array);
    }
  });

  it('merges the props into their chunk meshes, so they cost no draw call', async () => {
    const scene = await load(await encodeRenderPack(buildChunks(footprints), props));
    const sizes = () =>
      new Map(
        scene.children
          .filter((child) => child instanceof Mesh)
          .map((mesh) => [mesh.name, mesh.geometry.getAttribute('position').count]),
      );
    const before = sizes();
    addProps(scene, new MeshBasicMaterial({ vertexColors: true }));
    expect(scene.children.filter((child) => child instanceof Points)).toEqual([]);
    const after = sizes();
    expect([...after.keys()].sort()).toEqual(['chunk-0-0', 'chunk-4-4', 'chunk-6-2']);
    expect(after.get('chunk-0-0')).toBeGreaterThan(before.get('chunk-0-0')!);
    for (const mesh of scene.children as Mesh[]) {
      const { geometry } = mesh;
      expect(geometry.getAttribute('color').itemSize).toBe(4);
      const count = geometry.getAttribute('position').count;
      for (const i of geometry.index!.array) expect(i).toBeLessThan(count);
    }
    const street = (scene.children as Mesh[]).find((mesh) => mesh.name === 'chunk-4-4')!;
    street.geometry.computeBoundingBox();
    expect(street.geometry.boundingBox!.max.z).toBeGreaterThan(49.9);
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
    const road = [1, 3, 5].map((i) => Number.parseInt(RASTER.roads.primary.slice(i, i + 2), 16));
    const off = (pixel: number[]) => Math.hypot(...pixel.map((channel, i) => channel - road[i]));
    expect(off(at(0, -500))).toBeLessThan(14);
    expect(off(at(0, 500))).toBeGreaterThan(30);
  });
});
