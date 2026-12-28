/** Raw Map Data is clipped to this box. */
export const TAMU_CITY_BOX = { south: 24.1889, west: 94.2914, north: 24.2361, east: 94.3234 } as const;

/** The Tamu Core is x, z in [−1000, 1000). */
export const CORE_HALF = 1000;
export const CHUNK_SIZE = 500;
export const CHUNKS_PER_SIDE = (CORE_HALF * 2) / CHUNK_SIZE;

export function inCore(x: number, z: number): boolean {
  return x >= -CORE_HALF && x < CORE_HALF && z >= -CORE_HALF && z < CORE_HALF;
}

/** Chunk index 0–15 (row × 4 + column) of a point inside the Tamu Core. */
export function chunkOf(x: number, z: number): number {
  const clamp = (v: number) =>
    Math.min(CHUNKS_PER_SIDE - 1, Math.max(0, Math.floor((v + CORE_HALF) / CHUNK_SIZE)));
  return clamp(z) * CHUNKS_PER_SIDE + clamp(x);
}
