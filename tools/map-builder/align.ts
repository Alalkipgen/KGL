/**
 * Alignment Check: how much road runs inside footprints, and which shift of the footprints, within
 * ±10 m in 0.5 m steps, leaves the least. The shift is applied only when it at least halves it.
 */
import polygonClipping from 'polygon-clipping';
import { CORE_HALF, inCore } from '../../src/geo/areas.ts';
import { lonLatToXZ, type Point } from '../../src/geo/projection.ts';
import { pointInRing, ringCentroid, signedAreaXZ, type Ring } from '../../src/geo/rings.ts';
import type { OsmElement } from './raw.ts';
import { clipToSquare, type RoadWay } from './roads.ts';
import { boxOf, createSpatialHash, openRing, polygonsArea } from './shapes.ts';

export const MAX_SHIFT = 10;
export const SHIFT_STEP = 0.5;
const SAMPLE = 1;
const HALF = CORE_HALF + MAX_SHIFT + 2;
const CELLS = (HALF * 2) / SHIFT_STEP;

export interface Shift {
  x: number;
  z: number;
}

export interface Stretch {
  wayId: number;
  length: number;
  x: number;
  z: number;
}

export interface Alignment {
  /** Road length measured, without covered ways. */
  roadLength: number;
  /** Road length inside footprints: as sourced, at the best shift, and as applied. */
  before: number;
  best: { shift: Shift; inside: number };
  applied: Shift;
  after: number;
  /** Longest runs of road still inside footprints. */
  stretches: Stretch[];
  quarters: { name: string; samples: number; before: number; best: number; shift: Shift }[];
}

/** An OSM building and the footprint that overlaps it most: an independent check of the offset. */
export interface Reference {
  wayId: number;
  ring: Ring;
  iou: number;
  /** Metres from the OSM centroid to the footprint centroid. */
  east: number;
  south: number;
}

/** OSM building outlines inside the Tamu Core, matched to footprints with IoU of at least 0.3. */
export function osmReferences(elements: readonly OsmElement[], rings: readonly Ring[]): Reference[] {
  const hash = createSpatialHash<Ring>(32);
  for (const ring of rings) hash.insert(boxOf(ring), ring);
  const references: Reference[] = [];
  for (const element of elements) {
    if (element.type !== 'way' || !element.tags?.building || !element.geometry) continue;
    const ring = openRing(element.geometry.map(({ lat, lon }) => lonLatToXZ(lon, lat)));
    const [x, z] = ringCentroid(ring);
    if (ring.length < 3 || !inCore(x, z)) continue;
    let best = { wayId: element.id, ring, iou: 0, east: 0, south: 0 };
    for (const other of hash.query(boxOf(ring))) {
      const overlap = polygonsArea(polygonClipping.intersection([ring], [other]));
      const iou = overlap / (Math.abs(signedAreaXZ(ring)) + Math.abs(signedAreaXZ(other)) - overlap);
      if (iou <= best.iou) continue;
      const [ox, oz] = ringCentroid(other);
      best = { wayId: element.id, ring, iou, east: ox - x, south: oz - z };
    }
    references.push(best.iou >= 0.3 ? best : { wayId: element.id, ring, iou: best.iou, east: 0, south: 0 });
  }
  return references.sort((p, q) => p.wayId - q.wayId);
}

/** Marks the raster cells whose centres lie inside a footprint. */
function rasterise(rings: readonly Ring[]): Uint8Array {
  const raster = new Uint8Array(CELLS * CELLS);
  const index = (v: number) => Math.ceil((v + HALF) / SHIFT_STEP - 0.5);
  const crossings: number[] = [];
  for (const ring of rings) {
    const box = boxOf(ring);
    for (let row = Math.max(0, index(box.minZ)); row < Math.min(CELLS, index(box.maxZ)); row++) {
      const z = -HALF + (row + 0.5) * SHIFT_STEP;
      crossings.length = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ax, az] = ring[i];
        const [bx, bz] = ring[j];
        if (az > z !== bz > z) crossings.push(ax + ((z - az) / (bz - az)) * (bx - ax));
      }
      crossings.sort((a, b) => a - b);
      for (let k = 0; k + 1 < crossings.length; k += 2) {
        const from = Math.max(0, index(crossings[k]));
        const to = Math.min(CELLS, index(crossings[k + 1]));
        if (from < to) raster.fill(1, row * CELLS + from, row * CELLS + to);
      }
    }
  }
  return raster;
}

/** Every candidate shift, smallest first, so a tie keeps the footprints closest to the source. */
function candidateShifts(): Shift[] {
  const steps = MAX_SHIFT / SHIFT_STEP;
  const shifts: Shift[] = [];
  for (let j = -steps; j <= steps; j++) {
    for (let i = -steps; i <= steps; i++) shifts.push({ x: i * SHIFT_STEP, z: j * SHIFT_STEP });
  }
  return shifts.sort((a, b) => a.x * a.x + a.z * a.z - (b.x * b.x + b.z * b.z) || a.z - b.z || a.x - b.x);
}

/** The shift that leaves the fewest road samples inside; moving footprints = moving samples back. */
function searchShift(raster: Uint8Array, cells: readonly number[]) {
  let best = { shift: { x: 0, z: 0 }, count: Infinity };
  let zero = 0;
  for (const shift of candidateShifts()) {
    const offset = (shift.z / SHIFT_STEP) * CELLS + shift.x / SHIFT_STEP;
    let count = 0;
    for (let k = 0; k < cells.length && count < best.count; k++) count += raster[cells[k] - offset];
    if (shift.x === 0 && shift.z === 0) zero = count;
    if (count < best.count) best = { shift, count };
  }
  return { ...best, zero };
}

interface Segment {
  wayId: number;
  a: Point;
  b: Point;
}

/** Road segments clipped to the Tamu Core, without covered ways. */
function openSegments(ways: readonly RoadWay[]): Segment[] {
  const segments: Segment[] = [];
  for (const way of ways) {
    if (way.covered) continue;
    for (let i = 0; i + 1 < way.points.length; i++) {
      const [a, b] = [way.points[i], way.points[i + 1]];
      const span = clipToSquare(a, b, CORE_HALF);
      if (!span) continue;
      const at = (t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      segments.push({ wayId: way.id, a: at(span[0]), b: at(span[1]) });
    }
  }
  return segments;
}

/** Parameter ranges of segment ab that lie inside any ring, merged and in order. */
export function insideSpans(a: Point, b: Point, rings: readonly Ring[]): [number, number][] {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const cuts = [0, 1];
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const ex = ring[i][0] - ring[j][0];
      const ez = ring[i][1] - ring[j][1];
      const denom = dx * ez - dz * ex;
      if (denom === 0) continue;
      const t = ((ring[j][0] - a[0]) * ez - (ring[j][1] - a[1]) * ex) / denom;
      const s = ((ring[j][0] - a[0]) * dz - (ring[j][1] - a[1]) * dx) / denom;
      if (t > 0 && t < 1 && s >= 0 && s <= 1) cuts.push(t);
    }
  }
  cuts.sort((p, q) => p - q);
  const spans: [number, number][] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [from, to] = [cuts[i], cuts[i + 1]];
    if (to - from < 1e-9) continue;
    const t = (from + to) / 2;
    if (!rings.some((ring) => pointInRing(a[0] + dx * t, a[1] + dz * t, ring))) continue;
    const last = spans.at(-1);
    if (last && from - last[1] < 1e-9) last[1] = to;
    else spans.push([from, to]);
  }
  return spans;
}

/** Exact road length inside the shifted footprints, with the unbroken runs along each way. */
function measure(segments: readonly Segment[], rings: readonly Ring[], shift: Shift) {
  const hash = createSpatialHash<Ring>(32);
  for (const ring of rings) hash.insert(boxOf(ring), ring);
  let inside = 0;
  const stretches: Stretch[] = [];
  let run: (Stretch & { longest: number }) | null = null;
  let openEnd: Point | null = null;
  for (const { wayId, a, b } of segments) {
    // Moving the footprints by the shift is the same as moving the road back by it.
    const from: Point = [a[0] - shift.x, a[1] - shift.z];
    const to: Point = [b[0] - shift.x, b[1] - shift.z];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const near = [...hash.query(boxOf([from, to]))];
    const spans = near.length ? insideSpans(from, to, near) : [];
    for (const [start, end] of spans) {
      const part = (end - start) * length;
      inside += part;
      const joins: boolean =
        start < 1e-9 && run?.wayId === wayId && openEnd?.[0] === a[0] && openEnd?.[1] === a[1];
      if (!joins) {
        run = { wayId, length: 0, x: 0, z: 0, longest: 0 };
        stretches.push(run);
      }
      run!.length += part;
      if (part > run!.longest) {
        const t = (start + end) / 2;
        Object.assign(run!, { longest: part, x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t });
      }
    }
    openEnd = spans.length && spans.at(-1)![1] > 1 - 1e-9 ? b : null;
  }
  stretches.sort((p, q) => q.length - p.length || p.wayId - q.wayId);
  return { inside, stretches: stretches.map(({ wayId, length, x, z }) => ({ wayId, length, x, z })) };
}

export function alignmentCheck(rings: readonly Ring[], ways: readonly RoadWay[]): Alignment {
  const segments = openSegments(ways);
  const raster = rasterise(rings);
  const all: number[] = [];
  const quarters = ['north-west', 'north-east', 'south-west', 'south-east'].map((name) => ({
    name,
    cells: [] as number[],
  }));
  let roadLength = 0;
  for (const { a, b } of segments) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    roadLength += length;
    for (let d = SAMPLE / 2; d < length; d += SAMPLE) {
      const x = a[0] + ((b[0] - a[0]) * d) / length;
      const z = a[1] + ((b[1] - a[1]) * d) / length;
      const cell = Math.floor((z + HALF) / SHIFT_STEP) * CELLS + Math.floor((x + HALF) / SHIFT_STEP);
      all.push(cell);
      quarters[(z < 0 ? 0 : 2) + (x < 0 ? 0 : 1)].cells.push(cell);
    }
  }
  const found = searchShift(raster, all);
  const applied = found.zero > 0 && found.count <= found.zero / 2 ? found.shift : { x: 0, z: 0 };
  const before = measure(segments, rings, { x: 0, z: 0 });
  const best = measure(segments, rings, found.shift);
  const after = applied === found.shift ? best : before;
  return {
    roadLength,
    before: before.inside,
    best: { shift: found.shift, inside: best.inside },
    applied,
    after: after.inside,
    stretches: after.stretches.slice(0, 10),
    quarters: quarters.map(({ name, cells }) => {
      const quarter = searchShift(raster, cells);
      return {
        name,
        samples: cells.length,
        before: quarter.zero,
        best: cells.length ? quarter.count : 0,
        shift: quarter.shift,
      };
    }),
  };
}
