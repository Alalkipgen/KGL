/** The one projection: WGS84 on a local tangent plane at the centre of the Tamu Core. */
export const ORIGIN_LAT = 24.2157;
export const ORIGIN_LON = 94.3041;

const PHI = (ORIGIN_LAT * Math.PI) / 180;

/** Metres per degree of latitude and of longitude at the origin. */
export const M_PER_DEG_LAT =
  111132.92 - 559.82 * Math.cos(2 * PHI) + 1.175 * Math.cos(4 * PHI) - 0.0023 * Math.cos(6 * PHI);
export const M_PER_DEG_LON = 111412.84 * Math.cos(PHI) - 93.5 * Math.cos(3 * PHI) + 0.118 * Math.cos(5 * PHI);

/** A point in metres: X is East, Z is South (−Z is North). */
export type Point = [x: number, z: number];

export function lonLatToXZ(lon: number, lat: number): Point {
  return [(lon - ORIGIN_LON) * M_PER_DEG_LON, -(lat - ORIGIN_LAT) * M_PER_DEG_LAT];
}

export function xzToLonLat(x: number, z: number): [lon: number, lat: number] {
  return [ORIGIN_LON + x / M_PER_DEG_LON, ORIGIN_LAT - z / M_PER_DEG_LAT];
}
