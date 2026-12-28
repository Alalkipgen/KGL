/** Raw Map Data is clipped to this box. */
export const TAMU_CITY_BOX = { south: 24.1889, west: 94.2914, north: 24.2361, east: 94.3234 } as const;

/** The Tamu Core is x, z in [−1000, 1000). */
export const CORE_HALF = 1000;
/** Side of a Render Pack chunk: small enough that the camera's frustum leaves most of the town out. */
export const CHUNK_SIZE = 250;
export const CHUNKS_PER_SIDE = (CORE_HALF * 2) / CHUNK_SIZE;

export function inCore(x: number, z: number): boolean {
  return x >= -CORE_HALF && x < CORE_HALF && z >= -CORE_HALF && z < CORE_HALF;
}

/** Index (row × squares per side + column) of the square of side `size` holding a point of the Core. */
export function cellOf(x: number, z: number, size: number): number {
  const perSide = (CORE_HALF * 2) / size;
  const clamp = (v: number) => Math.min(perSide - 1, Math.max(0, Math.floor((v + CORE_HALF) / size)));
  return clamp(z) * perSide + clamp(x);
}

/** Chunk index of a point inside the Tamu Core. */
export function chunkOf(x: number, z: number): number {
  return cellOf(x, z, CHUNK_SIZE);
}
