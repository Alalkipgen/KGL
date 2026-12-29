/**
 * Draws street detail (Street Things and eave undersides) only near the camera. Each chunk's index holds what
 * is always drawn first, then the detail. When the camera reaches a new cell, the nearby detail is copied to
 * just after the fixed part and the draw range ends there, so no draw call is added and nothing is allocated
 * while walking within a cell.
 */
import type { BufferGeometry } from "three";

/** Detail further than this from the camera is not drawn. */
export const DETAIL_DISTANCE = 100;
/** The draw range is rebuilt when the camera crosses into another square of this side, in metres. */
const CELL = 16;
/** Measured from the cell's centre, so nothing within DETAIL_DISTANCE of any point in it is dropped. */
const REACH = DETAIL_DISTANCE + CELL * Math.SQRT1_2;

/** A run of indices standing near (x, z). A geometry's pieces end its index, in order. */
export interface Piece {
  x: number;
  z: number;
  count: number;
}

interface Chunk {
  geometry: BufferGeometry;
  /** Indices always drawn. */
  fixed: number;
  /** The detail indices as built; the live index is rewritten from these. */
  source: Uint32Array;
  x: Float32Array;
  z: Float32Array;
  counts: Uint32Array;
}

function prepare(geometry: BufferGeometry, pieces: Piece[]): Chunk {
  const index = geometry.getIndex()!;
  const detail = pieces.reduce((sum, { count }) => sum + count, 0);
  const fixed = index.count - detail;
  const source = (index.array as Uint32Array).slice(fixed);
  geometry.userData.detail = { fixed, source };
  return {
    geometry,
    fixed,
    source,
    x: Float32Array.from(pieces, (piece) => piece.x),
    z: Float32Array.from(pieces, (piece) => piece.z),
    counts: Uint32Array.from(pieces, (piece) => piece.count),
  };
}

/**
 * Reads a chunk's index as it was built. Drawing the near detail rewrites the end of the live index, which
 * other readers, as HD 3D's shadow casters, must not see.
 */
export function builtIndex(geometry: BufferGeometry): (k: number) => number {
  const array = geometry.getIndex()!.array;
  const detail = geometry.userData.detail as
    | { fixed: number; source: Uint32Array }
    | undefined;
  if (!detail) return (k) => array[k];
  return (k) => (k < detail.fixed ? array[k] : detail.source[k - detail.fixed]);
}

/** Copies the detail within reach of (x, z) after the fixed part and ends the draw range there. */
function fill(
  { geometry, fixed, source, x, z, counts }: Chunk,
  atX: number,
  atZ: number,
) {
  const index = geometry.getIndex()!;
  const out = index.array as Uint32Array;
  let end = fixed;
  let from = 0;
  for (let i = 0; i < counts.length; i++) {
    const count = counts[i];
    const dx = x[i] - atX;
    const dz = z[i] - atZ;
    if (dx * dx + dz * dz <= REACH * REACH) {
      for (let k = 0; k < count; k++) out[end++] = source[from + k];
    }
    from += count;
  }
  geometry.setDrawRange(0, end);
  index.clearUpdateRanges();
  if (end === fixed) return;
  index.addUpdateRange(fixed, end - fixed);
  index.needsUpdate = true;
}

export function createDetail(
  chunks: Iterable<[{ geometry: BufferGeometry }, Piece[]]>,
) {
  const prepared: Chunk[] = [];
  for (const [{ geometry }, pieces] of chunks) {
    if (pieces.length) prepared.push(prepare(geometry, pieces));
  }
  let cellX = NaN;
  let cellZ = NaN;
  return {
    /** Call with the camera's place before every frame. */
    update(x: number, z: number) {
      const atX = Math.floor(x / CELL);
      const atZ = Math.floor(z / CELL);
      if (atX === cellX && atZ === cellZ) return;
      cellX = atX;
      cellZ = atZ;
      for (const chunk of prepared)
        fill(chunk, (atX + 0.5) * CELL, (atZ + 0.5) * CELL);
    },
  };
}

export type Detail = ReturnType<typeof createDetail>;
