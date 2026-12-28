/** Cleans, checks, dedupes and names the building footprints of the Tamu Core. */
import earcut, { deviation } from 'earcut';
import polygonClipping from 'polygon-clipping';
import { inCore } from '../../src/geo/areas.ts';
import { lonLatToXZ, type Point } from '../../src/geo/projection.ts';
import { orientRing, ringCentroid, signedAreaXZ, type Ring } from '../../src/geo/rings.ts';
import { segmentsCross } from '../../src/geo/segments.ts';
import { positionId } from './hash.ts';
import { boxOf, boxesOverlap, createSpatialHash, openRing, polygonsArea, type Box } from './shapes.ts';

const MIN_EDGE = 0.05;
const COLLINEAR = 0.01;
const MIN_AREA = 4;
const MAX_DEVIATION = 1e-3;
const MAX_IOU = 0.3;
const STOREY = 3;

export type RoofShape = 'gable' | 'hip' | 'flat' | 'stupa';

export type WallStyle = 'market' | 'hospital';

export interface Footprint {
  ring: Ring;
  x: number;
  z: number;
  area: number;
  id: number;
  height: number;
  neutral: boolean;
  /** Set by a Landmark Override, for the Render Pack. */
  color: string | null;
  roof?: RoofShape;
  roofColor?: string;
  style?: WallStyle;
}

export interface FootprintStats {
  source: number;
  inCore: number;
  removedVertices: number;
  tooSmall: number;
  repaired: number;
  dropped: { x: number; z: number; reason: string }[];
  deduped: number;
}

/** Removes repeated, collinear and near-duplicate points; null when too little is left. */
export function cleanRing(points: readonly Point[]): Ring | null {
  const ring = openRing(points);
  for (let changed = true; changed && ring.length >= 3;) {
    changed = false;
    for (let i = 0; i < ring.length && ring.length >= 3; i++) {
      const [px, pz] = ring[(i + ring.length - 1) % ring.length];
      const [x, z] = ring[i];
      const [nx, nz] = ring[(i + 1) % ring.length];
      const base = Math.hypot(nx - px, nz - pz);
      const offLine = base < MIN_EDGE ? 0 : Math.abs((nx - px) * (z - pz) - (nz - pz) * (x - px)) / base;
      if (Math.hypot(x - px, z - pz) < MIN_EDGE || offLine < COLLINEAR) {
        ring.splice(i--, 1);
        changed = true;
      }
    }
  }
  // The lobes of a crossing ring can cancel out, so only a ring without crossings can be too small.
  if (ring.length < 3 || (Math.abs(signedAreaXZ(ring)) < MIN_AREA && !hasCrossing(ring))) return null;
  return orientRing(ring);
}

/** True when two edges of the ring cross each other. */
function hasCrossing(ring: readonly Point[]): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [a, b, c, d] = [ring[i], ring[(i + 1) % n], ring[j], ring[(j + 1) % n]];
      if (segmentsCross(a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1])) return true;
    }
  }
  return false;
}

/** True for a ring without crossing edges that earcut can triangulate. */
export function isSimple(ring: readonly Point[]): boolean {
  if (hasCrossing(ring)) return false;
  const flat = ring.flat();
  return deviation(flat, null, 2, earcut(flat)) <= MAX_DEVIATION;
}

/** Outer rings of a self-touching or crossing footprint, or nothing when it cannot be saved. */
function repair(ring: Ring): Ring[] {
  try {
    return polygonClipping
      .union([ring])
      .map((polygon) => cleanRing(polygon[0]))
      .filter((piece): piece is Ring => piece !== null && isSimple(piece));
  } catch {
    return [];
  }
}

/** Drops the smaller of two footprints that overlap with IoU above 0.3. */
export function dedupe(rings: Ring[]): Ring[] {
  const order = rings
    .map((ring) => ({ ring, box: boxOf(ring), area: Math.abs(signedAreaXZ(ring)) }))
    .sort((a, b) => b.area - a.area || a.box.minX - b.box.minX || a.box.minZ - b.box.minZ);
  const hash = createSpatialHash<{ ring: Ring; box: Box; area: number }>(32);
  const kept = [];
  for (const candidate of order) {
    const duplicate = [...hash.query(candidate.box)].some((other) => {
      if (!boxesOverlap(candidate.box, other.box)) return false;
      const overlap = polygonsArea(polygonClipping.intersection([candidate.ring], [other.ring]));
      return overlap / (candidate.area + other.area - overlap) > MAX_IOU;
    });
    if (duplicate) continue;
    hash.insert(candidate.box, candidate);
    kept.push(candidate);
  }
  return kept.map((item) => item.ring);
}

/** 0.1–0.4 m from the stable id, so that neighbouring roofs are never coplanar. */
export function roofJitter(id: number): number {
  return 0.1 + (((id >>> 8) % 1000) / 1000) * 0.3;
}

export function storeyHeight(storeys: number, id: number): number {
  return storeys * STOREY + roofJitter(id);
}

/** Storeys come from area bands and the stable id. */
export function heightFor(area: number, id: number): number {
  const extra = id & 1;
  return storeyHeight(area < 80 ? 1 : area < 250 ? 1 + extra : 2 + extra, id);
}

export function prepareFootprints(source: readonly [number, number][][]): {
  footprints: Footprint[];
  stats: FootprintStats;
} {
  const stats: FootprintStats = {
    source: source.length,
    inCore: 0,
    removedVertices: 0,
    tooSmall: 0,
    repaired: 0,
    dropped: [],
    deduped: 0,
  };
  const rings: Ring[] = [];
  for (const lonLat of source) {
    const raw = openRing(lonLat.map(([lon, lat]) => lonLatToXZ(lon, lat)));
    if (!raw.length) continue;
    const [x, z] = ringCentroid(raw);
    if (!inCore(x, z)) continue;
    stats.inCore++;
    const ring = cleanRing(raw);
    if (!ring) {
      stats.tooSmall++;
      continue;
    }
    stats.removedVertices += raw.length - ring.length;
    if (isSimple(ring)) {
      rings.push(ring);
      continue;
    }
    const pieces = repair(ring);
    if (pieces.length) stats.repaired++;
    else stats.dropped.push({ x, z, reason: 'cannot be triangulated' });
    rings.push(...pieces);
  }

  const unique = dedupe(rings);
  stats.deduped = rings.length - unique.length;
  const used = new Set<number>();
  const footprints = unique
    .map((ring) => ({ ring, centre: ringCentroid(ring) }))
    .sort((a, b) => a.centre[1] - b.centre[1] || a.centre[0] - b.centre[0])
    .map(({ ring, centre: [x, z] }) => {
      const area = Math.abs(signedAreaXZ(ring));
      const id = positionId(x, z, used);
      return { ring, x, z, area, id, height: heightFor(area, id), neutral: false, color: null };
    });
  return { footprints, stats };
}

/** The same footprint moved by the Alignment Check; its id stays. */
export function shiftFootprint(footprint: Footprint, dx: number, dz: number): Footprint {
  return {
    ...footprint,
    ring: footprint.ring.map(([x, z]) => [x + dx, z + dz]),
    x: footprint.x + dx,
    z: footprint.z + dz,
  };
}
