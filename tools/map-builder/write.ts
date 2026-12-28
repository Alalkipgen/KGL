/** Encodes the World Pack; the layout is in ARCHITECTURE.md and read back by src/world. */
import { M_PER_DEG_LAT, M_PER_DEG_LON, ORIGIN_LAT, ORIGIN_LON } from '../../src/geo/projection.ts';
import {
  FORMAT_VERSION,
  HEADER_BYTES,
  MAGIC,
  ROAD_CLASSES,
  SECTIONS,
  SECTION_ENTRY_BYTES,
  SITE_KINDS,
  TRUNK_BYTES,
  TRUNK_UNIT,
  type SectionId,
} from '../../src/world/format.ts';
import type { WorldData } from '../../src/world/world-pack.ts';

const align = (length: number) => Math.ceil(length / 4) * 4;

/** A little-endian writer over one zeroed section. */
function section(length: number) {
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  let at = 0;
  const writer = {
    bytes,
    u8: (value: number) => (view.setUint8(at, value), (at += 1), writer),
    u16: (value: number) => (view.setUint16(at, value, true), (at += 2), writer),
    i16: (value: number) => (view.setInt16(at, value, true), (at += 2), writer),
    u32: (value: number) => (view.setUint32(at, value, true), (at += 4), writer),
    f32: (value: number) => (view.setFloat32(at, value, true), (at += 4), writer),
    f64: (value: number) => (view.setFloat64(at, value, true), (at += 8), writer),
    text: (value: string) => {
      for (const char of value) writer.u8(char.charCodeAt(0));
      return writer;
    },
    raw: (value: Uint8Array) => (bytes.set(value, at), (at += value.length), writer),
    skipTo: (offset: number) => ((at = offset), writer),
  };
  return writer;
}

export function encodeWorldPack(world: Omit<WorldData, 'next'>): Uint8Array<ArrayBuffer> {
  const { vertices, rings, grid, roads, spawns, buildings, sites, bounds, trunks } = world;
  const count = vertices.length / 2;

  const ring = section(8 + count * 16 + align(count) + rings.length * 12)
    .u32(count)
    .u32(rings.length);
  vertices.forEach(ring.f32);
  world.edgeHeight.forEach(ring.f32);
  world.edgeBuilding.forEach(ring.u32);
  world.edgeKind.forEach(ring.u8);
  ring.skipTo(8 + count * 16 + align(count));
  for (const { start, count: size, hole } of rings)
    ring
      .u32(start)
      .u32(size)
      .u32(hole ? 1 : 0);

  // Edges per cell and edge indices both fit 16 bits, which halves the Spatial Grid.
  const countBytes = align(grid.cols * grid.rows * 2);
  const cells = section(8 + countBytes + align(grid.edges.length * 2))
    .f32(grid.cell)
    .u16(grid.cols)
    .u16(grid.rows);
  for (let i = 0; i < grid.cols * grid.rows; i++) {
    const size = grid.offsets[i + 1] - grid.offsets[i];
    if (size > 0xffff) throw new Error('A Spatial Grid cell holds too many edges');
    cells.u16(size);
  }
  cells.skipTo(8 + countBytes);
  grid.edges.forEach(cells.u16);

  const road = section(8 + roads.x.length * 12 + roads.a.length * 16)
    .u32(roads.x.length)
    .u32(roads.a.length);
  roads.x.forEach((x, i) => road.f32(x).f32(roads.z[i]).u32(roads.id[i]));
  roads.a.forEach((a, i) =>
    road.u32(a).u32(roads.b[i]).f32(roads.length[i]).u8(roads.roadClass[i]).u8(roads.blocked[i]).u16(0),
  );
  if (roads.roadClass.some((value) => value >= ROAD_CLASSES.length)) throw new Error('Unknown road class');

  const spawn = section(spawns.length * 16);
  for (const { x, z, heading, node } of spawns) spawn.f32(x).f32(z).f32(heading).u32(node);

  const building = section(buildings.length * 20);
  for (const { id, height, x, z, neutral } of buildings) {
    building
      .u32(id)
      .f32(height)
      .f32(x)
      .f32(z)
      .u8(neutral ? 1 : 0)
      .u8(0)
      .u16(0);
  }

  const strings = [...new Set(['', ...sites.map((s) => s.name)])];
  const site = section(sites.length * 16);
  for (const { x, z, kind, neutral, name } of sites) {
    site
      .f32(x)
      .f32(z)
      .u8(SITE_KINDS.indexOf(kind))
      .u8(neutral ? 1 : 0)
      .u16(0)
      .u32(strings.indexOf(name));
  }

  const encoded = strings.map((value) => new TextEncoder().encode(value));
  const textBytes = encoded.reduce((sum, value) => sum + value.length, 0);
  const table = section(4 + (strings.length + 1) * 4 + textBytes).u32(strings.length);
  let offset = 0;
  table.u32(0);
  for (const value of encoded) table.u32((offset += value.length));
  for (const value of encoded) table.raw(value);

  const trunk = section((trunks.length / 4) * TRUNK_BYTES);
  for (let i = 0; i < trunks.length; i += 4) {
    const [x, z] = [Math.round(trunks[i] * TRUNK_UNIT), Math.round(trunks[i + 1] * TRUNK_UNIT)];
    const [radius, height] = [Math.round(trunks[i + 2] * 100), Math.round(trunks[i + 3] * 10)];
    if (Math.max(Math.abs(x), Math.abs(z)) > 0x7fff || radius > 0xff || height > 0xff)
      throw new Error('A trunk does not fit its record');
    trunk.i16(x).i16(z).u8(radius).u8(height);
  }

  const parts: Record<SectionId, Uint8Array> = {
    RING: ring.bytes,
    GRID: cells.bytes,
    ROAD: road.bytes,
    SPWN: spawn.bytes,
    BLDG: building.bytes,
    SITE: site.bytes,
    STRS: table.bytes,
    TRNK: trunk.bytes,
  };
  const start = align(HEADER_BYTES + 4 + SECTIONS.length * SECTION_ENTRY_BYTES);
  const total = SECTIONS.reduce((sum, id) => sum + align(parts[id].length), start);
  const file = section(total).text(MAGIC).u16(FORMAT_VERSION).u16(0);
  file.f64(ORIGIN_LAT).f64(ORIGIN_LON).f64(M_PER_DEG_LAT).f64(M_PER_DEG_LON);
  file.f32(bounds.minX).f32(bounds.minZ).f32(bounds.maxX).f32(bounds.maxZ).u32(SECTIONS.length);
  let next = start;
  for (const id of SECTIONS) {
    file.text(id).u32(next).u32(parts[id].length);
    next += align(parts[id].length);
  }
  let at = start;
  for (const id of SECTIONS) {
    file.skipTo(at).raw(parts[id]);
    at += align(parts[id].length);
  }
  return file.bytes;
}
