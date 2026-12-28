/** Segment maths on bare numbers, so hot paths allocate nothing. */

/** Parameter in [0, 1] of the point on segment ab closest to p. */
export function closestParam(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  if (lengthSq === 0) return 0;
  const t = ((px - ax) * dx + (pz - az) * dz) / lengthSq;
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

export function distanceToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const t = closestParam(px, pz, ax, az, bx, bz);
  return Math.hypot(px - (ax + (bx - ax) * t), pz - (az + (bz - az) * t));
}

/** True when segments pq and ab cross at an interior point of both. */
export function segmentsCross(
  px: number,
  pz: number,
  qx: number,
  qz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): boolean {
  const d1 = (qx - px) * (az - pz) - (qz - pz) * (ax - px);
  const d2 = (qx - px) * (bz - pz) - (qz - pz) * (bx - px);
  const d3 = (bx - ax) * (pz - az) - (bz - az) * (px - ax);
  const d4 = (bx - ax) * (qz - az) - (bz - az) * (qx - ax);
  return d1 * d2 < 0 && d3 * d4 < 0;
}
