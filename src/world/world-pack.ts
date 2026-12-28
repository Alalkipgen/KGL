/**
 * World Pack reader. Runs in the browser and in Node. Large arrays are views on the loaded buffer,
 * which assumes a little-endian machine, as every target device is.
 */
import {
  FORMAT_VERSION,
  HEADER_BYTES,
  MAGIC,
  SECTIONS,
  SECTION_ENTRY_BYTES,
  SITE_KINDS,
  TRUNK_BYTES,
  TRUNK_UNIT,
  type SectionId,
  type SiteKind,
} from './format.ts';

export interface Spawn {
  x: number;
  z: number;
  /** Three.js yaw in radians: 0 looks North, positive turns West. */
  heading: number;
  node: number;
}

export interface Building {
  id: number;
  height: number;
  x: number;
  z: number;
  neutral: boolean;
}

export interface Site {
  x: number;
  z: number;
  kind: SiteKind;
  neutral: boolean;
  name: string;
}

/** Collision Rings and their Spatial Grid: what WorldQuery needs. */
export interface CollisionData {
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
  /** x, z per vertex; edge i runs from vertex i to vertex next[i]. */
  vertices: Float32Array;
  next: Uint32Array;
  edgeHeight: Float32Array;
  edgeBuilding: Uint32Array;
  edgeKind: Uint8Array;
  rings: { start: number; count: number; hole: boolean }[];
  grid: {
    cell: number;
    cols: number;
    rows: number;
    offsets: Uint32Array;
    edges: Uint16Array;
  };
  /** x, z, radius and height of every tree trunk and utility pole. */
  trunks?: Float32Array;
}

export interface WorldData extends CollisionData {
  trunks: Float32Array;
  roads: {
    x: Float32Array;
    z: Float32Array;
    id: Uint32Array;
    a: Uint32Array;
    b: Uint32Array;
    length: Float32Array;
    roadClass: Uint8Array;
    blocked: Uint8Array;
  };
  spawns: Spawn[];
  buildings: Building[];
  sites: Site[];
}

export class WorldPackError extends Error {}

/** For each vertex, the next vertex of its ring. */
export function ringSuccessors(rings: CollisionData['rings'], vertexCount: number): Uint32Array {
  const next = new Uint32Array(vertexCount);
  for (const { start, count } of rings) {
    for (let i = 0; i < count; i++) next[start + i] = start + ((i + 1) % count);
  }
  return next;
}

export function parseWorldPack(buffer: ArrayBuffer): WorldData {
  const fail = (message: string): never => {
    throw new WorldPackError(`World Pack: ${message}`);
  };
  if (buffer.byteLength < HEADER_BYTES + 4) fail('file is too short');
  const view = new DataView(buffer);
  const text = (offset: number) => String.fromCharCode(...new Uint8Array(buffer, offset, MAGIC.length));
  if (text(0) !== MAGIC) fail('not a World Pack');
  const version = view.getUint16(4, true);
  if (version !== FORMAT_VERSION) fail(`format version ${version}, expected ${FORMAT_VERSION}`);

  const sections = new Map<string, { offset: number; length: number }>();
  const count = view.getUint32(HEADER_BYTES, true);
  if (HEADER_BYTES + 4 + count * SECTION_ENTRY_BYTES > buffer.byteLength) fail('truncated table');
  for (let i = 0; i < count; i++) {
    const at = HEADER_BYTES + 4 + i * SECTION_ENTRY_BYTES;
    const id = text(at);
    const offset = view.getUint32(at + 4, true);
    const length = view.getUint32(at + 8, true);
    if (offset % 4 || offset + length > buffer.byteLength) fail(`section ${id} is out of range`);
    sections.set(id, { offset, length });
  }
  for (const id of SECTIONS) if (!sections.has(id)) fail(`section ${id} is missing`);
  const section = (id: SectionId) => sections.get(id)!;
  const u32 = (offset: number) => view.getUint32(offset, true);
  const f32 = (offset: number) => view.getFloat32(offset, true);
  /** Records of `size` bytes filling a section from `from`; the length must divide evenly. */
  const records = <T>(id: SectionId, size: number, read: (at: number) => T): T[] => {
    const { offset, length } = section(id);
    if (length % size) fail(`section ${id} has a partial record`);
    return Array.from({ length: length / size }, (_, i) => read(offset + i * size));
  };

  // Collision Rings
  let at = section('RING').offset;
  const vertexCount = u32(at);
  const ringCount = u32(at + 4);
  at += 8;
  const vertices = new Float32Array(buffer, at, vertexCount * 2);
  at += vertexCount * 8;
  const edgeHeight = new Float32Array(buffer, at, vertexCount);
  at += vertexCount * 4;
  const edgeBuilding = new Uint32Array(buffer, at, vertexCount);
  at += vertexCount * 4;
  const edgeKind = new Uint8Array(buffer, at, vertexCount);
  at += Math.ceil(vertexCount / 4) * 4;
  const rings = Array.from({ length: ringCount }, (_, i) => ({
    start: u32(at + i * 12),
    count: u32(at + i * 12 + 4),
    hole: u32(at + i * 12 + 8) === 1,
  }));
  if (rings.some((ring) => ring.start + ring.count > vertexCount)) fail('ring out of range');

  // Spatial Grid
  at = section('GRID').offset;
  const cell = f32(at);
  const cols = view.getUint16(at + 4, true);
  const rows = view.getUint16(at + 6, true);
  // Stored as edges per cell; the running totals are rebuilt here.
  const counts = new Uint16Array(buffer, at + 8, cols * rows);
  const offsets = new Uint32Array(cols * rows + 1);
  for (let i = 0; i < counts.length; i++) offsets[i + 1] = offsets[i] + counts[i];
  const countBytes = Math.ceil(counts.byteLength / 4) * 4;
  const edges = new Uint16Array(buffer, at + 8 + countBytes, offsets[cols * rows]);

  // Road Graph
  at = section('ROAD').offset;
  const nodeCount = u32(at);
  const edgeCount = u32(at + 4);
  const nodes = at + 8;
  const links = nodes + nodeCount * 12;
  const column = <A extends Float32Array | Uint32Array | Uint8Array>(
    array: A,
    read: (i: number) => number,
  ): A => {
    for (let i = 0; i < array.length; i++) array[i] = read(i);
    return array;
  };
  const roads = {
    x: column(new Float32Array(nodeCount), (i) => f32(nodes + i * 12)),
    z: column(new Float32Array(nodeCount), (i) => f32(nodes + i * 12 + 4)),
    id: column(new Uint32Array(nodeCount), (i) => u32(nodes + i * 12 + 8)),
    a: column(new Uint32Array(edgeCount), (i) => u32(links + i * 16)),
    b: column(new Uint32Array(edgeCount), (i) => u32(links + i * 16 + 4)),
    length: column(new Float32Array(edgeCount), (i) => f32(links + i * 16 + 8)),
    roadClass: column(new Uint8Array(edgeCount), (i) => view.getUint8(links + i * 16 + 12)),
    blocked: column(new Uint8Array(edgeCount), (i) => view.getUint8(links + i * 16 + 13)),
  };

  // Strings, then everything that names them
  at = section('STRS').offset;
  const stringCount = u32(at);
  const bytesStart = at + 4 + (stringCount + 1) * 4;
  const decoder = new TextDecoder();
  const strings = Array.from({ length: stringCount }, (_, i) => {
    const from = u32(at + 4 + i * 4);
    const to = u32(at + 8 + i * 4);
    return decoder.decode(new Uint8Array(buffer, bytesStart + from, to - from));
  });

  const i16 = (offset: number) => view.getInt16(offset, true);
  const trunks = records('TRNK', TRUNK_BYTES, (o) => [
    i16(o) / TRUNK_UNIT,
    i16(o + 2) / TRUNK_UNIT,
    view.getUint8(o + 4) / 100,
    view.getUint8(o + 5) / 10,
  ]);

  return {
    bounds: { minX: f32(40), minZ: f32(44), maxX: f32(48), maxZ: f32(52) },
    vertices,
    next: ringSuccessors(rings, vertexCount),
    edgeHeight,
    edgeBuilding,
    edgeKind,
    rings,
    grid: { cell, cols, rows, offsets, edges },
    trunks: Float32Array.from(trunks.flat()),
    roads,
    spawns: records('SPWN', 16, (o) => ({
      x: f32(o),
      z: f32(o + 4),
      heading: f32(o + 8),
      node: u32(o + 12),
    })),
    buildings: records('BLDG', 20, (o) => ({
      id: u32(o),
      height: f32(o + 4),
      x: f32(o + 8),
      z: f32(o + 12),
      neutral: view.getUint8(o + 16) === 1,
    })),
    sites: records('SITE', 16, (o) => ({
      x: f32(o),
      z: f32(o + 4),
      kind: SITE_KINDS[view.getUint8(o + 8)] ?? 'other',
      neutral: view.getUint8(o + 9) === 1,
      name: strings[u32(o + 12)] ?? '',
    })),
  };
}
