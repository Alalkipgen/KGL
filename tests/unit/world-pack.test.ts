import { describe, expect, it } from 'vitest';
import { FORMAT_VERSION } from '../../src/world/format.ts';
import { loadWorldPack, type PackManifest } from '../../src/world/load.ts';
import {
  WorldPackError,
  parseWorldPack,
  ringSuccessors,
  type WorldData,
} from '../../src/world/world-pack.ts';
import { encodeWorldPack } from '../../tools/map-builder/write.ts';
import { box, footprint, worldOf } from './support.ts';

function sample(): WorldData {
  const { data } = worldOf([
    footprint(box(0, 0, 10, 10), 3.25, 42),
    footprint(box(-20, -20, -12, -8), 6.5, 43),
  ]);
  return {
    ...data,
    roads: {
      x: Float32Array.of(0, 20),
      z: Float32Array.of(-5, -5),
      id: Uint32Array.of(100, 101),
      a: Uint32Array.of(0),
      b: Uint32Array.of(1),
      length: Float32Array.of(20),
      roadClass: Uint8Array.of(3),
      blocked: Uint8Array.of(1),
    },
    trunks: Float32Array.of(1.5, -7.25, 0.34, 3.8, -990.5, 990.25, 0.15, 8),
    spawns: [{ x: 1.5, z: -7.25, heading: -1.5, node: 1 }],
    buildings: [{ id: 42, height: 3.25, x: 5, z: 5, neutral: true }],
    sites: [
      { x: 1, z: 2, kind: 'worship', neutral: true, name: 'ရွှေဘုရား' },
      { x: 3, z: 4, kind: 'market', neutral: false, name: '' },
    ],
  };
}

const bytes = encodeWorldPack(sample());
const copy = () => bytes.slice().buffer;

describe('World Pack', () => {
  it('reads back exactly what was written', () => {
    const world = sample();
    const read = parseWorldPack(copy());
    expect(read).toEqual({ ...world, next: ringSuccessors(world.rings, world.vertices.length / 2) });
  });

  it('is deterministic', () => {
    expect(encodeWorldPack(sample())).toEqual(bytes);
  });

  it('starts with the magic and the format version', () => {
    expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe('KGLW');
    expect(new DataView(bytes.buffer).getUint16(4, true)).toBe(FORMAT_VERSION);
  });

  it.each([
    ['a wrong magic', (b: Uint8Array) => ((b[0] = 0x58), b), /not a World Pack/],
    ['another version', (b: Uint8Array) => ((b[4] = 9), b), /format version 9/],
    ['a truncated file', (b: Uint8Array) => b.slice(0, b.length - 40), /out of range/],
    ['a short file', (b: Uint8Array) => b.slice(0, 20), /too short/],
    ['a missing section', (b: Uint8Array) => ((b[60] = 0x58), b), /missing/],
  ])('refuses %s', (_, damage, message) => {
    const damaged = damage(bytes.slice());
    expect(() => parseWorldPack(damaged.buffer as ArrayBuffer)).toThrow(message);
    expect(() => parseWorldPack(damaged.buffer as ArrayBuffer)).toThrow(WorldPackError);
  });
});

describe('loadWorldPack', () => {
  const manifest: PackManifest = {
    format: FORMAT_VERSION,
    rawManifestSha256: '',
    packs: { 'world-pack.bin': { bytes: bytes.length, sha256: '' } },
  };
  const server =
    (files: Record<string, BodyInit>) =>
    async (input: RequestInfo | URL): Promise<Response> => {
      const body = files[String(input)];
      return body === undefined ? new Response('', { status: 404 }) : new Response(body);
    };
  const files = { '/packs/packs.json': JSON.stringify(manifest), '/packs/world-pack.bin': bytes.slice() };

  it('loads the pack the manifest describes', async () => {
    const world = await loadWorldPack('/', server(files));
    expect(world.spawns).toHaveLength(1);
  });

  it.each([
    ['is missing', { '/packs/packs.json': files['/packs/packs.json'] }, /HTTP 404/],
    ['has another length', { ...files, '/packs/world-pack.bin': bytes.slice(4) }, /bytes, not/],
    [
      'comes with another format',
      { ...files, '/packs/packs.json': JSON.stringify({ ...manifest, format: FORMAT_VERSION + 1 }) },
      /does not describe/,
    ],
  ])('stops when the pack %s', async (_, broken, message) => {
    await expect(loadWorldPack('/', server(broken))).rejects.toThrow(message);
  });
});
